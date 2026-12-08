import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { removeUnit } from '../services/deletionService';

export async function getUnits(req: AuthRequest, res: Response) {
  const { propertyId } = req.params;
  const property = await prisma.property.findFirst({ where: { id: propertyId, userId: req.userId! } });
  if (!property) { res.status(404).json({ error: '找不到物業' }); return; }

  const units = await prisma.unit.findMany({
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
function badUnitInput(b: { monthlyRent?: unknown; floor?: unknown; status?: unknown }) {
  if (b.monthlyRent !== undefined && b.monthlyRent !== null && b.monthlyRent !== '' && !(Number(b.monthlyRent) >= 0)) return '月租金請填數字';
  if (b.floor !== undefined && b.floor !== null && b.floor !== '' && !Number.isInteger(Number(b.floor))) return '樓層請填整數';
  if (b.status !== undefined && !['VACANT', 'OCCUPIED'].includes(String(b.status))) return '房間狀態不正確';
  return null;
}

export async function createUnit(req: AuthRequest, res: Response) {
  const { propertyId } = req.params;
  const property = await prisma.property.findFirst({ where: { id: propertyId, userId: req.userId! } });
  if (!property) { res.status(404).json({ error: '找不到物業' }); return; }

  const { unitNumber, floor, type, monthlyRent, description } = req.body;
  if (!unitNumber || !monthlyRent) {
    res.status(400).json({ error: '請填寫房號與月租金' });
    return;
  }
  const bad = badUnitInput({ monthlyRent, floor });
  if (bad) { res.status(400).json({ error: bad }); return; }
  const unit = await prisma.unit.create({
    data: { propertyId, unitNumber, floor: floor ? Number(floor) : null, type, monthlyRent, description },
  });
  res.status(201).json(unit);
}

export async function updateUnit(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const unit = await prisma.unit.findFirst({
    where: { id },
    include: { property: true },
  });
  if (!unit || unit.property.userId !== req.userId!) {
    res.status(404).json({ error: '找不到房間' }); return;
  }
  const { unitNumber, floor, type, monthlyRent, status, description } = req.body;
  const bad = badUnitInput({ monthlyRent, floor, status });
  if (bad) { res.status(400).json({ error: bad }); return; }
  const updated = await prisma.unit.update({
    where: { id },
    data: { unitNumber, floor: floor ? Number(floor) : undefined, type, monthlyRent, status, description },
  });
  res.json(updated);
}

export async function deleteUnit(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const unit = await prisma.unit.findFirst({ where: { id }, include: { property: true } });
  if (!unit || unit.property.userId !== req.userId!) {
    res.status(404).json({ error: '找不到房間' }); return;
  }
  await removeUnit(id); // 連同合約、租金單、報修、支出、水電分攤、預付電表紀錄
  res.json({ success: true });
}
