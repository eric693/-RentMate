"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getVacantUnits = getVacantUnits;
exports.addListing = addListing;
exports.updateListing = updateListing;
exports.deleteListing = deleteListing;
exports.getListingKit = getListingKit;
exports.saveListingKit = saveListingKit;
exports.addListingPhoto = addListingPhoto;
exports.removeListingPhoto = removeListingPhoto;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const app_1 = require("../app");
const uploadService_1 = require("../services/uploadService");
const vacancyService_1 = require("../services/vacancyService");
const listingKitService_1 = require("../services/listingKitService");
async function getVacantUnits(req, res) {
    const properties = await app_1.prisma.property.findMany({
        where: { userId: req.userId },
        include: {
            units: {
                where: { status: { in: ['VACANT', 'OCCUPIED'] } },
                include: { listings: { orderBy: { listedAt: 'desc' } } },
            },
        },
    });
    // 空房，加上 60 天內合約到期、沒續約的房間（可以先刊登招租）
    const upcoming = await (0, vacancyService_1.upcomingVacancies)({ userId: req.userId });
    const units = properties.flatMap((p) => p.units
        .filter((u) => u.status === 'VACANT' || upcoming.has(u.id))
        .map((u) => {
        const up = upcoming.get(u.id);
        return {
            ...u,
            propertyName: p.name,
            propertyAddress: p.address,
            upcoming: up ? { availableFrom: up.availableFrom, endDate: up.endDate, tenantName: up.tenantName, declined: up.declined, contractId: up.contractId } : null,
        };
    })).sort((a, b) => (a.upcoming ? a.upcoming.availableFrom.getTime() : 0) - (b.upcoming ? b.upcoming.availableFrom.getTime() : 0));
    res.json(units);
}
async function addListing(req, res) {
    const { unitId } = req.params;
    const unit = await app_1.prisma.unit.findFirst({
        where: { id: unitId, property: { userId: req.userId } },
    });
    if (!unit) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    if (unit.status !== 'VACANT' && !(await (0, vacancyService_1.upcomingVacancies)({ unitIds: [unit.id] })).has(unit.id)) {
        res.status(400).json({ error: `這間房出租中，合約 ${vacancyService_1.UPCOMING_DAYS} 天內到期且沒續約才能提前刊登` });
        return;
    }
    const { platform, url, notes, expiresAt } = req.body;
    if (!platform) {
        res.status(400).json({ error: '請選擇刊登平台' });
        return;
    }
    const listing = await app_1.prisma.listingRecord.create({
        data: {
            unitId,
            platform,
            url: url || null,
            notes: notes || null,
            expiresAt: expiresAt ? new Date(expiresAt) : null,
            status: 'ACTIVE',
        },
    });
    res.status(201).json(listing);
}
async function updateListing(req, res) {
    const { id } = req.params;
    const listing = await app_1.prisma.listingRecord.findFirst({
        where: { id, unit: { property: { userId: req.userId } } },
    });
    if (!listing) {
        res.status(404).json({ error: '找不到刊登紀錄' });
        return;
    }
    const updated = await app_1.prisma.listingRecord.update({
        where: { id },
        data: {
            status: req.body.status ?? listing.status,
            url: req.body.url ?? listing.url,
            notes: req.body.notes ?? listing.notes,
        },
    });
    res.json(updated);
}
async function deleteListing(req, res) {
    const { id } = req.params;
    const listing = await app_1.prisma.listingRecord.findFirst({
        where: { id, unit: { property: { userId: req.userId } } },
    });
    if (!listing) {
        res.status(404).json({ error: '找不到刊登紀錄' });
        return;
    }
    await app_1.prisma.listingRecord.delete({ where: { id } });
    res.json({ ok: true });
}
// ── 591 刊登包 ──────────────────────────────────────────────
// 591 沒有公開刊登 API：這裡只保存刊登資料與照片，前端整理成 591 欄位一鍵複製。
async function ownUnit(unitId, userId) {
    return app_1.prisma.unit.findFirst({ where: { id: unitId, property: { userId } }, include: { property: true } });
}
async function getListingKit(req, res) {
    const unit = await ownUnit(req.params.unitId, req.userId);
    if (!unit) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const stored = unit.listingInfo;
    let info;
    if (stored) {
        info = (0, listingKitService_1.normalizeListingInfo)(stored, (0, listingKitService_1.storedPhotos)(stored));
    }
    else {
        // 第一次打開：用房間資料與上一份合約的押金預填
        const last = await app_1.prisma.contract.findFirst({ where: { unitId: unit.id }, orderBy: { startDate: 'desc' } });
        const rent = Number(unit.monthlyRent);
        const up = (await (0, vacancyService_1.upcomingVacancies)({ unitIds: [unit.id] })).get(unit.id);
        info = (0, listingKitService_1.normalizeListingInfo)({
            kind: unit.type && listingKitService_1.KINDS.includes(unit.type) ? unit.type : undefined,
            areaPing: unit.areaPing != null ? Number(unit.areaPing) : null,
            depositMonths: last && rent > 0 ? Math.round(Number(last.depositAmount) / rent) : 2,
            managementFee: 0,
            minLeaseMonths: 12,
            moveIn: up ? `${(0, vacancyService_1.mdTaipei)(up.availableFrom)} 起` : '隨時',
            highlights: unit.description ?? '',
        }, []);
    }
    res.json({
        unit: {
            id: unit.id,
            unitNumber: unit.unitNumber,
            floor: unit.floor,
            type: unit.type,
            monthlyRent: Number(unit.monthlyRent),
            propertyName: unit.property.name,
            address: unit.property.address,
        },
        info,
        saved: !!stored,
        options: { kinds: listingKitService_1.KINDS, equipment: listingKitService_1.EQUIPMENT, genders: listingKitService_1.GENDERS },
    });
}
async function saveListingKit(req, res) {
    const unit = await ownUnit(req.params.unitId, req.userId);
    if (!unit) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const photos = (0, listingKitService_1.storedPhotos)(unit.listingInfo);
    // 照片順序可調（第一張當封面），但只能排列已上傳的照片
    const order = Array.isArray(req.body?.photos) ? req.body.photos.filter((p) => photos.includes(p)) : [];
    const ordered = [...new Set([...order, ...photos])];
    const info = (0, listingKitService_1.normalizeListingInfo)(req.body, ordered);
    await app_1.prisma.unit.update({ where: { id: unit.id }, data: { listingInfo: info } });
    res.json(info);
}
const MAX_PHOTOS = 15;
async function addListingPhoto(req, res) {
    const unit = await ownUnit(req.params.unitId, req.userId);
    if (!unit) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const stored = unit.listingInfo ?? {};
    const photos = (0, listingKitService_1.storedPhotos)(stored);
    if (photos.length >= MAX_PHOTOS) {
        res.status(400).json({ error: `照片最多 ${MAX_PHOTOS} 張` });
        return;
    }
    const saved = (0, uploadService_1.saveBase64Image)(String(req.body?.image ?? ''), 'listings');
    if (!saved) {
        res.status(400).json({ error: '請上傳 JPG／PNG／WebP 圖片（單張 8MB 內）' });
        return;
    }
    const info = (0, listingKitService_1.normalizeListingInfo)(stored, [...photos, saved]);
    await app_1.prisma.unit.update({ where: { id: unit.id }, data: { listingInfo: info } });
    res.json(info);
}
async function removeListingPhoto(req, res) {
    const unit = await ownUnit(req.params.unitId, req.userId);
    if (!unit) {
        res.status(404).json({ error: '找不到房間' });
        return;
    }
    const stored = unit.listingInfo ?? {};
    const photos = (0, listingKitService_1.storedPhotos)(stored);
    const target = String(req.body?.path ?? '');
    if (!photos.includes(target)) {
        res.status(404).json({ error: '找不到照片' });
        return;
    }
    const info = (0, listingKitService_1.normalizeListingInfo)(stored, photos.filter((p) => p !== target));
    await app_1.prisma.unit.update({ where: { id: unit.id }, data: { listingInfo: info } });
    fs_1.default.unlink(path_1.default.join(app_1.UPLOAD_DIR, 'listings', path_1.default.basename(target)), () => { });
    res.json(info);
}
