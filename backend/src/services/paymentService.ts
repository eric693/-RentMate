import { contractChainIds } from './contractChain';
import { prisma } from '../app';
import { getPaymentProvider, NormalizedPayment } from './payment';
import { sendLandlordMessage, sendTenantMessage } from './lineService';
import { isOn } from './automation';

// 取得（或建立）合約的專屬虛擬帳號
export async function getOrCreateVirtualAccount(contractId: string) {
  const existing = await prisma.virtualAccount.findUnique({ where: { contractId } });
  if (existing) return existing;

  const provider = getPaymentProvider();
  const info = await provider.generateVirtualAccount(contractId);
  return prisma.virtualAccount.create({
    data: {
      contractId,
      provider: info.provider,
      bankCode: info.bankCode,
      accountNumber: info.accountNumber,
    },
  });
}

export interface ReconcileResult {
  status: 'MATCHED' | 'PARTIAL' | 'UNMATCHED' | 'DUPLICATE';
  paymentId: string;
  rentRecordId?: string;
  message: string;
}

// 自動對帳核心：把一筆標準化入帳事件銷到對應的繳租紀錄。
// 規則：
//  1. 用虛擬帳號找到合約。
//  2. 取該合約最早一筆未結清（PENDING/OVERDUE/PARTIAL）的繳租紀錄。
//  3. 金額足額 → PAID；不足 → PARTIAL（累加已繳）。
//  4. 找不到帳號或無未結清紀錄 → 記為 UNMATCHED 待人工處理。
//  5. providerTxnId 已存在 → 視為重複入帳，直接略過（冪等）。
export async function reconcilePayment(
  np: NormalizedPayment,
  opts: { notifyLandlord?: boolean; userId?: string } = {},
): Promise<ReconcileResult> {
  const notifyLandlord = opts.notifyLandlord ?? true;
  // 冪等：同一筆 provider 交易只處理一次
  const dup = await prisma.payment.findUnique({ where: { providerTxnId: np.providerTxnId } });
  if (dup) {
    return { status: 'DUPLICATE', paymentId: dup.id, message: '重複入帳通知，已略過' };
  }

  const va = await prisma.virtualAccount.findUnique({
    where: { accountNumber: np.accountNumber },
    include: {
      contract: {
        include: { tenant: true, unit: { include: { property: true } } },
      },
    },
  });

  // 找不到對應帳號 → 未匹配
  if (!va) {
    const payment = await prisma.payment.create({
      data: {
        userId: opts.userId,
        amount: np.amount,
        paidAt: np.paidAt,
        provider: getPaymentProvider().name,
        providerTxnId: np.providerTxnId,
        payerName: np.payerName,
        status: 'UNMATCHED',
        rawPayload: np.raw as any,
        note: `查無虛擬帳號 ${np.accountNumber}`,
      },
    });
    return { status: 'UNMATCHED', paymentId: payment.id, message: '查無對應虛擬帳號，需人工處理' };
  }

  const contract = va.contract;

  // 找最早一筆未結清的繳租紀錄
  const target = await prisma.rentRecord.findFirst({
    where: { contractId: { in: await contractChainIds(contract.id) }, status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });

  // 沒有未繳帳單：房東開了「無帳單入帳轉預繳餘額」就整筆記成預繳，否則待人工處理
  if (!target && (await isOn(contract.unit.property.userId, 'vaCredit'))) {
    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({
        data: {
          contractId: contract.id, userId: contract.unit.property.userId, virtualAccountId: va.id,
          amount: np.amount, paidAt: np.paidAt, provider: va.provider, providerTxnId: np.providerTxnId, payerName: np.payerName,
          status: 'MATCHED', reconciledAt: new Date(), rawPayload: np.raw as any, note: '沒有未繳帳單，整筆轉預繳餘額',
        },
      });
      const { addCredit } = await import('./rentService');
      await addCredit(tx, contract.id, np.amount, 'OVERPAY', `虛擬帳號入帳（沒有未繳帳單）${np.payerName ? `・${np.payerName}` : ''}`);
      return p;
    });
    const { chainCredit } = await import('./rentService');
    const bal = (await chainCredit(contract.id)).balance;
    if (notifyLandlord) await sendLandlordMessage(
      contract.unit.property.userId,
      [
        '已收到入帳（轉預繳餘額）', '',
        `${contract.unit.property.name} ${contract.unit.unitNumber} ${contract.tenant.name}`,
        `金額：NT$${np.amount.toLocaleString()}`,
        `這份合約目前沒有未繳帳單，已記成預繳餘額（共 NT$${bal.toLocaleString()}），下一期帳單開出時自動抵扣。`,
        '匯錯的話可到合約的「預繳餘額」退還。',
      ].join('\n'),
    );
    return { status: 'MATCHED', paymentId: payment.id, message: '沒有未繳帳單，已轉預繳餘額' };
  }

  if (!target) {
    const payment = await prisma.payment.create({
      data: {
        contractId: contract.id,
        userId: contract.unit.property.userId,
        virtualAccountId: va.id,
        amount: np.amount,
        paidAt: np.paidAt,
        provider: va.provider,
        providerTxnId: np.providerTxnId,
        payerName: np.payerName,
        status: 'UNMATCHED',
        rawPayload: np.raw as any,
        note: '查無未結清的繳租紀錄（可能溢繳或預繳）',
      },
    });
    if (notifyLandlord) await notifyLandlordUnmatched(contract.unit.property.userId, contract, np.amount, '查無未結清帳單');
    return { status: 'UNMATCHED', paymentId: payment.id, message: '查無未結清帳單，需人工處理' };
  }

  // 計算累計已繳
  const alreadyPaid = target.paidAmount ? Number(target.paidAmount) : 0;
  const totalPaid = alreadyPaid + np.amount;
  const expected = Number(target.amount);
  const fullyPaid = totalPaid >= expected;

  const [, payment] = await prisma.$transaction([
    prisma.rentRecord.update({
      where: { id: target.id },
      data: {
        paidAmount: totalPaid,
        paidDate: np.paidAt,
        status: fullyPaid ? 'PAID' : 'PARTIAL',
        paymentMethod: 'VIRTUAL_ACCOUNT',
      },
    }),
    prisma.payment.create({
      data: {
        contractId: contract.id,
        userId: contract.unit.property.userId,
        rentRecordId: target.id,
        virtualAccountId: va.id,
        amount: np.amount,
        paidAt: np.paidAt,
        provider: va.provider,
        providerTxnId: np.providerTxnId,
        payerName: np.payerName,
        status: 'MATCHED',
        reconciledAt: new Date(),
        rawPayload: np.raw as any,
      },
    }),
  ]);

  // 通知房東與租客
  const propName = contract.unit.property.name;
  const unitNum = contract.unit.unitNumber;
  const amountStr = `NT$${np.amount.toLocaleString()}`;
  if (notifyLandlord) await sendLandlordMessage(
    contract.unit.property.userId,
    `已收到租金入帳\n\n${propName} ${unitNum} ${contract.tenant.name}\n金額：${amountStr}\n${target.year} 年 ${target.month} 月租金${fullyPaid ? '已全額銷帳' : `部分繳納（已繳 NT$${totalPaid.toLocaleString()} / 應繳 NT$${expected.toLocaleString()}）`}`,
  );
  const { sendRentReceipt } = await import('./receiptService');
  await sendRentReceipt(target.id, np.amount, np.paidAt);
  const { settleOverpayment } = await import('./rentService');
  await settleOverpayment(target.id).catch((e) => console.error('[credit] settle', e));

  return {
    status: fullyPaid ? 'MATCHED' : 'PARTIAL',
    paymentId: payment.id,
    rentRecordId: target.id,
    message: fullyPaid ? '已自動全額銷帳' : '已自動部分銷帳',
  };
}

