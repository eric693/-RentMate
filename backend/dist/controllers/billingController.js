"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBankAccount = getBankAccount;
exports.setBankAccount = setBankAccount;
exports.autoBankAccount = autoBankAccount;
exports.getVaConfig = getVaConfig;
exports.setVaConfig = setVaConfig;
exports.removeVaConfig = removeVaConfig;
exports.removeBankAccount = removeBankAccount;
exports.previewStatement = previewStatement;
exports.sendStatement = sendStatement;
exports.sendAllStatements = sendAllStatements;
exports.previewImport = previewImport;
exports.runImport = runImport;
const app_1 = require("../app");
const statementService_1 = require("../services/statementService");
const lineService_1 = require("../services/lineService");
const bankImportService_1 = require("../services/bankImportService");
const bankVaService_1 = require("../services/bankVaService");
async function ownContract(id, userId) {
    return app_1.prisma.contract.findFirst({ where: { id, unit: { property: { userId } } } });
}
/** 合約配發／更換虛擬帳號後 LINE 通知租客（只在帳號真的變了才發） */
async function notifyAccount(contractId, va, changed) {
    const c = await app_1.prisma.contract.findUnique({ where: { id: contractId }, include: { tenant: true, unit: { include: { property: true } } } });
    if (!c || c.status !== 'ACTIVE' || !c.tenant.lineUserId)
        return false;
    return (0, lineService_1.sendTenantMessage)(c.tenantId, `💳 ${changed ? '匯款帳號已更換' : '您的專屬匯款帳號'}\n\n${c.tenant.name} 您好，${c.unit.property.name} ${c.unit.unitNumber} 的租金${changed ? '請改匯入以下新帳號' : '之後請匯入以下帳號'}：\n\n${va.bankName ?? ''}（${va.bankCode ?? ''}）\n虛擬帳號：${va.accountNumber}\n\n這是您專屬的帳號，匯款後系統會自動對帳，不必再另外通知。${changed ? '\n舊帳號請勿再使用。' : ''}\n\n傳「帳單」可隨時查詢應繳金額。`);
}
// ── 合約的銀行虛擬帳號（銀行配發，管理員填入）──────────────────────
async function getBankAccount(req, res) {
    if (!(await ownContract(req.params.id, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    res.json(await (0, statementService_1.realVirtualAccount)(req.params.id));
}
async function setBankAccount(req, res) {
    if (!(await ownContract(req.params.id, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const bank = String(req.body.bank ?? '').toUpperCase();
    const accountNumber = String(req.body.accountNumber ?? '').replace(/[\s-]/g, '');
    if (!/^\d{8,16}$/.test(accountNumber)) {
        res.status(400).json({ error: '虛擬帳號請填 8～16 位數字' });
        return;
    }
    let bankName;
    let bankCode;
    if (statementService_1.BANKS[bank]) {
        ({ name: bankName, code: bankCode } = statementService_1.BANKS[bank]);
    }
    else if (bank === 'OTHER') {
        bankName = String(req.body.bankName ?? '').trim().slice(0, 30);
        bankCode = String(req.body.bankCode ?? '').trim();
        if (!bankName || !/^\d{3}$/.test(bankCode)) {
            res.status(400).json({ error: '請填銀行名稱與 3 碼銀行代碼' });
            return;
        }
    }
    else {
        res.status(400).json({ error: '請選擇銀行' });
        return;
    }
    // 房東設定過銀行的帳號規則 → 檢查企業代號、長度、檢查碼，避免抄錯帳號害租客被退匯
    const rule = statementService_1.BANKS[bank] ? await (0, bankVaService_1.getRule)(req.userId, bank) : null;
    const ruleErr = rule && (0, bankVaService_1.validateAccount)(rule, accountNumber);
    if (ruleErr) {
        res.status(400).json({ error: ruleErr });
        return;
    }
    const taken = await app_1.prisma.virtualAccount.findUnique({ where: { accountNumber } });
    if (taken && taken.contractId !== req.params.id) {
        res.status(409).json({ error: '這個虛擬帳號已經設定在另一份合約上' });
        return;
    }
    const data = { provider: statementService_1.BANKS[bank] ? bank : 'OTHER', bankName, bankCode, accountNumber };
    const before = await (0, statementService_1.realVirtualAccount)(req.params.id);
    const va = await app_1.prisma.virtualAccount.upsert({
        where: { contractId: req.params.id },
        create: { contractId: req.params.id, ...data },
        update: data,
    });
    const lineSent = before?.accountNumber === accountNumber ? false : await notifyAccount(req.params.id, va, Boolean(before));
    res.json({ ...va, lineSent });
}
/** 依設定頁的帳號規則自動配發（合約已有真實虛擬帳號時不覆蓋） */
async function autoBankAccount(req, res) {
    const bank = String(req.body.bank ?? '').toUpperCase();
    if (!bankVaService_1.VA_BANKS.includes(bank)) {
        res.status(400).json({ error: '這家銀行還不支援自動配發' });
        return;
    }
    if (!(await ownContract(req.params.id, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    if (!(await (0, bankVaService_1.getRule)(req.userId, bank))) {
        res.status(400).json({ error: '請先到「設定 → 收款帳戶」填寫富邦虛擬帳號規則' });
        return;
    }
    if (await (0, statementService_1.realVirtualAccount)(req.params.id)) {
        res.status(409).json({ error: '這份合約已經有虛擬帳號了，要換號請先移除' });
        return;
    }
    try {
        const va = await (0, bankVaService_1.allocateAccount)(req.userId, bank, req.params.id);
        const lineSent = await notifyAccount(req.params.id, va, false);
        res.json({ ...va, lineSent });
    }
    catch (e) {
        res.status(400).json({ error: e?.message ?? '配發失敗' });
    }
}
// ── 銀行虛擬帳號規則（設定頁）────────────────────────────────
function vaBank(req, res) {
    const bank = String(req.params.bank ?? '').toUpperCase();
    if (bankVaService_1.VA_BANKS.includes(bank))
        return bank;
    res.status(404).json({ error: '不支援的銀行' });
    return null;
}
function describeConfig(c) {
    if (!c)
        return null;
    const rule = (0, bankVaService_1.toRule)(c);
    let next = null;
    try {
        next = (0, bankVaService_1.buildAccount)(rule, c.nextSerial);
    }
    catch { /* 流水號用完 */ }
    return { prefix: c.prefix, length: c.length, checkMethod: c.checkMethod, weights: c.weights, nextSerial: c.nextSerial, serialDigits: (0, bankVaService_1.serialDigits)(rule), next };
}
async function getVaConfig(req, res) {
    const bank = vaBank(req, res);
    if (!bank)
        return;
    const c = await app_1.prisma.bankVaConfig.findUnique({ where: { userId_bank: { userId: req.userId, bank } } });
    res.json(describeConfig(c));
}
async function setVaConfig(req, res) {
    const bank = vaBank(req, res);
    if (!bank)
        return;
    let rule;
    try {
        rule = (0, bankVaService_1.normalizeRule)(req.body);
    }
    catch (e) {
        res.status(400).json({ error: e.message });
        return;
    }
    const other = await app_1.prisma.bankVaConfig.findUnique({ where: { bank_prefix: { bank, prefix: rule.prefix } } });
    if (other && other.userId !== req.userId) {
        res.status(409).json({ error: '這個企業代號已被其他帳號使用，請確認是否填錯' });
        return;
    }
    // 起始流水號：選填，例如之前已在銀行端用過一些號碼
    const startRaw = req.body.nextSerial;
    const start = startRaw === undefined || startRaw === null || startRaw === '' ? undefined : Number(startRaw);
    if (start !== undefined && (!Number.isInteger(start) || start < 0 || String(start).length > (0, bankVaService_1.serialDigits)(rule))) {
        res.status(400).json({ error: `下一個流水號請填 0～${'9'.repeat((0, bankVaService_1.serialDigits)(rule))} 的整數` });
        return;
    }
    const data = { prefix: rule.prefix, length: rule.length, checkMethod: rule.checkMethod, weights: rule.weights.join(',') };
    const c = await app_1.prisma.bankVaConfig.upsert({
        where: { userId_bank: { userId: req.userId, bank } },
        create: { userId: req.userId, bank, ...data, nextSerial: start ?? 1 },
        update: { ...data, ...(start !== undefined ? { nextSerial: start } : {}) },
    });
    res.json(describeConfig(c));
}
async function removeVaConfig(req, res) {
    const bank = vaBank(req, res);
    if (!bank)
        return;
    await app_1.prisma.bankVaConfig.deleteMany({ where: { userId: req.userId, bank } });
    res.json({ ok: true });
}
async function removeBankAccount(req, res) {
    if (!(await ownContract(req.params.id, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const va = await app_1.prisma.virtualAccount.findUnique({ where: { contractId: req.params.id }, include: { _count: { select: { payments: true } } } });
    if (!va) {
        res.json({ ok: true });
        return;
    }
    if (va._count.payments > 0) {
        // 已有入帳掛在這個帳號上，保留紀錄，只是不再顯示給租客
        await app_1.prisma.virtualAccount.update({ where: { id: va.id }, data: { provider: 'SANDBOX' } });
    }
    else {
        await app_1.prisma.virtualAccount.delete({ where: { id: va.id } });
    }
    res.json({ ok: true });
}
// ── 帳單 ─────────────────────────────────────────────────────
async function previewStatement(req, res) {
    if (!(await ownContract(req.params.id, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    res.json(await (0, statementService_1.buildStatement)(req.params.id));
}
async function sendStatement(req, res) {
    if (!(await ownContract(req.params.id, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const st = await (0, statementService_1.buildStatement)(req.params.id);
    const lineSent = st.lineBound ? await (0, lineService_1.sendTenantStatement)(st.tenantId, st) : false;
    res.json({ ...st, lineSent });
}
/** 一次寄出所有有未繳款項的帳單；沒綁 LINE 的回傳文字讓管理員自己轉傳 */
async function sendAllStatements(req, res) {
    const contracts = await app_1.prisma.contract.findMany({
        where: {
            status: 'ACTIVE',
            unit: { property: { userId: req.userId } },
            // 續約後舊約沒繳清的也要算進來（帳單內容會連舊約一起列）
            OR: [
                { rentRecords: { some: { status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } } } },
                { renewedFrom: { rentRecords: { some: { status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } } } } },
            ],
        },
        select: { id: true },
    });
    let sent = 0;
    const notSent = [];
    for (const c of contracts) {
        const st = await (0, statementService_1.buildStatement)(c.id);
        const ok = st.lineBound ? await (0, lineService_1.sendTenantStatement)(st.tenantId, st) : false;
        if (ok)
            sent++;
        else
            notSent.push({ contractId: c.id, tenantName: st.tenantName, room: st.room, text: st.text });
    }
    res.json({ total: contracts.length, sent, notSent });
}
// ── 匯入銀行交易明細 ──────────────────────────────────────────
// 前端先 preview 看系統猜的欄位，必要時手動調整，再送出匯入。
async function previewImport(req, res) {
    try {
        const rows = (0, bankImportService_1.readSheet)(String(req.body.file ?? ''), String(req.body.filename ?? ''));
        const g = (0, bankImportService_1.guessMapping)(rows);
        res.json({
            headerRow: g.headerRow,
            headers: rows[g.headerRow] ?? [],
            sample: rows.slice(g.headerRow + 1, g.headerRow + 16),
            totalRows: Math.max(0, rows.length - g.headerRow - 1),
            mapping: g.mapping,
            maxCols: rows.reduce((m, r) => Math.max(m, r.length), 0),
        });
    }
    catch (e) {
        res.status(400).json({ error: e?.message ? `無法讀取檔案：${e.message}` : '無法讀取檔案，請確認是 Excel 或 CSV' });
    }
}
async function runImport(req, res) {
    const m = req.body.mapping ?? {};
    const col = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
    const mapping = {
        date: Number(m.date),
        credit: Number(m.credit),
        text: Array.isArray(m.text) ? m.text.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [],
        name: col(m.name),
        balance: col(m.balance),
    };
    if (!Number.isInteger(mapping.date) || mapping.date < 0 || !Number.isInteger(mapping.credit) || mapping.credit < 0) {
        res.status(400).json({ error: '請指定「交易日期」與「存入金額」是哪一欄' });
        return;
    }
    const bank = ['FUBON', 'ESUN'].includes(String(req.body.bank)) ? String(req.body.bank) : 'OTHER';
    let rows;
    try {
        rows = (0, bankImportService_1.readSheet)(String(req.body.file ?? ''), String(req.body.filename ?? ''));
    }
    catch (e) {
        res.status(400).json({ error: `無法讀取檔案：${e?.message ?? ''}` });
        return;
    }
    const headerRow = Math.max(0, Math.min(Number(req.body.headerRow) || 0, rows.length - 1));
    res.json(await (0, bankImportService_1.importStatement)(req.userId, rows, headerRow, mapping, bank));
}
