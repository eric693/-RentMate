import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { BANKS, buildStatement, realVirtualAccount } from '../services/statementService';
import { sendTenantMessage } from '../services/lineService';
import { readSheet, guessMapping, importStatement } from '../services/bankImportService';

async function ownContract(id: string, userId: string) {
  return prisma.contract.findFirst({ where: { id, unit: { property: { userId } } } });
}

// ── 合約的銀行虛擬帳號（銀行配發，管理員填入）──────────────────────
export async function getBankAccount(req: AuthRequest, res: Response) {
  if (!(await ownContract(req.params.id, req.userId!))) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  res.json(await realVirtualAccount(req.params.id));
}

export async function setBankAccount(req: AuthRequest, res: Response) {
  if (!(await ownContract(req.params.id, req.userId!))) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  const bank = String(req.body.bank ?? '').toUpperCase();
  const accountNumber = String(req.body.accountNumber ?? '').replace(/[\s-]/g, '');
  if (!/^\d{8,16}$/.test(accountNumber)) {
    res.status(400).json({ error: '虛擬帳號請填 8～16 位數字' });
    return;
  }
  let bankName: string;
  let bankCode: string;
  if (BANKS[bank]) {
    ({ name: bankName, code: bankCode } = BANKS[bank]);
  } else if (bank === 'OTHER') {
    bankName = String(req.body.bankName ?? '').trim().slice(0, 30);
    bankCode = String(req.body.bankCode ?? '').trim();
    if (!bankName || !/^\d{3}$/.test(bankCode)) {
      res.status(400).json({ error: '請填銀行名稱與 3 碼銀行代碼' });
      return;
    }
  } else {
    res.status(400).json({ error: '請選擇銀行' });
    return;
  }
  const taken = await prisma.virtualAccount.findUnique({ where: { accountNumber } });
  if (taken && taken.contractId !== req.params.id) {
    res.status(409).json({ error: '這個虛擬帳號已經設定在另一份合約上' });
    return;
  }
  const data = { provider: BANKS[bank] ? bank : 'OTHER', bankName, bankCode, accountNumber };
  const va = await prisma.virtualAccount.upsert({
    where: { contractId: req.params.id },
    create: { contractId: req.params.id, ...data },
    update: data,
  });
  res.json(va);
}

export async function removeBankAccount(req: AuthRequest, res: Response) {
  if (!(await ownContract(req.params.id, req.userId!))) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  const va = await prisma.virtualAccount.findUnique({ where: { contractId: req.params.id }, include: { _count: { select: { payments: true } } } });
  if (!va) {
    res.json({ ok: true });
    return;
  }
  if (va._count.payments > 0) {
    // 已有入帳掛在這個帳號上，保留紀錄，只是不再顯示給租客
    await prisma.virtualAccount.update({ where: { id: va.id }, data: { provider: 'SANDBOX' } });
  } else {
    await prisma.virtualAccount.delete({ where: { id: va.id } });
  }
  res.json({ ok: true });
}

// ── 帳單 ─────────────────────────────────────────────────────
export async function previewStatement(req: AuthRequest, res: Response) {
  if (!(await ownContract(req.params.id, req.userId!))) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  res.json(await buildStatement(req.params.id));
}

export async function sendStatement(req: AuthRequest, res: Response) {
  if (!(await ownContract(req.params.id, req.userId!))) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  const st = await buildStatement(req.params.id);
  const lineSent = st.lineBound ? await sendTenantMessage(st.tenantId, st.text) : false;
  res.json({ ...st, lineSent });
}

/** 一次寄出所有有未繳款項的帳單；沒綁 LINE 的回傳文字讓管理員自己轉傳 */
export async function sendAllStatements(req: AuthRequest, res: Response) {
  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      unit: { property: { userId: req.userId! } },
      rentRecords: { some: { status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } } },
    },
    select: { id: true },
  });
  let sent = 0;
  const notSent: { contractId: string; tenantName: string; room: string; text: string }[] = [];
  for (const c of contracts) {
    const st = await buildStatement(c.id);
    const ok = st.lineBound ? await sendTenantMessage(st.tenantId, st.text) : false;
    if (ok) sent++;
    else notSent.push({ contractId: c.id, tenantName: st.tenantName, room: st.room, text: st.text });
  }
  res.json({ total: contracts.length, sent, notSent });
}

// ── 匯入銀行交易明細 ──────────────────────────────────────────
// 前端先 preview 看系統猜的欄位，必要時手動調整，再送出匯入。
export async function previewImport(req: AuthRequest, res: Response) {
  try {
    const rows = readSheet(String(req.body.file ?? ''), String(req.body.filename ?? ''));
    const g = guessMapping(rows);
    res.json({
      headerRow: g.headerRow,
      headers: rows[g.headerRow] ?? [],
      sample: rows.slice(g.headerRow + 1, g.headerRow + 16),
      totalRows: Math.max(0, rows.length - g.headerRow - 1),
      mapping: g.mapping,
      maxCols: rows.reduce((m, r) => Math.max(m, r.length), 0),
    });
  } catch (e: any) {
    res.status(400).json({ error: e?.message ? `無法讀取檔案：${e.message}` : '無法讀取檔案，請確認是 Excel 或 CSV' });
  }
}

export async function runImport(req: AuthRequest, res: Response) {
  const m = req.body.mapping ?? {};
  const col = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
  const mapping = {
    date: Number(m.date),
    credit: Number(m.credit),
    text: Array.isArray(m.text) ? m.text.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0) : [],
    name: col(m.name),
    balance: col(m.balance),
  };
  if (!Number.isInteger(mapping.date) || mapping.date < 0 || !Number.isInteger(mapping.credit) || mapping.credit < 0) {
    res.status(400).json({ error: '請指定「交易日期」與「存入金額」是哪一欄' });
    return;
  }
  const bank = ['FUBON', 'ESUN'].includes(String(req.body.bank)) ? String(req.body.bank) : 'OTHER';
  let rows: string[][];
  try {
    rows = readSheet(String(req.body.file ?? ''), String(req.body.filename ?? ''));
  } catch (e: any) {
    res.status(400).json({ error: `無法讀取檔案：${e?.message ?? ''}` });
    return;
  }
  const headerRow = Math.max(0, Math.min(Number(req.body.headerRow) || 0, rows.length - 1));
  res.json(await importStatement(req.userId!, rows, headerRow, mapping, bank));
}
