"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.importFields = importFields;
exports.parseImport = parseImport;
exports.previewImport = previewImport;
exports.runImport = runImport;
exports.importTemplate = importTemplate;
const importService_1 = require("../services/importService");
// 匯入會同時建立物件、房客、合約或帳單，員工要有對應的每個模組權限
const NEEDS = { lease: ['properties', 'tenants', 'contracts'], payment: ['finance'] };
const LABEL = { properties: '房務', tenants: '租客', contracts: '合約', finance: '帳務' };
function allowed(req, res, type) {
    if (type !== 'lease' && type !== 'payment') {
        res.status(400).json({ error: '匯入類型不正確' });
        return false;
    }
    if (req.role === 'STAFF' && type === 'lease' && req.propertyIds?.length) {
        res.status(403).json({ error: '限定物件的員工不能匯入租約名冊（會建立新物件），請由管理員匯入' });
        return false;
    }
    if (req.role === 'STAFF') {
        const lack = NEEDS[type].filter((m) => !(req.permissions ?? []).includes(m));
        if (lack.length) {
            res.status(403).json({ error: `匯入需要「${lack.map((m) => LABEL[m]).join('、')}」權限，請聯絡管理員` });
            return false;
        }
    }
    return true;
}
const handle = async (res, fn) => {
    try {
        res.json(await fn());
    }
    catch (e) {
        if (e instanceof importService_1.ImportError) {
            res.status(400).json({ error: e.message });
            return;
        }
        throw e;
    }
};
async function importFields(_req, res) {
    res.json(importService_1.FIELDS);
}
async function parseImport(req, res) {
    const type = req.body?.type;
    if (!allowed(req, res, type))
        return;
    await handle(res, () => {
        const out = (0, importService_1.parseFile)(String(req.body?.file ?? ''), String(req.body?.filename ?? ''));
        return { ...out, sheets: out.sheets.map((s) => ({ ...s, mapping: (0, importService_1.guessMapping)(type, s.headers) })) };
    });
}
async function previewImport(req, res) {
    if (!allowed(req, res, req.body?.type))
        return;
    await handle(res, () => (0, importService_1.processImport)(req.userId, req.body, false));
}
async function runImport(req, res) {
    if (!allowed(req, res, req.body?.type))
        return;
    await handle(res, () => (0, importService_1.processImport)(req.userId, req.body, true));
}
async function importTemplate(req, res) {
    const type = (req.query.type === 'payment' ? 'payment' : 'lease');
    const name = type === 'lease' ? '匯入範例_租約名冊.xlsx' : '匯入範例_收款紀錄.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send((0, importService_1.template)(type));
}
