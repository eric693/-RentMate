"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkCompliance = checkCompliance;
exports.getContracts = getContracts;
exports.createContract = createContract;
exports.updateContract = updateContract;
exports.generateSignInvite = generateSignInvite;
exports.getContractByToken = getContractByToken;
exports.signContractByToken = signContractByToken;
const app_1 = require("../app");
const rentService_1 = require("../services/rentService");
const lineService_1 = require("../services/lineService");
const aiService_1 = require("../services/aiService");
const crypto_1 = __importDefault(require("crypto"));
// 合約合規檢查：依內政部應記載/不得記載事項，產生報告並存入 complianceResult
async function checkCompliance(req, res) {
    const { id } = req.params;
    const contract = await app_1.prisma.contract.findFirst({
        where: { id, unit: { property: { userId: req.userId } } },
    });
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const result = await (0, aiService_1.checkContractCompliance)({
        monthlyRent: Number(contract.monthlyRent),
        depositAmount: Number(contract.depositAmount),
        startDate: contract.startDate,
        endDate: contract.endDate,
        rentDueDay: contract.rentDueDay,
        notes: contract.notes,
    });
    await app_1.prisma.contract.update({
        where: { id },
        data: { complianceResult: result, complianceCheckedAt: new Date() },
    });
    res.json(result);
}
async function getContracts(req, res) {
    const userId = req.userId;
    const { status } = req.query;
    const properties = await app_1.prisma.property.findMany({ where: { userId } });
    const propertyIds = properties.map((p) => p.id);
    const units = await app_1.prisma.unit.findMany({ where: { propertyId: { in: propertyIds } } });
    const unitIds = units.map((u) => u.id);
    const contracts = await app_1.prisma.contract.findMany({
        where: {
            unitId: { in: unitIds },
            ...(status ? { status: status } : {}),
        },
        include: {
            virtualAccount: true,
            unit: { include: { property: true } },
            tenant: true,
            rentRecords: { orderBy: { dueDate: 'desc' }, take: 1 },
            depositRefund: { include: { deductions: true } },
        },
        orderBy: { endDate: 'asc' },
    });
    res.json(contracts);
}
async function createContract(req, res) {
    const { unitId, tenantId, startDate, endDate, monthlyRent, depositAmount, depositPaid, rentDueDay, notes } = req.body;
    if (!unitId || !tenantId || !startDate || !endDate || !monthlyRent) {
        res.status(400).json({ error: '請填寫所有必填欄位' });
        return;
    }
    const unit = await app_1.prisma.unit.findFirst({ where: { id: unitId }, include: { property: true } });
    if (!unit || unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const tenant = await app_1.prisma.tenant.findFirst({ where: { id: tenantId, userId: req.userId } });
    if (!tenant) {
        res.status(404).json({ error: '找不到租客' });
        return;
    }
    // 表單送來的數字是字串，空字串代表沒填
    const rent = Number(monthlyRent);
    const deposit = depositAmount === undefined || depositAmount === '' ? rent * 2 : Number(depositAmount);
    const dueDay = rentDueDay === undefined || rentDueDay === '' ? 5 : Number(rentDueDay);
    if (!(rent > 0) || !(deposit >= 0)) {
        res.status(400).json({ error: '租金或押金金額不正確' });
        return;
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
        res.status(400).json({ error: '每月繳租日需為 1～31' });
        return;
    }
    if (new Date(endDate) <= new Date(startDate)) {
        res.status(400).json({ error: '結束日期需晚於開始日期' });
        return;
    }
    const contract = await app_1.prisma.contract.create({
        data: {
            unitId,
            tenantId,
            startDate: new Date(startDate),
            endDate: new Date(endDate),
            monthlyRent: rent,
            depositAmount: deposit,
            depositPaid: depositPaid ?? false,
            rentDueDay: dueDay,
            notes: notes || null,
        },
    });
    await app_1.prisma.unit.update({ where: { id: unitId }, data: { status: 'OCCUPIED' } });
    await (0, rentService_1.generateMonthlyRentRecords)(contract.id);
    res.status(201).json(contract);
}
async function updateContract(req, res) {
    const { id } = req.params;
    const contract = await app_1.prisma.contract.findFirst({
        where: { id },
        include: { unit: { include: { property: true } } },
    });
    if (!contract || contract.unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const { startDate, endDate, status, notes, depositPaid, monthlyRent, depositAmount, rentDueDay } = req.body;
    const dueDay = rentDueDay !== undefined && rentDueDay !== '' ? Number(rentDueDay) : undefined;
    if (dueDay !== undefined && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) {
        res.status(400).json({ error: '每月繳租日需為 1～31' });
        return;
    }
    const updated = await app_1.prisma.contract.update({
        where: { id },
        data: {
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
            status, notes, depositPaid,
            monthlyRent: monthlyRent !== undefined && monthlyRent !== '' ? Number(monthlyRent) : undefined,
            depositAmount: depositAmount !== undefined && depositAmount !== '' ? Number(depositAmount) : undefined,
            rentDueDay: dueDay,
        },
    });
    if (status === 'TERMINATED' || status === 'EXPIRED') {
        await app_1.prisma.unit.update({ where: { id: contract.unitId }, data: { status: 'VACANT' } });
    }
    res.json(updated);
}
async function generateSignInvite(req, res) {
    const { id } = req.params;
    const contract = await app_1.prisma.contract.findFirst({
        where: { id },
        include: {
            unit: { include: { property: true } },
            tenant: true,
        },
    });
    if (!contract || contract.unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    if (contract.signedAt) {
        res.status(400).json({ error: '合約已完成簽署' });
        return;
    }
    const token = crypto_1.default.randomBytes(24).toString('hex');
    await app_1.prisma.contract.update({ where: { id }, data: { signToken: token } });
    const baseUrl = process.env.APP_URL ?? 'http://localhost:6000';
    const signUrl = `${baseUrl}/sign/${token}`;
    const tenant = contract.tenant;
    const unitNum = contract.unit.unitNumber;
    const propName = contract.unit.property.name;
    let sent = false;
    if (tenant.lineUserId) {
        const text = `📄 合約簽署邀請\n\n您好 ${tenant.name}，\n房東邀請您簽署 ${propName} ${unitNum} 的租賃合約。\n\n📋 合約期間：${new Date(contract.startDate).toLocaleDateString('zh-TW')} ～ ${new Date(contract.endDate).toLocaleDateString('zh-TW')}\n💰 月租金：NT$${Number(contract.monthlyRent).toLocaleString()}\n\n請點擊以下連結完成電子簽署：\n${signUrl}\n\n⚠️ 連結僅供本次簽署使用，請勿轉發。`;
        sent = await (0, lineService_1.sendTenantMessage)(tenant.id, text);
    }
    res.json({ token, signUrl, sent });
}
async function getContractByToken(req, res) {
    const { token } = req.params;
    const contract = await app_1.prisma.contract.findUnique({
        where: { signToken: token },
        include: {
            unit: { include: { property: true } },
            tenant: true,
        },
    });
    if (!contract) {
        res.status(404).json({ error: '連結無效或已過期' });
        return;
    }
    res.json({
        id: contract.id,
        signedAt: contract.signedAt,
        signerName: contract.signerName,
        startDate: contract.startDate,
        endDate: contract.endDate,
        monthlyRent: contract.monthlyRent,
        depositAmount: contract.depositAmount,
        rentDueDay: contract.rentDueDay,
        notes: contract.notes,
        unit: { unitNumber: contract.unit.unitNumber },
        property: { name: contract.unit.property.name, address: contract.unit.property.address },
        tenant: { name: contract.tenant.name },
    });
}
async function signContractByToken(req, res) {
    const { token } = req.params;
    const { signerName, agreed } = req.body;
    if (!agreed || !signerName) {
        res.status(400).json({ error: '請填寫姓名並確認同意' });
        return;
    }
    const contract = await app_1.prisma.contract.findUnique({ where: { signToken: token } });
    if (!contract) {
        res.status(404).json({ error: '連結無效' });
        return;
    }
    if (contract.signedAt) {
        res.status(400).json({ error: '合約已完成簽署' });
        return;
    }
    const updated = await app_1.prisma.contract.update({
        where: { id: contract.id },
        data: { signedAt: new Date(), signerName },
    });
    res.json({ signedAt: updated.signedAt, message: '簽署完成，感謝您！' });
}
