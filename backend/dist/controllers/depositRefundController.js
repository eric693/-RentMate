"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDepositRefund = getDepositRefund;
exports.upsertDepositRefund = upsertDepositRefund;
exports.confirmRefund = confirmRefund;
exports.notifyTenantRefund = notifyTenantRefund;
const app_1 = require("../app");
const lineService_1 = require("../services/lineService");
const lineFlex_1 = require("../services/lineFlex");
async function verifyContractOwner(contractId, userId) {
    return app_1.prisma.contract.findFirst({
        where: { id: contractId, unit: { property: { userId } } },
        include: {
            unit: { include: { property: true } },
            tenant: true,
        },
    });
}
async function getDepositRefund(req, res) {
    const { contractId } = req.params;
    const contract = await verifyContractOwner(contractId, req.userId);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const refund = await app_1.prisma.depositRefund.findUnique({
        where: { contractId },
        include: { deductions: { orderBy: { id: 'asc' } } },
    });
    res.json(refund ?? null);
}
async function upsertDepositRefund(req, res) {
    const { contractId } = req.params;
    const contract = await verifyContractOwner(contractId, req.userId);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const { deductions = [], notes, status } = req.body;
    const totalDeductions = deductions.reduce((s, d) => s + Number(d.amount), 0);
    const depositAmount = Number(contract.depositAmount);
    const refundAmount = Math.max(0, depositAmount - totalDeductions);
    const existing = await app_1.prisma.depositRefund.findUnique({ where: { contractId } });
    let refund;
    if (existing) {
        // Replace deductions
        await app_1.prisma.depositDeduction.deleteMany({ where: { depositRefundId: existing.id } });
        refund = await app_1.prisma.depositRefund.update({
            where: { contractId },
            data: {
                totalDeductions,
                refundAmount,
                notes: notes ?? existing.notes,
                status: status ?? existing.status,
                deductions: {
                    create: deductions.map((d) => ({
                        description: d.description,
                        amount: d.amount,
                        category: d.category ?? 'OTHER',
                    })),
                },
            },
            include: { deductions: true },
        });
    }
    else {
        refund = await app_1.prisma.depositRefund.create({
            data: {
                contractId,
                depositAmount,
                totalDeductions,
                refundAmount,
                notes,
                status: status ?? 'PENDING',
                deductions: {
                    create: deductions.map((d) => ({
                        description: d.description,
                        amount: d.amount,
                        category: d.category ?? 'OTHER',
                    })),
                },
            },
            include: { deductions: true },
        });
    }
    res.json(refund);
}
async function confirmRefund(req, res) {
    const { contractId } = req.params;
    const contract = await verifyContractOwner(contractId, req.userId);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const refund = await app_1.prisma.depositRefund.findUnique({ where: { contractId } });
    if (!refund) {
        res.status(404).json({ error: '尚未建立退押紀錄' });
        return;
    }
    const updated = await app_1.prisma.depositRefund.update({
        where: { contractId },
        data: { status: 'COMPLETED', refundDate: new Date() },
        include: { deductions: true },
    });
    // 退款完成 → 自動 LINE 通知租客明細（設定可關閉）
    let lineSent = false;
    if (refund.status !== 'COMPLETED') {
        const { isOn } = await Promise.resolve().then(() => __importStar(require('../services/automation')));
        if (await isOn(req.userId, 'depositNotice')) {
            lineSent = await sendDepositNotice(contract, updated);
            if (lineSent)
                await app_1.prisma.depositRefund.update({ where: { contractId }, data: { notifiedAt: new Date() } });
        }
    }
    res.json({ ...updated, lineSent });
}
async function notifyTenantRefund(req, res) {
    const { contractId } = req.params;
    const contract = await verifyContractOwner(contractId, req.userId);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const refund = await app_1.prisma.depositRefund.findUnique({
        where: { contractId },
        include: { deductions: { orderBy: { id: 'asc' } } },
    });
    if (!refund) {
        res.status(404).json({ error: '尚未建立退押紀錄' });
        return;
    }
    const tenant = contract.tenant;
    const unitNum = contract.unit.unitNumber;
    const propName = contract.unit.property.name;
    const deductionLines = refund.deductions.length > 0
        ? refund.deductions.map((d) => `  • ${d.description}：-NT$${Number(d.amount).toLocaleString()}`).join('\n')
        : '  （無扣款項目）';
    const text = [
        `📋 押金退還明細`,
        ``,
        `您好 ${tenant.name}，`,
        `${propName} ${unitNum} 押金結算如下：`,
        ``,
        `💰 原始押金：NT$${Number(refund.depositAmount).toLocaleString()}`,
        ``,
        `📝 扣款明細：`,
        deductionLines,
        ``,
        `━━━━━━━━━━━━━━`,
        `🔴 扣款合計：NT$${Number(refund.totalDeductions).toLocaleString()}`,
        `🟢 應退金額：NT$${Number(refund.refundAmount).toLocaleString()}`,
        refund.status === 'COMPLETED' ? `\n✅ 已於 ${new Date(refund.refundDate).toLocaleDateString('zh-TW')} 完成退款` : `\n⏳ 退款處理中，請稍候`,
        refund.notes ? `\n備註：${refund.notes}` : '',
    ].filter((l) => l !== undefined).join('\n');
    const sent = await (0, lineService_1.sendTenantMessage)(tenant.id, text);
    await app_1.prisma.depositRefund.update({
        where: { contractId },
        data: { notifiedAt: new Date() },
    });
    res.json({ sent, message: sent ? '已透過 LINE 發送明細給租客' : '租客尚未綁定 LINE，請手動告知' });
}
async function sendDepositNotice(contract, r) {
    const NT = (n) => `NT$${Math.round(Number(n)).toLocaleString()}`;
    const room = `${contract.unit.property.name} ${contract.unit.unitNumber}`;
    const d = r.refundDate ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(r.refundDate) : '';
    const text = `✅ 押金已退還\n\n${contract.tenant.name} 您好，${room} 押金已於 ${d} 退還。\n原始押金：${NT(r.depositAmount)}\n扣款合計：${NT(r.totalDeductions)}\n退還金額：${NT(r.refundAmount)}${r.notes ? `\n備註：${r.notes}` : ''}`;
    return (0, lineService_1.sendTenantMessages)(contract.tenant.id, [(0, lineFlex_1.flex)(`✅ 押金已退還 ${NT(r.refundAmount)}`, (0, lineFlex_1.card)({
            title: '✅ 押金已退還',
            subtitle: room,
            tone: 'success',
            body: [
                (0, lineFlex_1.row)('原始押金', NT(r.depositAmount)),
                ...r.deductions.slice(0, 8).map((x) => (0, lineFlex_1.row)(`－${x.description}`.slice(0, 16), `-${NT(x.amount)}`, { color: '#B91C1C' })),
                (0, lineFlex_1.sep)(),
                (0, lineFlex_1.row)('退還金額', NT(r.refundAmount), { bold: true, big: true, color: '#15803D' }),
                (0, lineFlex_1.row)('退款日期', d),
                ...(r.notes ? [(0, lineFlex_1.txt)(r.notes, { size: 'xs', color: '#6B7280', margin: 'md' })] : []),
                (0, lineFlex_1.txt)('謝謝您的承租，祝一切順利！', { size: 'xs', color: '#6B7280', margin: 'md' }),
            ],
        }))], text);
}
