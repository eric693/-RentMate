"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.receiptNo = exports.receiptUrl = void 0;
exports.sendRentReceipt = sendRentReceipt;
exports.getReceipt = getReceipt;
const crypto_1 = __importDefault(require("crypto"));
const app_1 = require("../app");
const lineService_1 = require("./lineService");
const lineFlex_1 = require("./lineFlex");
const automation_1 = require("./automation");
// 繳費收據：每張租金單一張收據（含歷次入帳），連結 /receipt/:id?t=<簽章> 免登入可開、可列印成 PDF
const sign = (id) => crypto_1.default.createHmac('sha256', process.env.JWT_SECRET ?? 'rentmate').update(`receipt:${id}`).digest('hex').slice(0, 24);
const receiptUrl = (rentRecordId) => `${process.env.APP_URL ?? ''}/receipt/${rentRecordId}?t=${sign(rentRecordId)}`;
exports.receiptUrl = receiptUrl;
const fmt = (n) => `NT$${Math.round(n).toLocaleString()}`;
/** 入帳後傳收據卡片給租客（房東關掉「繳費收據」就不傳）。回傳是否送達 */
async function sendRentReceipt(rentRecordId, amount, paidAt) {
    const r = await app_1.prisma.rentRecord.findUnique({ where: { id: rentRecordId }, include: { contract: { include: { tenant: true, unit: { include: { property: true } } } } } });
    if (!r)
        return false;
    const c = r.contract;
    if (!c.tenant.lineUserId)
        return false;
    if (!(await (0, automation_1.isOn)(c.unit.property.userId, 'receipt')))
        return false;
    const period = `${r.year}/${String(r.month).padStart(2, '0')}`;
    const paid = Number(r.paidAmount ?? 0);
    const remaining = Math.max(0, Number(r.amount) - paid);
    const fullyPaid = remaining <= 0;
    const text = `✅ 已收到款項\n\n${c.tenant.name} 您好，您的 ${fmt(amount)} 已確認入帳（${period} 租金）。${fullyPaid ? '\n本期已繳清，謝謝！' : `\n本期尚餘 ${fmt(remaining)} 未繳。`}\n\n收據：${(0, exports.receiptUrl)(r.id)}`;
    return (0, lineService_1.sendTenantMessages)(c.tenantId, [(0, lineFlex_1.receiptFlex)({
            tenantName: c.tenant.name,
            room: `${c.unit.property.name} ${c.unit.unitNumber}`,
            period, amount, transferDate: paidAt, fullyPaid, remaining,
            no: (0, exports.receiptNo)(r.id),
            url: (0, exports.receiptUrl)(r.id),
        })], text);
}
const receiptNo = (id) => `R${id.slice(-8).toUpperCase()}`;
exports.receiptNo = receiptNo;
/** 公開：收據內容（憑簽章） */
async function getReceipt(req, res) {
    const id = req.params.id;
    const t = String(req.query.t ?? '');
    const expected = sign(id);
    if (t.length !== expected.length || !crypto_1.default.timingSafeEqual(Buffer.from(t), Buffer.from(expected))) {
        res.status(404).json({ error: '收據連結無效' });
        return;
    }
    const r = await app_1.prisma.rentRecord.findUnique({
        where: { id },
        include: {
            contract: { include: { tenant: true, unit: { include: { property: { include: { user: { select: { name: true } } } } } } } },
            payments: { where: { status: { in: ['MATCHED', 'MANUAL'] } }, orderBy: { paidAt: 'asc' } },
            transferReports: { where: { status: 'CONFIRMED' }, orderBy: { transferDate: 'asc' } },
        },
    });
    if (!r || !r.paidAmount || Number(r.paidAmount) <= 0) {
        res.status(404).json({ error: '這期還沒有入帳紀錄' });
        return;
    }
    const c = r.contract;
    // 歷次入帳：銀行入帳＋確認的轉帳回報（同一筆款項兩邊都有時以銀行入帳為準）
    const lines = [
        ...r.payments.map((p) => ({ date: p.paidAt, amount: Number(p.amount), method: p.provider.startsWith('IMPORT_') ? '銀行轉帳' : '虛擬帳號' })),
        ...r.transferReports.filter((tr) => !r.payments.some((p) => Number(p.amount) === Number(tr.amount) && Math.abs(p.paidAt.getTime() - tr.transferDate.getTime()) < 3 * 864e5))
            .map((tr) => ({ date: tr.transferDate, amount: Number(tr.amount), method: `轉帳${tr.last5 ? `（末五碼 ${tr.last5}）` : ''}` })),
    ];
    if (!lines.length)
        lines.push({ date: r.paidDate ?? r.createdAt, amount: Number(r.paidAmount), method: methodLabel(r.paymentMethod) });
    res.json({
        no: (0, exports.receiptNo)(r.id),
        landlord: c.unit.property.user.name,
        property: c.unit.property.name,
        address: c.unit.property.address,
        unit: c.unit.unitNumber,
        tenant: c.tenant.name,
        period: `${r.year} 年 ${r.month} 月`,
        item: r.notes?.includes('電費') ? '租金（含電費）' : '租金',
        amountDue: Number(r.amount),
        paid: Number(r.paidAmount),
        remaining: Math.max(0, Number(r.amount) - Number(r.paidAmount)),
        paidDate: r.paidDate,
        status: r.status,
        lines,
        notes: r.notes,
        issuedAt: new Date(),
    });
}
function methodLabel(m) {
    return { TRANSFER: '轉帳', CASH: '現金', VIRTUAL_ACCOUNT: '虛擬帳號', LINE_PAY: 'LINE Pay', CREDIT_CARD: '信用卡' }[m ?? ''] ?? (m || '—');
}
