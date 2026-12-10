import { contractChainIds } from '../services/contractChain';
import crypto from 'crypto';
import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { config } from '../config';
import { saveBase64Image } from '../services/uploadService';
import { sendLandlordMessage, sendLandlordMessages, sendTenantMessage, sendTenantMessages } from '../services/lineService';
import { card, flex, row, txt, pbButton, uriButton, receiptFlex } from '../services/lineFlex';
import { payAccountText } from '../services/statementService';

// 租客回報「我已轉帳」：
//   1. 管理員在租客頁取得租客專屬付款連結 /pay/:token，傳給租客（免登入）
//   2. 租客在連結頁看到應繳金額與收款帳戶，轉帳後填金額／日期／末五碼／截圖回報
//   3. 系統 LINE 通知管理員，後台房租鈴跳窗響鈴
//   4. 管理員對過存摺按「確認入帳」→ 寫入租金單並 LINE 通知租客；查無款項則退回

const MAX_PENDING_PER_TENANT = 5;

const fmt = (n: number) => `NT$${n.toLocaleString()}`;
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);

async function activeContract(tenantId: string) {
  return prisma.contract.findFirst({
    where: { tenantId, status: 'ACTIVE' },
    include: { unit: { include: { property: true } } },
    orderBy: { createdAt: 'desc' },
  });
}

/** 房客所有生效中的合約（企業承租一個房客會有多間） */
async function activeContracts(tenantId: string) {
  return prisma.contract.findMany({
    where: { tenantId, status: 'ACTIVE' },
    include: { unit: { include: { property: true } } },
    orderBy: [{ unit: { property: { name: 'asc' } } }, { unit: { unitNumber: 'asc' } }],
  });
}

/** 所有生效中合約的未結清帳單，帶房間名稱 */
export async function outstandingAll(tenantId: string) {
  const contracts = await activeContracts(tenantId);
  const out: (Awaited<ReturnType<typeof outstandingOf>>[number] & { room: string; contractId: string })[] = [];
  const seen = new Set<string>();
  for (const c of contracts) {
    const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
    for (const r of await outstandingOf(c.id)) if (!seen.has(r.id)) { seen.add(r.id); out.push({ ...r, room, contractId: r.contractId }); }
  }
  out.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.room.localeCompare(b.room, 'zh-Hant'));
  return { contracts, outstanding: out };
}

async function outstandingOf(contractId: string) {
  return prisma.rentRecord.findMany({
    where: { contractId: { in: await contractChainIds(contractId) }, status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });
}

// ── 管理員：取得（或產生）租客付款連結 ──────────────────────────
export async function getTenantPayLink(req: AuthRequest, res: Response) {
  const tenant = await prisma.tenant.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!tenant) {
    res.status(404).json({ error: '找不到租客' });
    return;
  }
  let token = tenant.payToken;
  if (!token || req.query.regenerate === '1') {
    token = crypto.randomBytes(18).toString('base64url');
    await prisma.tenant.update({ where: { id: tenant.id }, data: { payToken: token } });
  }
  res.json({ url: `${config.appUrl}/pay/${token}`, token });
}

// ── 管理員：收款帳戶（顯示在付款連結頁）──────────────────────────
export async function getBankInfo(req: AuthRequest, res: Response) {
  const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { bankInfo: true } });
  res.json({ bankInfo: user?.bankInfo ?? '' });
}

export async function updateBankInfo(req: AuthRequest, res: Response) {
  const bankInfo = String(req.body.bankInfo ?? '').trim().slice(0, 500);
  await prisma.user.update({ where: { id: req.userId! }, data: { bankInfo: bankInfo || null } });
  res.json({ bankInfo });
}

// ── 租客（公開，憑 token）：付款頁資料 ──────────────────────────
export async function getPayPage(req: Request, res: Response) {
  const tenant = await prisma.tenant.findUnique({
    where: { payToken: req.params.token },
    include: { user: { select: { name: true, bankInfo: true } } },
  });
  if (!tenant) {
    res.status(404).json({ error: '連結無效，請向管理員索取新的付款連結' });
    return;
  }
  const { contracts, outstanding } = await outstandingAll(tenant.id);
  const contract = contracts[0] ?? null;
  const rooms = await Promise.all(contracts.map(async (c) => ({
    contractId: c.id, room: `${c.unit.property.name} ${c.unit.unitNumber}`, monthlyRent: Number(c.monthlyRent),
    bankInfo: (await payAccountText(c.id, tenant.userId)) ?? '',
  })));
  const reports = await prisma.transferReport.findMany({
    where: { tenantId: tenant.id },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  res.json({
    tenantName: tenant.name,
    landlordName: tenant.user.name,
    // 合約有銀行虛擬帳號就顯示虛擬帳號，否則顯示房東的收款帳戶
    bankInfo: contract ? (await payAccountText(contract.id, tenant.userId)) ?? '' : tenant.user.bankInfo ?? '',
    room: contract ? `${contract.unit.property.name} ${contract.unit.unitNumber}` : null,
    monthlyRent: contract ? Number(contract.monthlyRent) : null,
    // 企業承租：多間房；每間的收款帳戶可能不同（各自的虛擬帳號）
    rooms,
    online: await (await import('./onlinePayController')).onlineInfo(tenant.userId, tenant.id),
    totalOutstanding: outstanding.reduce((s, r) => s + Number(r.amount) - Number(r.paidAmount ?? 0), 0),
    outstanding: outstanding.map((r) => ({
      id: r.id,
      room: r.room,
      contractId: r.contractId,
      year: r.year,
      month: r.month,
      dueDate: r.dueDate,
      remaining: Number(r.amount) - Number(r.paidAmount ?? 0),
      status: r.status,
    })),
    reports: reports.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      transferDate: r.transferDate,
      last5: r.last5,
      status: r.status,
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
    })),
  });
}

