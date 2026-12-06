"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BANKS = void 0;
exports.realVirtualAccount = realVirtualAccount;
exports.payAccountText = payAccountText;
exports.payAccountInline = payAccountInline;
exports.ensurePayLink = ensurePayLink;
exports.buildStatement = buildStatement;
const contractChain_1 = require("./contractChain");
const crypto_1 = __importDefault(require("crypto"));
const app_1 = require("../app");
const config_1 = require("../config");
// 收款帳戶與每月帳單：
//   - 合約可設定銀行配發的虛擬帳號（富邦／玉山／其他），租客每月匯同一個帳號
//   - 沒設虛擬帳號的合約，退回顯示房東在設定頁填的收款帳戶
//   - 帳單 = 該合約所有未結清租金單 + 匯款帳號 + 付款連結，LINE 發給租客
exports.BANKS = {
    FUBON: { name: '台北富邦銀行', code: '012' },
    ESUN: { name: '玉山銀行', code: '808' },
};
const fmt = (n) => `NT$${n.toLocaleString()}`;
const ymdTW = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(d);
/** 合約的真實虛擬帳號（系統沙盒產生的模擬帳號不算，不能給租客匯款） */
async function realVirtualAccount(contractId) {
    const va = await app_1.prisma.virtualAccount.findUnique({ where: { contractId } });
    if (!va || va.provider === 'SANDBOX')
        return null;
    return va;
}
/** 給租客看的匯款帳號文字；都沒設定時回傳 null */
async function payAccountText(contractId, landlordId) {
    const va = await realVirtualAccount(contractId);
    if (va)
        return `${va.bankName ?? ''}（${va.bankCode}）\n虛擬帳號：${va.accountNumber}`.trim();
    const user = await app_1.prisma.user.findUnique({ where: { id: landlordId }, select: { bankInfo: true } });
    return user?.bankInfo?.trim() || null;
}
/** 單行版本（放進合約書） */
async function payAccountInline(contractId, landlordId) {
    const text = await payAccountText(contractId, landlordId);
    return text ? text.replace(/\n+/g, '　') : '甲方另行指定之帳戶';
}
/** 取得（必要時產生）租客專屬付款連結 */
async function ensurePayLink(tenantId) {
    const t = await app_1.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { payToken: true } });
    let token = t.payToken;
    if (!token) {
        token = crypto_1.default.randomBytes(18).toString('base64url');
        await app_1.prisma.tenant.update({ where: { id: tenantId }, data: { payToken: token } });
    }
    return `${config_1.config.appUrl}/pay/${token}`;
}
/**
 * 組出合約目前的帳單。
 * headline 可覆寫開頭（例：到期前提醒、今日到期、逾期催繳）。
 */
async function buildStatement(fromContractId, headline) {
    // 舊約的欠款 → 用目前生效的新約出帳單（帳號、房號以新約為準，內容含舊約未繳）
    const contractId = await (0, contractChain_1.latestContractId)(fromContractId);
    const c = await app_1.prisma.contract.findUniqueOrThrow({
        where: { id: contractId },
        include: { tenant: true, unit: { include: { property: true } } },
    });
    const records = await app_1.prisma.rentRecord.findMany({
        where: { contractId: { in: await (0, contractChain_1.contractChainIds)(contractId) }, status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } },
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
    const lines = [];
    lines.push(headline ?? `🧾 ${room} 租金帳單`);
    lines.push('', `${c.tenant.name} 您好，`);
    if (items.length === 0) {
        lines.push('目前沒有未繳的款項，謝謝您！');
    }
    else {
        for (const i of items) {
            lines.push(`${i.label}　${fmt(i.remaining)}${i.overdue ? '（已逾期）' : `（${ymdTW(i.dueDate)} 到期）`}`);
        }
        lines.push('──────────', `合計應繳　${fmt(total)}`);
        if (account)
            lines.push('', '💳 請匯入：', account);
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
