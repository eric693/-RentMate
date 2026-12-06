import { contractChainIds, latestContractId } from './contractChain';
import crypto from 'crypto';
import { prisma } from '../app';
import { config } from '../config';

// 收款帳戶與每月帳單：
//   - 合約可設定銀行配發的虛擬帳號（富邦／玉山／其他），租客每月匯同一個帳號
//   - 沒設虛擬帳號的合約，退回顯示房東在設定頁填的收款帳戶
//   - 帳單 = 該合約所有未結清租金單 + 匯款帳號 + 付款連結，LINE 發給租客

export const BANKS: Record<string, { name: string; code: string }> = {
  FUBON: { name: '台北富邦銀行', code: '012' },
  ESUN: { name: '玉山銀行', code: '808' },
};

const fmt = (n: number) => `NT$${n.toLocaleString()}`;
const ymdTW = (d: Date) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(d);

/** 合約的真實虛擬帳號（系統沙盒產生的模擬帳號不算，不能給租客匯款） */
export async function realVirtualAccount(contractId: string) {
  const va = await prisma.virtualAccount.findUnique({ where: { contractId } });
  if (!va || va.provider === 'SANDBOX') return null;
  return va;
}

/** 給租客看的匯款帳號文字；都沒設定時回傳 null */
export async function payAccountText(contractId: string, landlordId: string): Promise<string | null> {
  const va = await realVirtualAccount(contractId);
  if (va) return `${va.bankName ?? ''}（${va.bankCode}）\n虛擬帳號：${va.accountNumber}`.trim();
  const user = await prisma.user.findUnique({ where: { id: landlordId }, select: { bankInfo: true } });
  return user?.bankInfo?.trim() || null;
}

/** 單行版本（放進合約書） */
export async function payAccountInline(contractId: string, landlordId: string): Promise<string> {
  const text = await payAccountText(contractId, landlordId);
  return text ? text.replace(/\n+/g, '　') : '甲方另行指定之帳戶';
}

/** 取得（必要時產生）租客專屬付款連結 */
export async function ensurePayLink(tenantId: string): Promise<string> {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { payToken: true } });
  let token = t.payToken;
  if (!token) {
    token = crypto.randomBytes(18).toString('base64url');
    await prisma.tenant.update({ where: { id: tenantId }, data: { payToken: token } });
  }
  return `${config.appUrl}/pay/${token}`;
}

export interface Statement {
  contractId: string;
  tenantId: string;
  tenantName: string;
  lineBound: boolean;
  room: string;
  items: { rentRecordId: string; label: string; dueDate: Date; remaining: number; overdue: boolean }[];
  total: number;
  account: string | null;
  url: string;
  text: string;
}

/**
 * 組出合約目前的帳單。
 * headline 可覆寫開頭（例：到期前提醒、今日到期、逾期催繳）。
 */
export async function buildStatement(fromContractId: string, headline?: string): Promise<Statement> {
  // 舊約的欠款 → 用目前生效的新約出帳單（帳號、房號以新約為準，內容含舊約未繳）
  const contractId = await latestContractId(fromContractId);
  const c = await prisma.contract.findUniqueOrThrow({
    where: { id: contractId },
    include: { tenant: true, unit: { include: { property: true } } },
  });
  const records = await prisma.rentRecord.findMany({
    where: { contractId: { in: await contractChainIds(contractId) }, status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });
  const now = Date.now();
  const items = records.map((r) => ({
    rentRecordId: r.id,
    label: `${r.year}/${String(r.month).padStart(2, '0')} 租金${r.status === 'PARTIAL' ? '（已繳部分）' : ''}`,
    dueDate: r.dueDate,
    remaining: Number(r.amount) - Number(r.paidAmount ?? 0),
    overdue: r.dueDate.getTime() < now - 86400000,
  }));
  const total = items.reduce((s, i) => s + i.remaining, 0);
  const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
  const account = await payAccountText(contractId, c.unit.property.userId);
  const url = await ensurePayLink(c.tenantId);

  const lines: string[] = [];
  lines.push(headline ?? `🧾 ${room} 租金帳單`);
  lines.push('', `${c.tenant.name} 您好，`);
  if (items.length === 0) {
    lines.push('目前沒有未繳的款項，謝謝您！');
  } else {
    for (const i of items) {
      lines.push(`${i.label}　${fmt(i.remaining)}${i.overdue ? '（已逾期）' : `（${ymdTW(i.dueDate)} 到期）`}`);
    }
    lines.push('──────────', `合計應繳　${fmt(total)}`);
    if (account) lines.push('', '💳 請匯入：', account);
    lines.push('', '轉帳後可點下方連結查看帳單、回報已轉帳：', url);
  }

  return {
    contractId,
    tenantId: c.tenantId,
    tenantName: c.tenant.name,
    lineBound: Boolean(c.tenant.lineUserId),
    room,
    items,
    total,
    account,
    url,
    text: lines.join('\n'),
  };
}
