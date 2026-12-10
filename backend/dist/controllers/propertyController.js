"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getProperties = getProperties;
exports.createProperty = createProperty;
exports.updateProperty = updateProperty;
exports.deleteProperty = deleteProperty;
const leaseFields_1 = require("../services/leaseFields");
const app_1 = require("../app");
const deletionService_1 = require("../services/deletionService");
async function getProperties(req, res) {
    const properties = await app_1.prisma.property.findMany({
        where: { userId: req.userId },
        include: {
            units: {
                include: {
                    contracts: {
                        where: { status: 'ACTIVE' },
                        include: { tenant: true },
                        take: 1,
                    },
                },
                orderBy: [{ floor: 'asc' }, { unitNumber: 'asc' }],
            },
            owner: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'asc' },
    });
    res.json(properties);
}
async function createProperty(req, res) {
    const { name, address, description, purchasePrice } = req.body;
    if (!name || !address) {
        res.status(400).json({ error: '請填寫名稱與地址' });
        return;
    }
    const extras = propertyExtras(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const property = await app_1.prisma.property.create({
        data: {
            ...extras,
            userId: req.userId,
            name,
            address,
            description,
            purchasePrice: purchasePrice ? Number(purchasePrice) : null,
        },
    });
    // 限定物件的員工新增的物件，自動加入他可管理的範圍（不然建完自己看不到）
    if (req.role === 'STAFF' && req.propertyIds?.length) {
        await app_1.prisma.user.update({ where: { id: req.authUserId }, data: { propertyIds: { push: property.id } } });
    }
    res.status(201).json(property);
}
/** 電價（每度 0～50 元）與費用負擔設定 */
function propertyExtras(body) {
    const out = {};
    for (const k of ['elecRate', 'elecSummerRate']) {
        if (body[k] === undefined)
            continue;
        if (body[k] === null || body[k] === '') {
            out[k] = null;
            continue;
        }
        const n = Number(body[k]);
        if (!(n > 0 && n <= 50))
            return '每度電價請填 0～50 的數字';
        out[k] = n;
    }
    if (body.feeSettings !== undefined) {
        const f = (0, leaseFields_1.cleanFeeSettings)(body.feeSettings);
        if (typeof f === 'string')
            return f;
        out.feeSettings = f;
    }
    return out;
}
async function updateProperty(req, res) {
    const { id } = req.params;
    const { name, address, description, purchasePrice } = req.body;
    const property = await app_1.prisma.property.findFirst({ where: { id, userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物業' });
        return;
    }
    const extras = propertyExtras(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const updated = await app_1.prisma.property.update({
        where: { id },
        data: {
            ...extras,
            name,
            address,
            description,
            purchasePrice: purchasePrice !== undefined
                ? (purchasePrice ? Number(purchasePrice) : null)
                : undefined,
        },
    });
    res.json(updated);
}
async function deleteProperty(req, res) {
    const { id } = req.params;
    const property = await app_1.prisma.property.findFirst({ where: { id, userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物業' });
        return;
    }
    await (0, deletionService_1.removeProperty)(id); // 連同房間、合約、租金單、支出、水電帳單
    res.json({ success: true });
}
