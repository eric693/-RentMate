"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getTenants = getTenants;
exports.createTenant = createTenant;
exports.updateTenant = updateTenant;
exports.deleteTenant = deleteTenant;
exports.generateTenantBindingCode = generateTenantBindingCode;
const app_1 = require("../app");
const crypto_1 = __importDefault(require("crypto"));
const deletionService_1 = require("../services/deletionService");
async function getTenants(req, res) {
    const tenants = await app_1.prisma.tenant.findMany({
        where: { userId: req.userId },
        include: {
            contracts: {
                where: { status: 'ACTIVE' },
                include: { unit: { include: { property: true } } },
                take: 1,
            },
        },
        orderBy: { createdAt: 'desc' },
    });
    res.json(tenants);
}
/** 租客附加資料：類型、公司、生日、地址、緊急聯絡電話 */
function tenantExtras(b) {
    const out = {};
    const str = (k, max) => { if (b[k] !== undefined)
        out[k] = String(b[k] ?? '').trim().slice(0, max) || null; };
    if (b.tenantType !== undefined) {
        if (!['PERSON', 'COMPANY'].includes(b.tenantType))
            return '承租人類型不正確';
        out.tenantType = b.tenantType;
    }
    str('companyName', 60);
    str('mailingAddress', 120);
    str('registeredAddress', 120);
    str('emergencyPhone', 20);
    if (b.companyTaxId !== undefined) {
        const v = String(b.companyTaxId ?? '').trim();
        if (v && !/^\d{8}$/.test(v))
            return '統一編號要是 8 位數字';
        out.companyTaxId = v || null;
    }
    if (b.birthday !== undefined) {
        const v = String(b.birthday ?? '').trim();
        if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v))
            return '生日格式不正確';
        const d = v ? new Date(`${v}T00:00:00.000Z`) : null;
        if (d && (Number.isNaN(d.getTime()) || d > new Date()))
            return '生日不正確';
        out.birthday = d;
    }
    if (out.tenantType === 'COMPANY' && b.companyName !== undefined && !out.companyName)
        return '公司／機構要填名稱';
    return out;
}
async function createTenant(req, res) {
    const { name, phone, email, idNumber, emergencyContact } = req.body;
    if (!name || !phone) {
        res.status(400).json({ error: '請填寫姓名與電話' });
        return;
    }
    const extras = tenantExtras(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const tenant = await app_1.prisma.tenant.create({
        data: { userId: req.userId, name, phone, email, idNumber, emergencyContact, ...extras },
    });
    res.status(201).json(tenant);
}
async function updateTenant(req, res) {
    const { id } = req.params;
    const tenant = await app_1.prisma.tenant.findFirst({ where: { id, userId: req.userId } });
    if (!tenant) {
        res.status(404).json({ error: '找不到租客' });
        return;
    }
    const { name, phone, email, idNumber, emergencyContact } = req.body;
    const extras = tenantExtras(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const updated = await app_1.prisma.tenant.update({
        where: { id },
        data: { name, phone, email, idNumber, emergencyContact, ...extras },
    });
    res.json(updated);
}
async function deleteTenant(req, res) {
    const { id } = req.params;
    const tenant = await app_1.prisma.tenant.findFirst({ where: { id, userId: req.userId } });
    if (!tenant) {
        res.status(404).json({ error: '找不到租客' });
        return;
    }
    await (0, deletionService_1.removeTenant)(id); // 連同該租客的合約與租金單
    res.json({ success: true });
}
async function generateTenantBindingCode(req, res) {
    const { id } = req.params;
    const tenant = await app_1.prisma.tenant.findFirst({ where: { id, userId: req.userId } });
    if (!tenant) {
        res.status(404).json({ error: '找不到租客' });
        return;
    }
    const code = crypto_1.default.randomBytes(4).toString('hex').toUpperCase();
    const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await app_1.prisma.tenant.update({
        where: { id },
        data: { lineBindingCode: code, lineBindingCodeExpiry: expiry },
    });
    res.json({ code, expiry });
}