async function notifyLandlordUnmatched(userId: string, contract: any, amount: number, reason: string) {
  await sendLandlordMessage(
    userId,
    `入帳待確認\n\n${contract.unit.property.name} ${contract.unit.unitNumber} ${contract.tenant.name}\n金額：NT$${amount.toLocaleString()}\n原因：${reason}\n請至對帳頁面人工處理。`,
  );
}

// 對帳建議：替一筆未匹配入帳，從房東名下未結清帳單中找出最可能的銷帳對象。
// 評分：付款人姓名相符 +50、金額完全相符 +35、金額落在單筆應繳餘額±5% +15、
//       入帳時間接近到期日 +最多10。回傳分數排序的候選清單。
export interface MatchSuggestion {
  rentRecordId: string;
  score: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  reasons: string[];
  contractId: string;
  tenantName: string;
  property: string;
  unit: string;
  period: string;
  amountDue: number;
  outstanding: number;
}

export async function suggestMatches(paymentId: string, userId: string): Promise<MatchSuggestion[]> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || (payment.userId && payment.userId !== userId)) throw new Error('找不到入帳紀錄');
  const payAmount = Number(payment.amount);
  const payerName = (payment.payerName ?? '').replace(/\s/g, '');

  const candidates = await prisma.rentRecord.findMany({
    where: {
      status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] },
      contract: { unit: { property: { userId } } },
    },
    include: { contract: { include: { tenant: true, unit: { include: { property: true } } } } },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });

  const suggestions: MatchSuggestion[] = candidates.map((r) => {
    const due = Number(r.amount);
    const paid = r.paidAmount ? Number(r.paidAmount) : 0;
    const outstanding = due - paid;
    const reasons: string[] = [];
    let score = 0;

    const tName = r.contract.tenant.name.replace(/\s/g, '');
    if (payerName && (payerName.includes(tName) || tName.includes(payerName))) {
      score += 50;
      reasons.push('付款人姓名相符');
    }
    if (Math.abs(payAmount - outstanding) < 1) {
      score += 35;
      reasons.push('金額與未繳餘額完全相符');
    } else if (outstanding > 0 && Math.abs(payAmount - outstanding) / outstanding <= 0.05) {
      score += 15;
      reasons.push('金額接近未繳餘額（±5%）');
    } else if (Math.abs(payAmount - due) < 1) {
      score += 20;
      reasons.push('金額與當期應繳相符');
    }
    const daysToDue = Math.abs((payment.paidAt.getTime() - r.dueDate.getTime()) / 86400000);
    if (daysToDue <= 10) {
      score += Math.round(10 - daysToDue);
      reasons.push('入帳時間接近繳款日');
    }
    if (r.status === 'OVERDUE') {
      score += 5;
      reasons.push('該期已逾期');
    }

    return {
      rentRecordId: r.id,
      score,
      confidence: score >= 70 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'LOW',
      reasons,
      contractId: r.contractId,
      tenantName: r.contract.tenant.name,
      property: r.contract.unit.property.name,
      unit: r.contract.unit.unitNumber,
      period: `${r.year}/${r.month}`,
      amountDue: due,
      outstanding,
    } as MatchSuggestion;
  });

  return suggestions.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
}