// ── 建立轉帳回報（付款連結頁與 LINE 官方帳號共用）──────────────
export type CreateReportResult =
  | { ok: true; id: string; amount: number; room: string; period: string | null; dateStr: string }
  | { ok: false; status: number; error: string };

export async function createTransferReport(
  tenant: { id: string; userId: string; name: string },
  input: { amount: number; dateStr: string; last5?: string; note?: string | null; screenshot?: string | null; rentRecordId?: string; source: 'LINK' | 'LINE' },
): Promise<CreateReportResult> {
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return { ok: false, status: 400, error: '請填寫正確的轉帳金額' };
  const dateStr = input.dateStr;
  const transferDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T12:00:00+08:00`) : null;
  if (!transferDate || isNaN(transferDate.getTime()) || transferDate.getTime() > Date.now() + 86400000) {
    return { ok: false, status: 400, error: '請填寫正確的轉帳日期' };
  }
  const last5 = String(input.last5 ?? '').replace(/\D/g, '');
  if (last5 && last5.length !== 5) return { ok: false, status: 400, error: '帳號末五碼請填 5 位數字' };
  const note = String(input.note ?? '').trim().slice(0, 200) || null;

  const pendingCount = await prisma.transferReport.count({ where: { tenantId: tenant.id, status: 'PENDING' } });
  if (pendingCount >= MAX_PENDING_PER_TENANT) {
    return { ok: false, status: 429, error: '您已有多筆回報等待管理員確認，請稍候或直接聯絡管理員' };
  }

  // 對應的租金單：租客有選就用（須是自己現行合約的未結清帳單），否則取最早一筆未結清
  const { contracts, outstanding } = await outstandingAll(tenant.id);
  const chosen = input.rentRecordId ? outstanding.find((r) => r.id === input.rentRecordId) : outstanding[0];
  const contract = (chosen && contracts.find((c) => c.id === chosen.contractId)) ?? contracts[0] ?? null;

  const report = await prisma.transferReport.create({
    data: {
      userId: tenant.userId,
      tenantId: tenant.id,
      rentRecordId: chosen?.id ?? null,
      amount,
      transferDate,
      last5: last5 || null,
      screenshot: input.screenshot ?? null,
      note,
    },
  });

  const room = contract ? `${contract.unit.property.name} ${contract.unit.unitNumber}` : '';
  const period = chosen ? `${chosen.year}/${String(chosen.month).padStart(2, '0')}` : null;
  await notifyLandlordTransfer(report.id, `💰 租客回報已轉帳${input.source === 'LINE' ? '（LINE）' : ''}`);
  return { ok: true, id: report.id, amount, room, period, dateStr };
}

/** 轉帳回報卡片給房東：對過存摺直接在 LINE 按「確認入帳」或「金額不對」 */
export async function notifyLandlordTransfer(reportId: string, title: string) {
  const rp = await prisma.transferReport.findUnique({
    where: { id: reportId },
    include: { tenant: true, rentRecord: { include: { contract: { include: { unit: { include: { property: true } } } } } } },
  });
  if (!rp) return false;
  const { isOn } = await import('../services/automation');
  if (!(await isOn(rp.userId, 'transferCard'))) return false;
  const c = rp.rentRecord?.contract ?? (await activeContract(rp.tenantId));
  const room = c ? `${c.unit.property.name} ${c.unit.unitNumber}` : '';
  const period = rp.rentRecord ? `${rp.rentRecord.year}/${String(rp.rentRecord.month).padStart(2, '0')}` : null;
  const amount = Number(rp.amount);
  const text = `${title}\n\n${room ? `${room} ` : ''}${rp.tenant.name}\n金額：${fmt(amount)}\n轉帳日：${ymd(rp.transferDate)}${rp.last5 ? `\n末五碼：${rp.last5}` : ''}${period ? `\n期別：${period}` : ''}${rp.note ? `\n備註：${rp.note}` : ''}\n\n請對過存摺後到「轉帳回報」確認入帳：\n${config.appUrl}/finance/transfers`;
  return sendLandlordMessages(rp.userId, [flex(`${title}：${rp.tenant.name} ${fmt(amount)}`, card({
    title,
    subtitle: '對過存摺後直接按下方按鈕',
    tone: 'warning',
    body: [
      row('租客', rp.tenant.name),
      ...(room ? [row('物件', room)] : []),
      row('金額', fmt(amount), { bold: true, big: true }),
      row('轉帳日', ymd(rp.transferDate)),
      ...(rp.last5 ? [row('末五碼', rp.last5)] : []),
      ...(period ? [row('期別', period)] : []),
      ...(rp.note ? [txt(rp.note, { size: 'xs', color: '#6B7280', margin: 'md' })] : []),
      ...(!rp.rentRecordId ? [txt('⚠️ 沒有對應的未繳帳單，請到後台選擇要入帳的租金單。', { size: 'xs', color: '#B91C1C', margin: 'md' })] : []),
    ],
    buttons: [
      ...(rp.rentRecordId ? [pbButton('確認入帳', `act=tr_ok&id=${rp.id}`, true, '確認入帳')] : []),
      pbButton('金額不對／查無款項', `act=tr_no&id=${rp.id}`),
      ...(rp.screenshot ? [uriButton('看轉帳截圖', `${config.appUrl}/api${rp.screenshot}`, false)] : [uriButton('到後台處理', `${config.appUrl}/finance/transfers`, false)]),
    ],
  }))], text);
}

// ── 租客（公開，憑 token）：回報已轉帳 ──────────────────────────
export async function submitTransferReport(req: Request, res: Response) {
  const tenant = await prisma.tenant.findUnique({ where: { payToken: req.params.token } });
  if (!tenant) {
    res.status(404).json({ error: '連結無效，請向管理員索取新的付款連結' });
    return;
  }
  // 先驗證欄位再存截圖，避免無效回報留下孤兒檔案
  const amount = Math.round(Number(req.body.amount));
  const dateStr = String(req.body.transferDate ?? '');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    res.status(400).json({ error: '請填寫正確的轉帳金額' });
    return;
  }
  const screenshot = typeof req.body.screenshot === 'string' && req.body.screenshot
    ? saveBase64Image(req.body.screenshot, 'transfers')
    : null;
  const r = await createTransferReport(tenant, {
    amount,
    dateStr,
    last5: req.body.last5,
    note: req.body.note,
    screenshot,
    rentRecordId: req.body.rentRecordId,
    source: 'LINK',
  });
  if (!r.ok) {
    res.status(r.status).json({ error: r.error });
    return;
  }
  res.status(201).json({ id: r.id, status: 'PENDING' });
}

// ── 管理員：回報清單 ─────────────────────────────────────────
export async function listTransferReports(req: AuthRequest, res: Response) {
  const status = String(req.query.status ?? '');
  const reports = await prisma.transferReport.findMany({
    where: {
      userId: req.userId!,
      ...(['PENDING', 'CONFIRMED', 'REJECTED'].includes(status) ? { status: status as any } : {}),
    },
    include: {
      tenant: {
        include: {
          contracts: { where: { status: 'ACTIVE' }, include: { unit: { include: { property: true } } }, take: 1 },
        },
      },
      rentRecord: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json(reports.map((r) => {
    const c = r.tenant.contracts[0];
    return {
      id: r.id,
      tenantId: r.tenantId,
      tenantName: r.tenant.name,
      tenantPhone: r.tenant.phone,
      room: c ? `${c.unit.property.name} ${c.unit.unitNumber}` : '',
      amount: Number(r.amount),
      transferDate: r.transferDate,
      last5: r.last5,
      screenshot: r.screenshot,
      note: r.note,
      status: r.status,
      rejectReason: r.rejectReason,
      handledAt: r.handledAt,
      createdAt: r.createdAt,
      rentRecord: r.rentRecord
        ? {
            id: r.rentRecord.id,
            year: r.rentRecord.year,
            month: r.rentRecord.month,
            amount: Number(r.rentRecord.amount),
            paidAmount: Number(r.rentRecord.paidAmount ?? 0),
            status: r.rentRecord.status,
          }
        : null,
    };
  }));
}

async function findOwnPending(id: string, userId: string) {
  return prisma.transferReport.findFirst({ where: { id, userId, status: 'PENDING' }, include: { tenant: true } });
}

// ── 確認入帳（管理員按鈕、匯入對帳單自動比對共用）──────────────────
export type ApplyResult =
  | { ok: true; rentStatus: 'PAID' | 'PARTIAL'; lineSent: boolean; rentRecordId: string }
  | { ok: false; status: number; error: string };

export async function applyTransferReport(
  reportId: string,
  userId: string,
  opts: { amount?: number; rentRecordId?: string; payment?: { providerTxnId: string; provider: string; payerName?: string; raw?: unknown } } = {},
): Promise<ApplyResult> {
  const report = await findOwnPending(reportId, userId);
  if (!report) return { ok: false, status: 404, error: '找不到待確認的回報（可能已處理過）' };
  const amount = opts.amount != null ? Math.round(Number(opts.amount)) : Number(report.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, status: 400, error: '入帳金額不正確' };
  const rentRecordId = opts.rentRecordId ?? report.rentRecordId;
  const record = rentRecordId
    ? await prisma.rentRecord.findFirst({
        where: { id: rentRecordId, contract: { tenantId: report.tenantId, unit: { property: { userId } } } },
      })
    : null;
  if (!record) return { ok: false, status: 400, error: '請先選擇要入帳的租金單（這位租客目前沒有對應的未繳帳單）' };

  const totalPaid = Number(record.paidAmount ?? 0) + amount;
  const fullyPaid = totalPaid >= Number(record.amount);
  await prisma.$transaction([
    prisma.rentRecord.update({
      where: { id: record.id },
      data: {
        paidAmount: totalPaid,
        paidDate: report.transferDate,
        status: fullyPaid ? 'PAID' : 'PARTIAL',
        paymentMethod: 'TRANSFER',
      },
    }),
    prisma.transferReport.update({
      where: { id: report.id },
      data: { status: 'CONFIRMED', rentRecordId: record.id, amount, handledAt: new Date() },
    }),
    ...(opts.payment
      ? [prisma.payment.create({
          data: {
            userId,
            contractId: record.contractId,
            rentRecordId: record.id,
            amount,
            paidAt: report.transferDate,
            provider: opts.payment.provider,
            providerTxnId: opts.payment.providerTxnId,
            payerName: opts.payment.payerName,
            status: 'MANUAL',
            reconciledAt: new Date(),
            rawPayload: (opts.payment.raw ?? null) as any,
            note: '匯入對帳單，與租客轉帳回報（金額＋末五碼）相符，自動確認',
          },
        })]
      : []),
  ]);

  const period = `${record.year}/${String(record.month).padStart(2, '0')}`;
  const remaining = Number(record.amount) - totalPaid;
  const { sendRentReceipt } = await import('../services/receiptService');
  const lineSent = await sendRentReceipt(record.id, amount, report.transferDate);
  const { settleOverpayment } = await import('../services/rentService');
  await settleOverpayment(record.id).catch((e) => console.error('[credit] settle', e));
  return { ok: true, rentStatus: fullyPaid ? 'PAID' : 'PARTIAL', lineSent, rentRecordId: record.id };
}

// ── 管理員：確認入帳 → 寫入租金單 + LINE 通知租客 ────────────────
export async function confirmTransferReport(req: AuthRequest, res: Response) {
  const r = await applyTransferReport(req.params.id, req.userId!, {
    amount: req.body.amount != null ? Number(req.body.amount) : undefined,
    rentRecordId: req.body.rentRecordId,
  });
  if (!r.ok) {
    res.status(r.status).json({ error: r.error });
    return;
  }
  res.json({ ok: true, rentStatus: r.rentStatus, lineSent: r.lineSent });
}

// ── 管理員：查無款項，退回 ───────────────────────────────────
export async function rejectTransferReport(req: AuthRequest, res: Response) {
  const r = await rejectReport(req.params.id, req.userId!, req.body.reason);
  if (!r.ok) {
    res.status(404).json({ error: r.error });
    return;
  }
  res.json({ ok: true, lineSent: r.lineSent });
}

/** 退回轉帳回報並 LINE 通知租客（後台按鈕、房東在 LINE 按「金額不對」共用） */
export async function rejectReport(id: string, userId: string, rawReason?: string) {
  const report = await findOwnPending(id, userId);
  if (!report) return { ok: false as const, error: '找不到待確認的回報（可能已處理過）' };
  const reason = String(rawReason ?? '').trim().slice(0, 200) || '查無此筆入帳';
  await prisma.transferReport.update({
    where: { id: report.id },
    data: { status: 'REJECTED', rejectReason: reason, handledAt: new Date() },
  });
  const lineSent = await sendTenantMessage(
    report.tenantId,
    `⚠️ 轉帳回報未通過\n\n${report.tenant.name} 您好，您回報 ${ymd(report.transferDate)} 轉帳 ${fmt(Number(report.amount))}，管理員目前${reason}。\n請確認轉帳是否成功，或直接聯絡管理員。`,
  );
  return { ok: true as const, lineSent, tenantName: report.tenant.name, amount: Number(report.amount) };
}
