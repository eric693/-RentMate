"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EVENT_TYPES = void 0;
exports.listSchedule = listSchedule;
exports.createEvent = createEvent;
exports.updateEvent = updateEvent;
exports.deleteEvent = deleteEvent;
exports.sendEventReminders = sendEventReminders;
const app_1 = require("../app");
const lineService_1 = require("../services/lineService");
// 行事曆模組：自訂行程 ＋ 系統自動產生的事件（收租、合約到期、刊登到期、待處理報修）
exports.EVENT_TYPES = {
    VIEWING: '帶看', REPAIR: '修繕', INSPECTION: '檢查', SIGNING: '簽約', MOVE: '入住／退租', OTHER: '其他',
};
const TZ = 'Asia/Taipei';
const fmtWhen = (d, allDay) => new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric', weekday: 'short', ...(allDay ? {} : { hour: '2-digit', minute: '2-digit', hour12: false }) }).format(d);
async function listSchedule(req, res) {
    const userId = req.userId;
    const from = new Date(String(req.query.from ?? ''));
    const to = new Date(String(req.query.to ?? ''));
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 100 * 864e5) {
        res.status(400).json({ error: '請提供正確的日期區間（最多 100 天）' });
        return;
    }
    const own = { unit: { property: { userId } } };
    const [events, rents, contracts, listings, repairs, units, tenants, tasks] = await Promise.all([
        app_1.prisma.calendarEvent.findMany({ where: { userId, startAt: { gte: from, lt: to } }, orderBy: { startAt: 'asc' } }),
        app_1.prisma.rentRecord.findMany({
            where: { dueDate: { gte: from, lt: to }, contract: own },
            include: { contract: { include: { tenant: true, unit: { include: { property: true } } } } },
        }),
        app_1.prisma.contract.findMany({ where: { status: 'ACTIVE', renewal: { is: null }, endDate: { gte: from, lt: to }, ...own }, include: { tenant: true, unit: { include: { property: true } } } }),
        app_1.prisma.listingRecord.findMany({ where: { status: 'ACTIVE', expiresAt: { gte: from, lt: to }, ...own }, include: { unit: { include: { property: true } } } }),
        app_1.prisma.maintenanceRequest.findMany({ where: { status: { in: ['PENDING', 'IN_PROGRESS'] }, reportedAt: { gte: from, lt: to }, ...own }, include: { unit: { include: { property: true } } } }),
        app_1.prisma.unit.findMany({ where: { property: { userId } }, include: { property: true } }),
        app_1.prisma.tenant.findMany({ where: { userId }, select: { id: true, name: true } }),
        app_1.prisma.task.findMany({ where: { userId, status: { not: 'CANCELLED' }, dueDate: { gte: new Date(from.getTime() - 864e5), lt: to } } }),
    ]);
    const unitName = new Map(units.map((u) => [u.id, `${u.property.name} ${u.unitNumber}`]));
    const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
    const now = Date.now();
    const items = [];
    for (const e of events) {
        items.push({
            id: e.id, kind: 'EVENT', type: e.type, title: e.title, start: e.startAt.toISOString(), end: e.endAt?.toISOString() ?? null,
            allDay: e.allDay, done: e.done, propertyId: e.propertyId, unitId: e.unitId, tenantId: e.tenantId, location: e.location, notes: e.notes,
            remindMinutes: e.remindMinutes, notifyTenant: e.notifyTenant,
            room: e.unitId ? unitName.get(e.unitId) ?? null : null, tenantName: e.tenantId ? tenantName.get(e.tenantId) ?? null : null,
        });
    }
    for (const r of rents) {
        const paid = r.status === 'PAID';
        const left = Number(r.amount) - Number(r.paidAmount ?? 0);
        items.push({
            id: `rent-${r.id}`, kind: 'RENT', type: 'RENT',
            title: `收租 ${r.contract.unit.unitNumber} ${r.contract.tenant.name}${paid ? '（已繳）' : ` NT$${Math.round(left).toLocaleString()}`}`,
            start: r.dueDate.toISOString(), end: null, allDay: true, done: paid,
            overdue: !paid && r.dueDate.getTime() < now - 864e5, link: '/finance/workbench',
            room: `${r.contract.unit.property.name} ${r.contract.unit.unitNumber}`, tenantName: r.contract.tenant.name, tenantId: r.contract.tenantId,
        });
    }
    for (const c of contracts) {
        items.push({
            id: `contract-${c.id}`, kind: 'CONTRACT_END', type: 'CONTRACT_END', title: `合約到期 ${c.unit.unitNumber} ${c.tenant.name}`,
            start: c.endDate.toISOString(), end: null, allDay: true, done: false, link: '/contracts',
            room: `${c.unit.property.name} ${c.unit.unitNumber}`, tenantName: c.tenant.name, tenantId: c.tenantId,
        });
    }
    for (const l of listings) {
        items.push({
            id: `listing-${l.id}`, kind: 'LISTING', type: 'LISTING', title: `刊登到期 ${l.unit.unitNumber}（${l.platform}）`,
            start: l.expiresAt.toISOString(), end: null, allDay: true, done: false, link: '/listings',
            room: `${l.unit.property.name} ${l.unit.unitNumber}`,
        });
    }
    for (const m of repairs) {
        items.push({
            id: `repair-${m.id}`, kind: 'MAINTENANCE', type: 'MAINTENANCE', title: `報修 ${m.unit.unitNumber}：${m.title}`,
            start: m.reportedAt.toISOString(), end: null, allDay: true, done: false, link: '/maintenance',
            room: `${m.unit.property.name} ${m.unit.unitNumber}`,
        });
    }
    const today0 = Date.UTC(new Date(now + 8 * 3600e3).getUTCFullYear(), new Date(now + 8 * 3600e3).getUTCMonth(), new Date(now + 8 * 3600e3).getUTCDate());
    for (const t of tasks) {
        // 任務到期日存 UTC 00:00；轉成台北當天中午，避免時區把日期推到前一天
        const day = new Date(t.dueDate.getTime() + 4 * 3600e3);
        if (day < from || day >= to)
            continue;
        items.push({
            id: `task-${t.id}`, kind: 'TASK', type: 'TASK', title: `${t.priority === 'HIGH' ? '【急】' : ''}任務：${t.title}`,
            start: day.toISOString(), end: null, allDay: true, done: t.status === 'DONE', overdue: t.status === 'OPEN' && t.dueDate.getTime() < today0, link: '/tasks',
            room: t.unitId ? unitName.get(t.unitId) ?? null : null, notes: t.notes,
        });
    }
    items.sort((a, b) => a.start.localeCompare(b.start));
    res.json(items);
}
async function parseEvent(req) {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim().slice(0, 100);
    if (!title)
        return { error: '請輸入行程名稱' };
    const startAt = new Date(String(b.startAt ?? ''));
    if (isNaN(startAt.getTime()))
        return { error: '請選擇日期與時間' };
    const endAt = b.endAt ? new Date(String(b.endAt)) : null;
    if (endAt && (isNaN(endAt.getTime()) || endAt < startAt))
        return { error: '結束時間不能早於開始時間' };
    const type = exports.EVENT_TYPES[b.type] ? b.type : 'OTHER';
    const remind = b.remindMinutes === null || b.remindMinutes === '' || b.remindMinutes === undefined ? null : Number(b.remindMinutes);
    if (remind !== null && (!Number.isInteger(remind) || remind < 0 || remind > 7 * 24 * 60))
        return { error: '提醒時間不正確' };
    // 關聯的物件／房間／租客必須是自己的
    let unitId = b.unitId ? String(b.unitId) : null;
    let propertyId = b.propertyId ? String(b.propertyId) : null;
    let tenantId = b.tenantId ? String(b.tenantId) : null;
    if (unitId) {
        const u = await app_1.prisma.unit.findFirst({ where: { id: unitId, property: { userId: req.userId } } });
        if (!u)
            return { error: '找不到房間' };
        propertyId = u.propertyId;
    }
    else if (propertyId && !(await app_1.prisma.property.findFirst({ where: { id: propertyId, userId: req.userId } })))
        return { error: '找不到物件' };
    if (tenantId && !(await app_1.prisma.tenant.findFirst({ where: { id: tenantId, userId: req.userId } })))
        return { error: '找不到租客' };
    if (!tenantId && unitId) {
        // 沒選租客但選了房間 → 帶入現任租客（通知租客用）
        const c = await app_1.prisma.contract.findFirst({ where: { unitId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
        tenantId = c?.tenantId ?? null;
    }
    return {
        data: {
            title, type, startAt, endAt, allDay: Boolean(b.allDay), propertyId, unitId, tenantId,
            location: String(b.location ?? '').trim().slice(0, 200) || null,
            notes: String(b.notes ?? '').trim().slice(0, 2000) || null,
            remindMinutes: remind,
            notifyTenant: Boolean(b.notifyTenant) && Boolean(tenantId),
            done: Boolean(b.done),
        },
    };
}
function tenantNotice(e, room, head) {
    return `📅 ${head}\n\n行程：${e.title}\n類型：${exports.EVENT_TYPES[e.type] ?? '其他'}\n時間：${fmtWhen(e.startAt, e.allDay)}${room ? `\n地點：${room}` : ''}${e.location ? `\n備註地點：${e.location}` : ''}${e.notes ? `\n\n${e.notes}` : ''}\n\n時間不方便請直接回覆這則訊息。`;
}
async function roomOf(unitId) {
    if (!unitId)
        return null;
    const u = await app_1.prisma.unit.findUnique({ where: { id: unitId }, include: { property: true } });
    return u ? `${u.property.name} ${u.unitNumber}` : null;
}
async function createEvent(req, res) {
    const p = await parseEvent(req);
    if ('error' in p) {
        res.status(400).json({ error: p.error });
        return;
    }
    const e = await app_1.prisma.calendarEvent.create({ data: { ...p.data, userId: req.userId, createdBy: req.authUserId ?? null } });
    let tenantNotified = false;
    if (e.notifyTenant && e.tenantId)
        tenantNotified = await (0, lineService_1.sendTenantMessage)(e.tenantId, tenantNotice(e, await roomOf(e.unitId), '房東安排了行程'));
    res.status(201).json({ ...e, tenantNotified });
}
async function updateEvent(req, res) {
    const old = await app_1.prisma.calendarEvent.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!old) {
        res.status(404).json({ error: '找不到行程' });
        return;
    }
    // 只改日期（拖曳）或只標記完成：其他欄位沿用
    const merged = { ...old, ...req.body, startAt: req.body.startAt ?? old.startAt.toISOString(), endAt: req.body.endAt !== undefined ? req.body.endAt : old.endAt?.toISOString() ?? null };
    req.body = merged;
    const p = await parseEvent(req);
    if ('error' in p) {
        res.status(400).json({ error: p.error });
        return;
    }
    const timeChanged = p.data.startAt.getTime() !== old.startAt.getTime();
    const e = await app_1.prisma.calendarEvent.update({
        where: { id: old.id },
        data: { ...p.data, ...(timeChanged || p.data.remindMinutes !== old.remindMinutes ? { remindedAt: null } : {}) },
    });
    let tenantNotified = false;
    if (timeChanged && e.notifyTenant && e.tenantId && !e.done) {
        tenantNotified = await (0, lineService_1.sendTenantMessage)(e.tenantId, tenantNotice(e, await roomOf(e.unitId), '行程時間異動'));
    }
    res.json({ ...e, tenantNotified });
}
async function deleteEvent(req, res) {
    const old = await app_1.prisma.calendarEvent.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!old) {
        res.status(404).json({ error: '找不到行程' });
        return;
    }
    await app_1.prisma.calendarEvent.delete({ where: { id: old.id } });
    if (req.query.notify === '1' && old.notifyTenant && old.tenantId && !old.done && old.startAt.getTime() > Date.now()) {
        await (0, lineService_1.sendTenantMessage)(old.tenantId, `📅 行程取消\n\n行程：${old.title}\n原訂時間：${fmtWhen(old.startAt, old.allDay)}\n\n如有疑問請直接回覆這則訊息。`);
    }
    res.json({ ok: true });
}
/** 排程器每分鐘呼叫：到了提醒時間的行程 → LINE 提醒房東（與租客） */
async function sendEventReminders(now = new Date()) {
    const due = await app_1.prisma.calendarEvent.findMany({
        where: { remindMinutes: { not: null }, remindedAt: null, done: false, startAt: { gt: new Date(now.getTime() - 3600000), lt: new Date(now.getTime() + 7 * 864e5 + 60000) } },
    });
    let sent = 0;
    for (const e of due) {
        const at = e.startAt.getTime() - (e.remindMinutes ?? 0) * 60000;
        if (at > now.getTime())
            continue;
        await app_1.prisma.calendarEvent.update({ where: { id: e.id }, data: { remindedAt: now } });
        const room = await roomOf(e.unitId);
        const tenant = e.tenantId ? await app_1.prisma.tenant.findUnique({ where: { id: e.tenantId }, select: { name: true } }) : null;
        await (0, lineService_1.sendLandlordMessage)(e.userId, `⏰ 行程提醒\n\n行程：${e.title}\n類型：${exports.EVENT_TYPES[e.type] ?? '其他'}\n時間：${fmtWhen(e.startAt, e.allDay)}${room ? `\n物件：${room}` : ''}${tenant ? `\n租客：${tenant.name}` : ''}${e.location ? `\n地點：${e.location}` : ''}${e.notes ? `\n\n${e.notes}` : ''}\n\n${process.env.APP_URL ?? ''}/calendar`);
        if (e.notifyTenant && e.tenantId)
            await (0, lineService_1.sendTenantMessage)(e.tenantId, tenantNotice(e, room, '行程提醒'));
        sent++;
    }
    return sent;
}
