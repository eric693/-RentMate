"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.serialDigits = exports.CHECK_METHODS = exports.VA_BANKS = void 0;
exports.parseWeights = parseWeights;
exports.checkDigit = checkDigit;
exports.buildAccount = buildAccount;
exports.validateAccount = validateAccount;
exports.normalizeRule = normalizeRule;
exports.toRule = toRule;
exports.getRule = getRule;
exports.allocateAccount = allocateAccount;
const app_1 = require("../app");
const statementService_1 = require("./statementService");
// 銀行虛擬帳號規則（目前用於台北富邦）：
//   帳號 = 企業代號(prefix) + 流水號(補零) + 檢查碼(0 或 1 碼)，總長 = length
// 企業代號、長度、檢查碼算法都以銀行簽約後給的規格為準，房東在設定頁填入。
// 系統依規則自動配發合約虛擬帳號，手動填入的帳號也會用同一套規則檢查，避免填錯導致退匯。
exports.VA_BANKS = ['FUBON'];
exports.CHECK_METHODS = ['NONE', 'MOD10', 'MOD10C'];
function parseWeights(s) {
    return String(s ?? '')
        .split(/[\s,，、]+/)
        .filter(Boolean)
        .map(Number);
}
/** 檢查碼：本體每一位由左至右乘上權數（權數不足就循環）後加總
 *  MOD10  = 加總 % 10
 *  MOD10C = (10 - 加總 % 10) % 10（補數） */
function checkDigit(body, rule) {
    if (rule.checkMethod === 'NONE')
        return '';
    const w = rule.weights;
    let sum = 0;
    for (let i = 0; i < body.length; i++)
        sum += Number(body[i]) * w[i % w.length];
    const r = sum % 10;
    return String(rule.checkMethod === 'MOD10' ? r : (10 - r) % 10);
}
const checkLen = (rule) => (rule.checkMethod === 'NONE' ? 0 : 1);
const serialDigits = (rule) => rule.length - rule.prefix.length - checkLen(rule);
exports.serialDigits = serialDigits;
function buildAccount(rule, serial) {
    const digits = (0, exports.serialDigits)(rule);
    const s = String(serial);
    if (s.length > digits)
        throw new Error(`流水號已用完（只有 ${digits} 碼），請向銀行申請新的企業代號`);
    const body = rule.prefix + s.padStart(digits, '0');
    return body + checkDigit(body, rule);
}
/** 檢查帳號是否符合規則；符合回傳 null，否則回傳原因 */
function validateAccount(rule, acct) {
    if (!acct.startsWith(rule.prefix))
        return `富邦虛擬帳號應以企業代號 ${rule.prefix} 開頭`;
    if (acct.length !== rule.length)
        return `富邦虛擬帳號應為 ${rule.length} 碼（目前 ${acct.length} 碼）`;
    const n = checkLen(rule);
    if (n && checkDigit(acct.slice(0, -n), rule) !== acct.slice(-n))
        return '檢查碼不符，請確認帳號是否抄錯';
    return null;
}
/** 驗證房東送來的規則；有錯丟出中文訊息 */
function normalizeRule(input) {
    const prefix = String(input?.prefix ?? '').replace(/\D/g, '');
    const length = Number(input?.length);
    const checkMethod = String(input?.checkMethod ?? 'NONE').toUpperCase();
    const weights = parseWeights(input?.weights ?? '');
    if (!/^\d{2,10}$/.test(prefix))
        throw new Error('企業代號請填 2～10 位數字');
    if (!Number.isInteger(length) || length < 10 || length > 16)
        throw new Error('帳號長度請填 10～16');
    if (!exports.CHECK_METHODS.includes(checkMethod))
        throw new Error('請選擇檢查碼算法');
    if (checkMethod !== 'NONE') {
        if (weights.length === 0 || weights.some((w) => !Number.isInteger(w) || w < 0 || w > 99)) {
            throw new Error('請填檢查碼權數（0～99 的整數，以逗號分隔），依銀行規格文件');
        }
    }
    const rule = { prefix, length, checkMethod, weights: checkMethod === 'NONE' ? [] : weights };
    if ((0, exports.serialDigits)(rule) < 3)
        throw new Error('長度扣掉企業代號與檢查碼後，流水號至少要 3 碼');
    return rule;
}
function toRule(c) {
    return { prefix: c.prefix, length: c.length, checkMethod: c.checkMethod, weights: parseWeights(c.weights) };
}
async function getRule(userId, bank) {
    const c = await app_1.prisma.bankVaConfig.findUnique({ where: { userId_bank: { userId, bank } } });
    return c ? toRule(c) : null;
}
/** 依房東規則替合約配發下一組虛擬帳號（流水號遞增，跳過已被手動佔用的號碼） */
async function allocateAccount(userId, bank, contractId) {
    const info = statementService_1.BANKS[bank];
    for (let attempt = 0; attempt < 50; attempt++) {
        const cfg = await app_1.prisma.bankVaConfig.update({
            where: { userId_bank: { userId, bank } },
            data: { nextSerial: { increment: 1 } },
        });
        const accountNumber = buildAccount(toRule(cfg), cfg.nextSerial - 1);
        if (await app_1.prisma.virtualAccount.findUnique({ where: { accountNumber } }))
            continue;
        try {
            return await app_1.prisma.virtualAccount.upsert({
                where: { contractId },
                create: { contractId, provider: bank, bankName: info.name, bankCode: info.code, accountNumber },
                update: { provider: bank, bankName: info.name, bankCode: info.code, accountNumber },
            });
        }
        catch (e) {
            if (e?.code === 'P2002')
                continue; // 同時配發撞號，換下一號
            throw e;
        }
    }
    throw new Error('配發失敗，請稍後再試');
}
