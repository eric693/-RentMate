"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getUnits = getUnits;
exports.createUnit = createUnit;
exports.updateUnit = updateUnit;
exports.deleteUnit = deleteUnit;
exports.batchNumbers = batchNumbers;
exports.batchCreateUnits = batchCreateUnits;
exports.batchUpdateUnits = batchUpdateUnits;
exports.applyUnitSettings = applyUnitSettings;
exports.uploadEquipmentPhoto = uploadEquipmentPhoto;
const app_1 = require("../app");
const deletionService_1 = require("../services/deletionService");
const leaseFields_1 = require("../services/leaseFields");
const uploadService_1 = require("../services/uploadService");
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
    if (b.deposit !== undefined && b.deposit !== null && b.deposit !== '' && !(Number(b.deposit) >= 0))
        return '押金請填數字';
    if (b.areaPing !== undefined && b.areaPing !== null && b.areaPing !== '' && !(Number(b.areaPing) >= 0 && Number(b.areaPing) < 10000))
        return '坪數請填數字';
    if (b.floor !== undefined && b.floor !== null && b.floor !== '' && !Number.isInteger(Number(b.floor)))
        return '樓層請填整數';
    if (b.status !== undefined && !['VACANT', 'OCCUPIED'].includes(String(b.status)))
        return '房間狀態不正確';
    return null;
}
const optNum = (v) => (v === undefined ? undefined : v === null || v === '' ? null : Number(v));
/** 房間的附加欄位（押金、坪數、預設費用、設備）。回傳錯誤字串或要寫入的資料 */
function unitExtras(body) {
    const out = {};
    if (body.deposit !== undefined)
        out.deposit = optNum(body.deposit);
    if (body.areaPing !== undefined)
        out.areaPing = optNum(body.areaPing);
    if (body.feeDefaults !== undefined) {
        const f = (0, leaseFields_1.cleanFeeDefaults)(body.feeDefaults);
        if (typeof f === 'string')
            return f;
        out.feeDefaults = f;
    }
    if (body.equipment !== undefined) {
        const e = (0, leaseFields_1.cleanEquipment)(body.equipment);
        if (typeof e === 'string')
            return e;
        out.equipment = e;
    }
    return out;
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
    const bad = badUnitInput({ monthlyRent, floor, deposit: req.body.deposit, areaPing: req.body.areaPing });
    if (bad) {
        res.status(400).json({ error: bad });
        return;
    }
    const extras = unitExtras(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    if (await app_1.prisma.unit.findFirst({ where: { propertyId, unitNumber: String(unitNumber).trim() } })) {
        res.status(409).json({ error: `房號 ${unitNumber} 已經存在` });
        return;
    }
    const unit = await app_1.prisma.unit.create({
        data: { propertyId, unitNumber: String(unitNumber).trim(), floor: floor ? Number(floor) : null, type, monthlyRent, description, ...extras },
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
    const bad = badUnitInput({ monthlyRent, floor, status, deposit: req.body.deposit, areaPing: req.body.areaPing });
    if (bad) {
        res.status(400).json({ error: bad });
        return;
    }
    const extras = unitExtras(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const updated = await app_1.prisma.unit.update({
        where: { id },
        data: { unitNumber, floor: floor === '' ? null : floor ? Number(floor) : undefined, type, monthlyRent, status, description, ...extras },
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
// ── 批次新增房間 ─────────────────────────────────────────
// mode FLOOR：樓層 × 房號（3F 的 01～05 → 301～305）；mode SEQ：連續編號（A01～A20）
function batchNumbers(b) {
    const prefix = String(b.prefix ?? '').trim().slice(0, 10);
    const suffix = String(b.suffix ?? '').trim().slice(0, 10);
    const int = (v) => Number.isInteger(Number(v)) && v !== '' && v != null ? Number(v) : NaN;
    const list = [];
    if (b.mode === 'SEQ') {
        const from = int(b.from), to = int(b.to);
        if (!(from >= 0) || !(to >= from))
            return { error: '起訖編號不正確' };
        if (to - from + 1 > 500)
            return { error: '一次最多 500 間' };
        const width = Math.max(Number(b.digits) || 0, 0);
        for (let n = from; n <= to; n++)
            list.push({ unitNumber: `${prefix}${String(n).padStart(width, '0')}${suffix}`, floor: int(b.floor) >= -10 ? int(b.floor) : null });
    }
    else {
        const f1 = int(b.floorFrom), f2 = int(b.floorTo), r1 = int(b.roomFrom), r2 = int(b.roomTo);
        if (!(f1 >= -10) || !(f2 >= f1) || f2 > 200)
            return { error: '樓層範圍不正確' };
        if (!(r1 >= 0) || !(r2 >= r1) || r2 > 999)
            return { error: '房號範圍不正確' };
        if ((f2 - f1 + 1) * (r2 - r1 + 1) > 500)
            return { error: '一次最多 500 間' };
        const width = Math.max(Number(b.digits) || 2, 1);
        for (let f = f1; f <= f2; f++)
            for (let r = r1; r <= r2; r++) {
                list.push({ unitNumber: `${prefix}${f < 0 ? `B${-f}` : f}${String(r).padStart(width, '0')}${suffix}`, floor: f });
            }
    }
    if (!list.length)
        return { error: '沒有要建立的房間' };
    return { list };
}
async function batchCreateUnits(req, res) {
    const { propertyId } = req.params;
    const property = await app_1.prisma.property.findFirst({ where: { id: propertyId, userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物業' });
        return;
    }
    const nums = batchNumbers(req.body);
    if ('error' in nums) {
        res.status(400).json({ error: nums.error });
        return;
    }
    const shared = req.body.shared ?? {};
    const rent = Number(shared.monthlyRent);
    if (!(rent > 0)) {
        res.status(400).json({ error: '請填月租金' });
        return;
    }
    const bad = badUnitInput({ monthlyRent: rent, deposit: shared.deposit, areaPing: shared.areaPing });
    if (bad) {
        res.status(400).json({ error: bad });
        return;
    }
    const extras = unitExtras({ deposit: shared.deposit, areaPing: shared.areaPing, feeDefaults: shared.feeDefaults, equipment: shared.equipment });
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const existing = new Set((await app_1.prisma.unit.findMany({ where: { propertyId }, select: { unitNumber: true } })).map((u) => u.unitNumber));
    const todo = nums.list.filter((n) => !existing.has(n.unitNumber));
    const skipped = nums.list.filter((n) => existing.has(n.unitNumber)).map((n) => n.unitNumber);
    if (req.body.preview) {
        res.json({ create: todo.map((t) => t.unitNumber), skipped });
        return;
    }
    const type = String(shared.type ?? '').trim().slice(0, 30) || null;
    await app_1.prisma.unit.createMany({
        data: todo.map((t) => ({ propertyId, unitNumber: t.unitNumber, floor: t.floor, type, monthlyRent: rent, ...extras })),
    });
    res.status(201).json({ created: todo.length, skipped });
}
// ── 批次編輯（表格）：[{ id, unitNumber?, floor?, type?, monthlyRent?, deposit?, areaPing? }] ──
async function batchUpdateUnits(req, res) {
    const { propertyId } = req.params;
    const property = await app_1.prisma.property.findFirst({ where: { id: propertyId, userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物業' });
        return;
    }
    const rows = Array.isArray(req.body.units) ? req.body.units.slice(0, 1000) : [];
    if (!rows.length) {
        res.status(400).json({ error: '沒有要更新的房間' });
        return;
    }
    const units = await app_1.prisma.unit.findMany({ where: { propertyId } });
    const byId = new Map(units.map((u) => [u.id, u]));
    const numbers = new Map(units.map((u) => [u.id, u.unitNumber]));
    for (const r of rows) {
        if (!byId.has(String(r.id))) {
            res.status(400).json({ error: '有房間不屬於這棟物業' });
            return;
        }
        const bad = badUnitInput(r);
        if (bad) {
            res.status(400).json({ error: `${byId.get(String(r.id)).unitNumber}：${bad}` });
            return;
        }
        if (r.monthlyRent !== undefined && !(Number(r.monthlyRent) > 0)) {
            res.status(400).json({ error: `${byId.get(String(r.id)).unitNumber}：月租要大於 0` });
            return;
        }
        if (r.unitNumber !== undefined) {
            const n = String(r.unitNumber).trim();
            if (!n) {
                res.status(400).json({ error: '房號不能空白' });
                return;
            }
            numbers.set(String(r.id), n);
        }
    }
    const seen = new Set();
    for (const n of numbers.values()) {
        if (seen.has(n)) {
            res.status(400).json({ error: `房號 ${n} 重複` });
            return;
        }
        seen.add(n);
    }
    await app_1.prisma.$transaction(rows.map((r) => app_1.prisma.unit.update({
        where: { id: String(r.id) },
        data: {
            unitNumber: r.unitNumber !== undefined ? String(r.unitNumber).trim() : undefined,
            floor: r.floor === undefined ? undefined : r.floor === '' || r.floor === null ? null : Number(r.floor),
            type: r.type === undefined ? undefined : String(r.type).trim().slice(0, 30) || null,
            monthlyRent: r.monthlyRent === undefined ? undefined : Number(r.monthlyRent),
            deposit: optNum(r.deposit),
            areaPing: optNum(r.areaPing),
        },
    })));
    res.json({ updated: rows.length });
}
// ── 把一間的設定套用到其他房間 ─────────────────────────────
async function applyUnitSettings(req, res) {
    const src = await app_1.prisma.unit.findFirst({ where: { id: req.params.id, property: { userId: req.userId } } });
    if (!src) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const targets = Array.isArray(req.body.targets) ? req.body.targets.map(String).filter((t) => t !== src.id) : [];
    const fields = Array.isArray(req.body.fields) ? req.body.fields : [];
    if (!targets.length) {
        res.status(400).json({ error: '請選擇要套用的房間' });
        return;
    }
    if (!fields.some((f) => ['equipment', 'fees', 'rent'].includes(f))) {
        res.status(400).json({ error: '請勾選要套用的設定' });
        return;
    }
    const list = await app_1.prisma.unit.findMany({ where: { id: { in: targets }, propertyId: src.propertyId } });
    if (list.length !== targets.length) {
        res.status(400).json({ error: '只能套用到同一棟的房間' });
        return;
    }
    const srcEquip = Array.isArray(src.equipment) ? src.equipment : [];
    for (const u of list) {
        const data = {};
        if (fields.includes('rent')) {
            data.monthlyRent = src.monthlyRent;
            data.deposit = src.deposit;
        }
        if (fields.includes('fees'))
            data.feeDefaults = src.feeDefaults ?? [];
        if (fields.includes('equipment')) {
            const mine = Array.isArray(u.equipment) ? u.equipment : [];
            // 照片是那一間自己的點交紀錄，不複製
            const copy = (e) => ({ ...e, id: Math.random().toString(36).slice(2, 12), photos: [] });
            if (req.body.equipmentMode === 'replace') {
                const keepPhotos = new Map(mine.filter((e) => e.photos?.length).map((e) => [e.name, e]));
                data.equipment = srcEquip.map((e) => keepPhotos.get(e.name) ? { ...copy(e), id: keepPhotos.get(e.name).id, photos: keepPhotos.get(e.name).photos } : copy(e));
            }
            else {
                const names = new Set(mine.map((e) => e.name));
                data.equipment = [...mine, ...srcEquip.filter((e) => !names.has(e.name)).map(copy)];
            }
        }
        await app_1.prisma.unit.update({ where: { id: u.id }, data });
    }
    res.json({ applied: list.length });
}
/** 設備照片：先上傳拿路徑，再跟設備清單一起存 */
async function uploadEquipmentPhoto(req, res) {
    const u = await app_1.prisma.unit.findFirst({ where: { id: req.params.id, property: { userId: req.userId } } });
    if (!u) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const p = (0, uploadService_1.saveBase64Image)(String(req.body.image ?? ''), 'units');
    if (!p) {
        res.status(400).json({ error: '照片格式不支援或超過 8MB' });
        return;
    }
    res.json({ path: p });
}
