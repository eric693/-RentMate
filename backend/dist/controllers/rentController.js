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
exports.getRentRecords = getRentRecords;
exports.confirmPayment = confirmPayment;
exports.markOverdue = markOverdue;
exports.sendReminder = sendReminder;
const app_1 = require("../app");
const lineService_1 = require("../services/lineService");
const dates_1 = require("../utils/dates");
async function getUserUnitIds(userId) {
    const properties = await app_1.prisma.property.findMany({ where: { userId } });
    const propertyIds = properties.map((p) => p.id);
    const units = await app_1.prisma.unit.findMany({ where: { propertyId: { in: propertyIds } } });
    return units.map((u) => u.id);
}
async function getRentRecords(req, res) {
    const { year, month } = req.query;
    const unitIds = await getUserUnitIds(req.userId);
    const contracts = await app_1.prisma.contract.findMany({ where: { unitId: { in: unitIds } } });
    const contractIds = contracts.map((c) => c.id);
    const records = await app_1.prisma.rentRecord.findMany({
        where: {
            contractId: { in: contractIds },
            ...(year ? { year: Number(year) } : {}),
            ...(month ? { month: Number(month) } : {}),
        },
        include: {
            contract: {
                include: {
                    tenant: true,
                    unit: { include: { property: true } },
                },
            },
        },
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });
    res.json(records);
}
async function confirmPayment(req, res) {
    const { id } = req.params;
    const { paidDate, paidAmount, paymentMethod, notes } = req.body;
    const record = await app_1.prisma.rentRecord.findUnique({
        where: { id },
        include: { contract: { include: { unit: { include: { property: true } } } } },
    });
    if (!record || record.contract.unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到繳租紀錄' });
        return;
    }
    const paid = Number(paidAmount ?? record.amount);
    const expected = Number(record.amount);
    const status = paid >= expected ? 'PAID' : 'PARTIAL';
    const updated = await app_1.prisma.rentRecord.update({
        where: { id },
        data: {
            paidDate: paidDate ? new Date(paidDate) : new Date(),
            paidAmount: paid,
            status,
            paymentMethod,
            notes,
        },
    });
    // 手動入帳也傳收據（只在這次有新增入帳金額時）
    if (paid > Number(record.paidAmount ?? 0)) {
        const { sendRentReceipt } = await Promise.resolve().then(() => __importStar(require('../services/receiptService')));
        await sendRentReceipt(id, paid - Number(record.paidAmount ?? 0), updated.paidDate ?? new Date()).catch(() => false);
    }
    // 收超過應收：多的轉預繳餘額（toCredit=false 時照舊記在這張帳單上）
    let credited = 0;
    if (req.body.toCredit !== false) {
        const { settleOverpayment } = await Promise.resolve().then(() => __importStar(require('../services/rentService')));
        credited = await settleOverpayment(id);
    }
    res.json({ ...updated, credited });
}
async function markOverdue(req, res) {
    const now = new Date();
    const unitIds = await getUserUnitIds(req.userId);
    const contracts = await app_1.prisma.contract.findMany({ where: { unitId: { in: unitIds }, status: 'ACTIVE' } });
    const contractIds = contracts.map((c) => c.id);
    const updated = await app_1.prisma.rentRecord.updateMany({
        where: {
            contractId: { in: contractIds },
            status: 'PENDING',
            dueDate: { lt: (0, dates_1.startOfTodayTaipei)(now) },
        },
        data: { status: 'OVERDUE' },
    });
    res.json({ updated: updated.count });
}
async function sendReminder(req, res) {
    const { id } = req.params;
    const record = await app_1.prisma.rentRecord.findUnique({
        where: { id },
        include: {
            contract: {
                include: {
                    tenant: true,
                    unit: { include: { property: true } },
                },
            },
        },
    });
    if (!record || record.contract.unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到繳租紀錄' });
        return;
    }
    const { tenant, unit } = record.contract;
    const text = `📢 繳租提醒\n您好 ${tenant.name}，${record.year} 年 ${record.month} 月房間 ${unit.unitNumber} 租金 NT$${Number(record.amount).toLocaleString()} ${record.status === 'OVERDUE' ? '已逾期，' : '即將到期，'}請盡快繳納。`;
    const sent = await (0, lineService_1.sendTenantMessage)(tenant.id, text);
    res.json({ sent, message: sent ? '提醒已發送' : '租客未綁定 LINE，提醒未送出' });
}
