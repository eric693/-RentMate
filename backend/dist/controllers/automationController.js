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
exports.getAutomationSettings = getAutomationSettings;
exports.saveAutomationSettings = saveAutomationSettings;
exports.previewReport = previewReport;
exports.listMeterReadings = listMeterReadings;
exports.createMeterReading = createMeterReading;
exports.updateMeterReading = updateMeterReading;
exports.confirmMeterReading = confirmMeterReading;
exports.rejectMeterReading = rejectMeterReading;
const app_1 = require("../app");
const automation_1 = require("../services/automation");
// ── LINE 自動通知設定 ─────────────────────────────────────────
async function getAutomationSettings(req, res) {
    const cfg = await (0, automation_1.getAutomation)(req.userId);
    res.json({
        items: automation_1.AUTOMATIONS.map((a) => ({ key: a.key, group: a.group, label: a.label, desc: a.desc, to: a.to, on: cfg.flags[a.key] })),
        meterPrice: cfg.meterPrice,
        meterDay: cfg.meterDay,
        moveInGuide: cfg.moveInGuide,
        moveOutGuide: cfg.moveOutGuide,
        templates: automation_1.GUIDE_TEMPLATES,
    });
}
async function saveAutomationSettings(req, res) {
    if (req.role === 'STAFF') {
        res.status(403).json({ error: '只有管理員可以修改自動通知設定' });
        return;
    }
    const b = req.body ?? {};
    const cur = await (0, automation_1.getAutomation)(req.userId);
    const flags = { ...cur.flags };
    if (b.flags && typeof b.flags === 'object') {
        for (const a of automation_1.AUTOMATIONS)
            if (typeof b.flags[a.key] === 'boolean')
                flags[a.key] = b.flags[a.key];
    }
    let meterPrice = cur.meterPrice;
    if (b.meterPrice !== undefined) {
        meterPrice = b.meterPrice === null || b.meterPrice === '' ? null : Number(b.meterPrice);
        if (meterPrice != null && !(meterPrice > 0 && meterPrice < 100)) {
            res.status(400).json({ error: '每度電價需介於 0～100 元' });
            return;
        }
    }
    let meterDay = cur.meterDay;
    if (b.meterDay !== undefined) {
        meterDay = Number(b.meterDay);
        if (!Number.isInteger(meterDay) || meterDay < 1 || meterDay > 31) {
            res.status(400).json({ error: '抄表日需為 1～31' });
            return;
        }
    }
    if (flags.meter && meterPrice == null) {
        res.status(400).json({ error: '開啟抄表前請先填每度電價' });
        return;
    }
    const moveInGuide = b.moveInGuide !== undefined ? (0, automation_1.cleanGuide)(b.moveInGuide) : cur.moveInGuide;
    const moveOutGuide = b.moveOutGuide !== undefined ? (0, automation_1.cleanGuide)(b.moveOutGuide) : cur.moveOutGuide;
    const data = { flags, meterPrice, meterDay, moveInGuide: moveInGuide, moveOutGuide: moveOutGuide };
    await app_1.prisma.automationSetting.upsert({ where: { userId: req.userId }, create: { userId: req.userId, ...data }, update: data });
    (0, automation_1.invalidateAutomation)(req.userId);
    await getAutomationSettings(req, res);
}
/** 立即傳一份給自己看（月結報表、本週摘要） */
async function previewReport(req, res) {
    const rp = await Promise.resolve().then(() => __importStar(require('../services/lineReports')));
    const { sendLandlordMessages } = await Promise.resolve().then(() => __importStar(require('../services/lineService')));
    const kind = String(req.body?.kind ?? '');
    let f = null;
    if (kind === 'monthlyReport')
        f = rp.monthlyReportFlex(await rp.monthlyReportFor(req.userId));
    else if (kind === 'weeklyAgenda')
        f = rp.weeklyAgendaFlex(await rp.weeklyAgendaFor(req.userId));
    else {
        res.status(400).json({ error: '不支援的報表' });
        return;
    }
    if (!f) {
        res.json({ sent: false, message: '本週沒有任何行程或待處理事項，不會發送' });
        return;
    }
    const sent = await sendLandlordMessages(req.userId, [f.message], f.text);
    res.json({ sent, message: sent ? '已傳到您的 LINE' : '傳送失敗：請先在「帳號設定」綁定您的 LINE' });
}
// ── 抄表紀錄 ─────────────────────────────────────────────────
async function listMeterReadings(req, res) {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const rows = await app_1.prisma.meterReading.findMany({
        where: { userId: req.userId, ...(status ? { status } : {}) },
        include: { unit: { include: { property: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
    });
    const tenants = await app_1.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true } });
    const name = new Map(tenants.map((t) => [t.id, t.name]));
    const units = await app_1.prisma.unit.findMany({
        where: { property: { userId: req.userId }, prepaidEnabled: false, contracts: { some: { status: 'ACTIVE' } } },
        include: { property: true, contracts: { where: { status: 'ACTIVE' }, include: { tenant: true }, take: 1 } },
        orderBy: [{ property: { name: 'asc' } }, { unitNumber: 'asc' }],
    });
    res.json({
        readings: rows.map((r) => ({
            id: r.id, period: r.period, status: r.status, room: `${r.unit.property.name} ${r.unit.unitNumber}`, tenant: name.get(r.tenantId) ?? '',
            reading: Number(r.reading), prevReading: r.prevReading != null ? Number(r.prevReading) : null, kwh: r.kwh != null ? Number(r.kwh) : null,
            unitPrice: r.unitPrice != null ? Number(r.unitPrice) : null, amount: r.amount != null ? Number(r.amount) : null,
            photo: r.photo, createdAt: r.createdAt, confirmedAt: r.confirmedAt,
        })),
        units: units.map((u) => ({ id: u.id, room: `${u.property.name} ${u.unitNumber}`, tenant: u.contracts[0]?.tenant.name ?? '', contractId: u.contracts[0]?.id, lastReading: u.meterLastReading != null ? Number(u.meterLastReading) : null, lineBound: !!u.contracts[0]?.tenant.lineUserId })),
    });
}
/** 房東自己登錄度數（租客沒綁 LINE 或現場抄表） */
async function createMeterReading(req, res) {
    const m = await Promise.resolve().then(() => __importStar(require('../services/meterService')));
    const unitId = String(req.body?.unitId ?? '');
    const reading = m.parseReading(String(req.body?.reading ?? ''));
    if (reading == null) {
        res.status(400).json({ error: '請輸入正確的度數' });
        return;
    }
    const c = await app_1.prisma.contract.findFirst({ where: { unitId, status: 'ACTIVE', unit: { property: { userId: req.userId } } }, include: { unit: true } });
    if (!c) {
        res.status(400).json({ error: '這間房目前沒有進行中的合約' });
        return;
    }
    if (c.unit.meterLastReading != null && reading < Number(c.unit.meterLastReading)) {
        res.status(400).json({ error: `度數不能小於上次（${Number(c.unit.meterLastReading)}）` });
        return;
    }
    const r = await m.submitReading({ ownerId: req.userId, contractId: c.id, reading, photo: null, period: m.periodOf(), notify: false });
    res.status(201).json(r);
}
async function updateMeterReading(req, res) {
    const m = await Promise.resolve().then(() => __importStar(require('../services/meterService')));
    const reading = m.parseReading(String(req.body?.reading ?? ''));
    if (reading == null) {
        res.status(400).json({ error: '請輸入正確的度數' });
        return;
    }
    const r = await m.fixReading(req.userId, req.params.id, reading);
    if (!r.ok) {
        res.status(400).json({ error: r.error });
        return;
    }
    res.json({ ok: true });
}
async function confirmMeterReading(req, res) {
    const m = await Promise.resolve().then(() => __importStar(require('../services/meterService')));
    const r = await m.confirmReading(req.userId, req.params.id);
    if (!r.ok) {
        res.status(400).json({ error: r.error });
        return;
    }
    res.json(r);
}
async function rejectMeterReading(req, res) {
    const m = await Promise.resolve().then(() => __importStar(require('../services/meterService')));
    if (!(await m.rejectReading(req.userId, req.params.id))) {
        res.status(404).json({ error: '找不到待確認的抄表' });
        return;
    }
    res.json({ ok: true });
}