// 人工銷帳：把一筆未匹配的 Payment 指定到某張繳租紀錄
export async function manualMatch(paymentId: string, rentRecordId: string, userId: string): Promise<ReconcileResult> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || (payment.userId && payment.userId !== userId)) throw new Error('找不到入帳紀錄');
  if (payment.rentRecordId) throw new Error('這筆入帳已經銷帳過了');

  const record = await prisma.rentRecord.findUnique({
    where: { id: rentRecordId },
    include: { contract: { include: { unit: { include: { property: true } } } } },
  });
  if (!record || record.contract.unit.property.userId !== userId) {
    throw new Error('找不到繳租紀錄或無權限');
  }

  const alreadyPaid = record.paidAmount ? Number(record.paidAmount) : 0;
  const totalPaid = alreadyPaid + Number(payment.amount);
  const fullyPaid = totalPaid >= Number(record.amount);

  await prisma.$transaction([
    prisma.rentRecord.update({
      where: { id: rentRecordId },
      data: {
        paidAmount: totalPaid,
        paidDate: payment.paidAt,
        status: fullyPaid ? 'PAID' : 'PARTIAL',
        paymentMethod: 'VIRTUAL_ACCOUNT',
      },
    }),
    prisma.payment.update({
      where: { id: paymentId },
      data: {
        rentRecordId,
        contractId: record.contractId,
        userId,
        status: 'MANUAL',
        reconciledAt: new Date(),
      },
    }),
  ]);

  const { sendRentReceipt } = await import('./receiptService');
  await sendRentReceipt(rentRecordId, Number(payment.amount), payment.paidAt).catch(() => false);
  const { settleOverpayment } = await import('./rentService');
  await settleOverpayment(rentRecordId).catch((e) => console.error('[credit] settle', e));
  return {
    status: fullyPaid ? 'MATCHED' : 'PARTIAL',
    paymentId,
    rentRecordId,
    message: fullyPaid ? '已人工全額銷帳' : '已人工部分銷帳',
  };
}
