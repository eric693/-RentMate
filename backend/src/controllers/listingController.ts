import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import fs from 'fs';
import path from 'path';
import { prisma, UPLOAD_DIR } from '../app';
import { saveBase64Image } from '../services/uploadService';
import { upcomingVacancies, mdTaipei, UPCOMING_DAYS } from '../services/vacancyService';
import { EQUIPMENT, GENDERS, KINDS, ListingInfo, normalizeListingInfo, storedPhotos } from '../services/listingKitService';

export async function getVacantUnits(req: AuthRequest, res: Response) {
  const properties = await prisma.property.findMany({
    where: { userId: req.userId! },
    include: {
      units: {
        where: { status: { in: ['VACANT', 'OCCUPIED'] } },
        include: { listings: { orderBy: { listedAt: 'desc' } } },
      },
    },
  });
  // 空房，加上 60 天內合約到期、沒續約的房間（可以先刊登招租）
  const upcoming = await upcomingVacancies({ userId: req.userId! });
  const units = properties.flatMap((p) =>
    p.units
      .filter((u) => u.status === 'VACANT' || upcoming.has(u.id))
      .map((u) => {
        const up = upcoming.get(u.id);
        return {
          ...u,
          propertyName: p.name,
          propertyAddress: p.address,
          upcoming: up ? { availableFrom: up.availableFrom, endDate: up.endDate, tenantName: up.tenantName, declined: up.declined, contractId: up.contractId } : null,
        };
      })
  ).sort((a, b) => (a.upcoming ? a.upcoming.availableFrom.getTime() : 0) - (b.upcoming ? b.upcoming.availableFrom.getTime() : 0));

  res.json(units);
}

export async function addListing(req: AuthRequest, res: Response) {
  const { unitId } = req.params;
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, property: { userId: req.userId! } },
  });
  if (!unit) { res.status(404).json({ error: '找不到房間' }); return; }
  if (unit.status !== 'VACANT' && !(await upcomingVacancies({ unitIds: [unit.id] })).has(unit.id)) {
    res.status(400).json({ error: `這間房出租中，合約 ${UPCOMING_DAYS} 天內到期且沒續約才能提前刊登` }); return;
  }

  const { platform, url, notes, expiresAt } = req.body;
  if (!platform) { res.status(400).json({ error: '請選擇刊登平台' }); return; }

  const listing = await prisma.listingRecord.create({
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

export async function updateListing(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const listing = await prisma.listingRecord.findFirst({
    where: { id, unit: { property: { userId: req.userId! } } },
  });
  if (!listing) { res.status(404).json({ error: '找不到刊登紀錄' }); return; }

  const updated = await prisma.listingRecord.update({
    where: { id },
    data: {
      status: req.body.status ?? listing.status,
      url: req.body.url ?? listing.url,
      notes: req.body.notes ?? listing.notes,
    },
  });
  res.json(updated);
}

export async function deleteListing(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const listing = await prisma.listingRecord.findFirst({
    where: { id, unit: { property: { userId: req.userId! } } },
  });
  if (!listing) { res.status(404).json({ error: '找不到刊登紀錄' }); return; }
  await prisma.listingRecord.delete({ where: { id } });
  res.json({ ok: true });
}

// ── 591 刊登包 ──────────────────────────────────────────────
// 591 沒有公開刊登 API：這裡只保存刊登資料與照片，前端整理成 591 欄位一鍵複製。
async function ownUnit(unitId: string, userId: string) {
  return prisma.unit.findFirst({ where: { id: unitId, property: { userId } }, include: { property: true } });
}

export async function getListingKit(req: AuthRequest, res: Response) {
  const unit = await ownUnit(req.params.unitId, req.userId!);
  if (!unit) { res.status(404).json({ error: '找不到房間' }); return; }
  const stored = unit.listingInfo as any;
  let info: ListingInfo;
  if (stored) {
    info = normalizeListingInfo(stored, storedPhotos(stored));
  } else {
    // 第一次打開：用房間資料與上一份合約的押金預填
    const last = await prisma.contract.findFirst({ where: { unitId: unit.id }, orderBy: { startDate: 'desc' } });
    const rent = Number(unit.monthlyRent);
    const up = (await upcomingVacancies({ unitIds: [unit.id] })).get(unit.id);
    info = normalizeListingInfo({
      kind: unit.type && (KINDS as readonly string[]).includes(unit.type) ? unit.type : undefined,
      areaPing: unit.areaPing != null ? Number(unit.areaPing) : null,
      depositMonths: last && rent > 0 ? Math.round(Number(last.depositAmount) / rent) : 2,
      managementFee: 0,
      minLeaseMonths: 12,
      moveIn: up ? `${mdTaipei(up.availableFrom)} 起` : '隨時',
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
    options: { kinds: KINDS, equipment: EQUIPMENT, genders: GENDERS },
  });
}

export async function saveListingKit(req: AuthRequest, res: Response) {
  const unit = await ownUnit(req.params.unitId, req.userId!);
  if (!unit) { res.status(404).json({ error: '找不到房間' }); return; }
  const photos = storedPhotos(unit.listingInfo);
  // 照片順序可調（第一張當封面），但只能排列已上傳的照片
  const order = Array.isArray(req.body?.photos) ? req.body.photos.filter((p: string) => photos.includes(p)) : [];
  const ordered = [...new Set([...order, ...photos])];
  const info = normalizeListingInfo(req.body, ordered);
  await prisma.unit.update({ where: { id: unit.id }, data: { listingInfo: info as any } });
  res.json(info);
}

const MAX_PHOTOS = 15;

export async function addListingPhoto(req: AuthRequest, res: Response) {
  const unit = await ownUnit(req.params.unitId, req.userId!);
  if (!unit) { res.status(404).json({ error: '找不到房間' }); return; }
  const stored = (unit.listingInfo as any) ?? {};
  const photos = storedPhotos(stored);
  if (photos.length >= MAX_PHOTOS) { res.status(400).json({ error: `照片最多 ${MAX_PHOTOS} 張` }); return; }
  const saved = saveBase64Image(String(req.body?.image ?? ''), 'listings');
  if (!saved) { res.status(400).json({ error: '請上傳 JPG／PNG／WebP 圖片（單張 8MB 內）' }); return; }
  const info = normalizeListingInfo(stored, [...photos, saved]);
  await prisma.unit.update({ where: { id: unit.id }, data: { listingInfo: info as any } });
  res.json(info);
}

export async function removeListingPhoto(req: AuthRequest, res: Response) {
  const unit = await ownUnit(req.params.unitId, req.userId!);
  if (!unit) { res.status(404).json({ error: '找不到房間' }); return; }
  const stored = (unit.listingInfo as any) ?? {};
  const photos = storedPhotos(stored);
  const target = String(req.body?.path ?? '');
  if (!photos.includes(target)) { res.status(404).json({ error: '找不到照片' }); return; }
  const info = normalizeListingInfo(stored, photos.filter((p) => p !== target));
  await prisma.unit.update({ where: { id: unit.id }, data: { listingInfo: info as any } });
  fs.unlink(path.join(UPLOAD_DIR, 'listings', path.basename(target)), () => {});
  res.json(info);
}
