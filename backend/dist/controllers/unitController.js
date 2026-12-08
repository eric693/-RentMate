"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getUnits = getUnits;
exports.createUnit = createUnit;
exports.updateUnit = updateUnit;
exports.deleteUnit = deleteUnit;
const app_1 = require("../app");
const deletionService_1 = require("../services/deletionService");
async function getUnits(req, res) {
    const { propertyId } = req.params;
    const property = await app_1.prisma.property.findFirst({ where: { id: propertyId, userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物業' });
        return;
    }
    const units = await app_1.prisma.unit.findMany({
        where: { propertyId },
        include: {
            contracts: {
                where: { status: 'ACTIVE' },
                include: { tenant: true },
                take: 1,
            },
            maintenanceRequests: {
                where: { status: { in: ['PENDING', 'IN_PROGRESS'] } },
                take: 3,
            },
        },
        orderBy: [{ floor: 'asc' }, { unitNumber: 'asc' }],
    });
    res.json(units);
}
/** 月租、樓層格式檢查：回傳錯誤訊息，沒問題回 null */
function badUnitInput(b) {
    if (b.monthlyRent !== undefined && b.monthlyRent !== null && b.monthlyRent !== '' && !(Number(b.monthlyRent) >= 0))
        return '月租金請填數字';
    if (b.floor !== undefined && b.floor !== null && b.floor !== '' && !Number.isInteger(Number(b.floor)))
        return '樓層請填整數';
    if (b.status !== undefined && !['VACANT', 'OCCUPIED'].includes(String(b.status)))
        return '房間狀態不正確';
    return null;
}
async function createUnit(req, res) {
    const { propertyId } = req.params;
    const property = await app_1.prisma.property.findFirst({ where: { id: propertyId, userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物業' });
        return;
    }
    const { unitNumber, floor, type, monthlyRent, description } = req.body;
    if (!unitNumber || !monthlyRent) {
        res.status(400).json({ error: '請填寫房號與月租金' });
        return;
    }
    const bad = badUnitInput({ monthlyRent, floor });
    if (bad) {
        res.status(400).json({ error: bad });
        return;
    }
    const unit = await app_1.prisma.unit.create({
        data: { propertyId, unitNumber, floor: floor ? Number(floor) : null, type, monthlyRent, description },
    });
    res.status(201).json(unit);
}
async function updateUnit(req, res) {
    const { id } = req.params;
    const unit = await app_1.prisma.unit.findFirst({
        where: { id },
        include: { property: true },
    });
    if (!unit || unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const { unitNumber, floor, type, monthlyRent, status, description } = req.body;
    const bad = badUnitInput({ monthlyRent, floor, status });
    if (bad) {
        res.status(400).json({ error: bad });
        return;
    }
    const updated = await app_1.prisma.unit.update({
        where: { id },
        data: { unitNumber, floor: floor ? Number(floor) : undefined, type, monthlyRent, status, description },
    });
    res.json(updated);
}
async function deleteUnit(req, res) {
    const { id } = req.params;
    const unit = await app_1.prisma.unit.findFirst({ where: { id }, include: { property: true } });
    if (!unit || unit.property.userId !== req.userId) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    await (0, deletionService_1.removeUnit)(id); // 連同合約、租金單、報修、支出、水電分攤、預付電表紀錄
    res.json({ success: true });
}
