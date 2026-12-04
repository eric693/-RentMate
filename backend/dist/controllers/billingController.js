"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBankAccount = getBankAccount;
exports.setBankAccount = setBankAccount;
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
async function ownContract(id, userId) {
    return app_1.prisma.contract.findFirst({ where: { id, unit: { property: { userId } } } });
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
    const taken = await app_1.prisma.virtualAccount.findUnique({ where: { accountNumber } });
    if (taken && taken.contractId !== req.params.id) {
        res.status(409).json({ error: '這個虛擬帳號已經設定在另一份合約上' });
        return;
    }
    const data = { provider: statementService_1.BANKS[bank] ? bank : 'OTHER', bankName, bankCode, accountNumber };
    const va = await app_1.prisma.virtualAccount.upsert({
        where: { contractId: req.params.id },
        create: { contractId: req.params.id, ...data },
        update: data,
    });
    res.json(va);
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
    const lineSent = st.lineBound ? await (0, lineService_1.sendTenantMessage)(st.tenantId, st.text) : false;
    res.json({ ...st, lineSent });
}
/** 一次寄出所有有未繳款項的帳單；沒綁 LINE 的回傳文字讓管理員自己轉傳 */
async function sendAllStatements(req, res) {
    const contracts = await app_1.prisma.contract.findMany({
        where: {
            status: 'ACTIVE',
            unit: { property: { userId: req.userId } },
            rentRecords: { some: { status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } } },
        },
        select: { id: true },
    });
    let sent = 0;
    const notSent = [];
    for (const c of contracts) {
        const st = await (0, statementService_1.buildStatement)(c.id);
        const ok = st.lineBound ? await (0, lineService_1.sendTenantMessage)(st.tenantId, st.text) : false;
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
