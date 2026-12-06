import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { BANKS, buildStatement, realVirtualAccount } from '../services/statementService';
import { sendTenantMessage, sendTenantStatement } from '../services/lineService';
import { readSheet, guessMapping, importStatement } from '../services/bankImportService';
import { VA_BANKS, allocateAccount, buildAccount, getRule, normalizeRule, serialDigits, toRule, validateAccount } from '../services/bankVaService';

async function ownContract(id: string, userId: string) {
  return prisma.contract.findFirst({ where: { id, unit: { property: { userId } } } });
}

/** 合約配發／更換虛擬帳號後 LINE 通知租客（只在帳號真的變了才發） */
async function notifyAccount(contractId: string, va: { bankName: string | null; bankCode: string | null; accountNumber: string }, changed: boolean) {
  const c = await prisma.contract.findUnique({ where: { id: contractId }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!c || c.status !== 'ACTIVE' || !c.tenant.lineUserId) return false;
  return sendTenantMessage(
    c.tenantId,
    `💳 ${changed ? '匯款帳號已更換' : '您的專屬匯款帳號'}\n\n${c.tenant.name} 您好，${c.unit.property.name} ${c.unit.unitNumber} 的租金${changed ? '請改匯入以下新帳號' : '之後請匯入以下帳號'}：\n\n${va.bankName ?? ''}（${va.bankCode ?? ''}）\n虛擬帳號：${va.accountNumber}\n\n這是您專屬的帳號，匯款後系統會自動對帳，不必再另外通知。${changed ? '\n舊帳號請勿再使用。' : ''}\n\n傳「帳單」可隨時查詢應繳金額。`,
  );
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
  // 房東設定過銀行的帳號規則 → 檢查企業代號、長度、檢查碼，避免抄錯帳號害租客被退匯
  const rule = BANKS[bank] ? await getRule(req.userId!, bank) : null;
  const ruleErr = rule && validateAccount(rule, accountNumber);
  if (ruleErr) {
    res.status(400).json({ error: ruleErr });
    return;
  }
  const taken = await prisma.virtualAccount.findUnique({ where: { accountNumber } });
  if (taken && taken.contractId !== req.params.id) {
    res.status(409).json({ error: '這個虛擬帳號已經設定在另一份合約上' });
    return;
  }
  const data = { provider: BANKS[bank] ? bank : 'OTHER', bankName, bankCode, accountNumber };
  const before = await realVirtualAccount(req.params.id);
  const va = await prisma.virtualAccount.upsert({
    where: { contractId: req.params.id },
    create: { contractId: req.params.id, ...data },
    update: data,
  });
  const lineSent = before?.accountNumber === accountNumber ? false : await notifyAccount(req.params.id, va, Boolean(before));
  res.json({ ...va, lineSent });
}

/** 依設定頁的帳號規則自動配發（合約已有真實虛擬帳號時不覆蓋） */
export async function autoBankAccount(req: AuthRequest, res: Response) {
  const bank = String(req.body.bank ?? '').toUpperCase();
  if (!(VA_BANKS as readonly string[]).includes(bank)) {
    res.status(400).json({ error: '這家銀行還不支援自動配發' });
    return;
  }
  if (!(await ownContract(req.params.id, req.userId!))) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  if (!(await getRule(req.userId!, bank))) {
    res.status(400).json({ error: '請先到「設定 → 收款帳戶」填寫富邦虛擬帳號規則' });
    return;
  }
  if (await realVirtualAccount(req.params.id)) {
    res.status(409).json({ error: '這份合約已經有虛擬帳號了，要換號請先移除' });
    return;
  }
  try {
    const va = await allocateAccount(req.userId!, bank, req.params.id);
    const lineSent = await notifyAccount(req.params.id, va, false);
    res.json({ ...va, lineSent });
  } catch (e: any) {
    res.status(400).json({ error: e?.message ?? '配發失敗' });
  }
}

// ── 銀行虛擬帳號規則（設定頁）────────────────────────────────
function vaBank(req: AuthRequest, res: Response): string | null {
  const bank = String(req.params.bank ?? '').toUpperCase();
  if ((VA_BANKS as readonly string[]).includes(bank)) return bank;
  res.status(404).json({ error: '不支援的銀行' });
  return null;
}

function describeConfig(c: { prefix: string; length: number; checkMethod: string; weights: string; nextSerial: number } | null) {
  if (!c) return null;
  const rule = toRule(c);
  let next: string | null = null;
  try { next = buildAccount(rule, c.nextSerial); } catch { /* 流水號用完 */ }
  return { prefix: c.prefix, length: c.length, checkMethod: c.checkMethod, weights: c.weights, nextSerial: c.nextSerial, serialDigits: serialDigits(rule), next };
}

export async function getVaConfig(req: AuthRequest, res: Response) {
  const bank = vaBank(req, res);
  if (!bank) return;
  const c = await prisma.bankVaConfig.findUnique({ where: { userId_bank: { userId: req.userId!, bank } } });
  res.json(describeConfig(c));
}

export async function setVaConfig(req: AuthRequest, res: Response) {
  const bank = vaBank(req, res);
  if (!bank) return;
  let rule;
  try {
    rule = normalizeRule(req.body);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
    return;
  }
  const other = await prisma.bankVaConfig.findUnique({ where: { bank_prefix: { bank, prefix: rule.prefix } } });
  if (other && other.userId !== req.userId) {
    res.status(409).json({ error: '這個企業代號已被其他帳號使用，請確認是否填錯' });
    return;
  }
  // 起始流水號：選填，例如之前已在銀行端用過一些號碼
  const startRaw = req.body.nextSerial;
  const start = startRaw === undefined || startRaw === null || startRaw === '' ? undefined : Number(startRaw);
  if (start !== undefined && (!Number.isInteger(start) || start < 0 || String(start).length > serialDigits(rule))) {
    res.status(400).json({ error: `下一個流水號請填 0～${'9'.repeat(serialDigits(rule))} 的整數` });
    return;
  }
  const data = { prefix: rule.prefix, length: rule.length, checkMethod: rule.checkMethod, weights: rule.weights.join(',') };
  const c = await prisma.bankVaConfig.upsert({
    where: { userId_bank: { userId: req.userId!, bank } },
    create: { userId: req.userId!, bank, ...data, nextSerial: start ?? 1 },
    update: { ...data, ...(start !== undefined ? { nextSerial: start } : {}) },
  });
  res.json(describeConfig(c));
}

export async function removeVaConfig(req: AuthRequest, res: Response) {
  const bank = vaBank(req, res);
  if (!bank) return;
  await prisma.bankVaConfig.deleteMany({ where: { userId: req.userId!, bank } });
  res.json({ ok: true });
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
  const lineSent = st.lineBound ? await sendTenantStatement(st.tenantId, st) : false;
  res.json({ ...st, lineSent });
}

/** 一次寄出所有有未繳款項的帳單；沒綁 LINE 的回傳文字讓管理員自己轉傳 */
export async function sendAllStatements(req: AuthRequest, res: Response) {
  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      unit: { property: { userId: req.userId! } },
      // 續約後舊約沒繳清的也要算進來（帳單內容會連舊約一起列）
      OR: [
        { rentRecords: { some: { status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } } } },
        { renewedFrom: { rentRecords: { some: { status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } } } } },
      ],
    },
    select: { id: true },
  });
  let sent = 0;
  const notSent: { contractId: string; tenantName: string; room: string; text: string }[] = [];
  for (const c of contracts) {
    const st = await buildStatement(c.id);
    const ok = st.lineBound ? await sendTenantStatement(st.tenantId, st) : false;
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
