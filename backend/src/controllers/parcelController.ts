import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../app';
import { AuthRequest } from '../middleware/auth';
import { sendTenantMessage } from '../services/lineService';
import { isOn } from '../services/automation';

// 包裹代收：櫃台登記 → LINE 通知房客 → 領取／退回。久未領取每天提醒一次。

export const KINDS: Record<string, string> = { PACKAGE: '包裹', REGISTERED: '掛號信', COLD: '冷藏包裹', MAIL: '信件', OTHER: '其他' };
const STATUSES = ['WAITING', 'PICKED_UP', 'RETURNED'];

const tw = (d: Date) => d.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

function describe(p: { kind: string; carrier: string | null; trackingNo: string | null }) {
  return `${KINDS[p.kind] ?? '包裹'}${p.carrier ? `（${p.carrier}${p.trackingNo ? ` ${p.trackingNo.slice(-5)}` : ''}）` : ''}`;
}

async function notifyArrival(parcelId: string) {
  const p = await prisma.parcel.findUnique({ where: { id: parcelId }, include: { unit: { include: { property: true } } } });
  if (!p?.tenantId) return false;
  if (!(await isOn(p.userId, 'parcel'))) return false;
  const where = p.unit ? `${p.unit.property.name} ${p.unit.unitNumber}` : '';
  const text = `📦 包裹到了\n\n${p.recipient} 您好，${where ? `${where} ` : ''}有一件${describe(p)}，${tw(p.receivedAt)} 已由管理室代收。\n${p.kind === 'COLD' ? '冷藏物品請盡快領取。\n' : ''}${p.kind === 'REGISTERED' ? '領取掛號信請帶身分證件。\n' : ''}${p.note ? `備註：${p.note}\n` : ''}\n請在管理室開放時間領取，謝謝！`;
  const sent = await sendTenantMessage(p.tenantId, text).catch(() => false);
  if (sent) await prisma.parcel.update({ where: { id: p.id }, data: { notifiedAt: new Date() } });
  return sent;
}

/** 找房間目前的房客（生效中的合約） */
async function tenantOfUnit(unitId: string) {
  const c = await prisma.contract.findFirst({ where: { unitId, status: 'ACTIVE' }, include: { tenant: true }, orderBy: { startDate: 'desc' } });
  return c?.tenant ?? null;
}

const include = { unit: { include: { property: { select: { id: true, name: true } } } } } satisfies Prisma.ParcelInclude;

export async function listParcels(req: AuthRequest, res: Response) {
  const status = typeof req.query.status === 'string' && STATUSES.includes(req.query.status) ? req.query.status : undefined;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const where: Prisma.ParcelWhereInput = {
    userId: req.userId!,
    ...(status ? { status } : {}),
    ...(typeof req.query.unitId === 'string' && req.query.unitId ? { unitId: req.query.unitId } : {}),
    ...(q ? { OR: [{ recipient: { contains: q } }, { trackingNo: { contains: q } }, { carrier: { contains: q } }, { unit: { unitNumber: { contains: q } } }] } : {}),
  };
  const [list, counts] = await Promise.all([
    prisma.parcel.findMany({ where, include, orderBy: [{ receivedAt: 'desc' }], take: 300 }),
    prisma.parcel.groupBy({ by: ['status'], where: { userId: req.userId! }, _count: true }),
  ]);
  const tenants = await prisma.tenant.findMany({ where: { id: { in: list.map((p) => p.tenantId).filter(Boolean) as string[] } }, select: { id: true, name: true, phone: true, lineUserId: true } });
  res.json({
    list: list.map((p) => {
      const t = tenants.find((x) => x.id === p.tenantId);
      return { ...p, room: p.unit ? `${p.unit.property.name} ${p.unit.unitNumber}` : null, tenantName: t?.name ?? null, tenantPhone: t?.phone ?? null, lineBound: !!t?.lineUserId };
    }),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
  });
}

function clean(b: Record<string, unknown>) {
  const s = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '') || null;
  const kind = typeof b.kind === 'string' && KINDS[b.kind] ? b.kind : 'PACKAGE';
  return { recipient: s('recipient'), kind, carrier: s('carrier'), trackingNo: s('trackingNo'), note: s('note'), unitId: s('unitId') };
}

/** 登記包裹。可一次登記多件（同一房間連續到貨） */
export async function createParcel(req: AuthRequest, res: Response) {
  const items = Array.isArray(req.body?.items) ? req.body.items : [req.body ?? {}];
  if (!items.length || items.length > 50) { res.status(400).json({ error: '一次最多登記 50 件' }); return; }
  const created: string[] = [];
  const rows: Prisma.ParcelCreateManyInput[] = [];
  for (const raw of items) {
    const d = clean(raw ?? {});
    let tenantId: string | null = null;
    if (d.unitId) {
      const unit = await prisma.unit.findFirst({ where: { id: d.unitId, property: { userId: req.userId! } } });
      if (!unit) { res.status(404).json({ error: '找不到房間' }); return; }
      const t = await tenantOfUnit(unit.id);
      tenantId = t?.id ?? null;
      if (!d.recipient) d.recipient = t?.name ?? null;
    }
    if (!d.recipient) { res.status(400).json({ error: '請填收件人或選房間' }); return; }
    rows.push({ ...d, recipient: d.recipient, tenantId, userId: req.userId!, handledById: req.authUserId ?? null });
  }
  for (const r of rows) created.push((await prisma.parcel.create({ data: r })).id);
  let notified = 0;
  if (req.body?.notify !== false) for (const id of created) if (await notifyArrival(id)) notified++;
  res.status(201).json({ ids: created, notified });
}

async function own(req: AuthRequest, res: Response) {
  const p = await prisma.parcel.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!p) res.status(404).json({ error: '找不到這件包裹' });
  return p;
}

export async function updateParcel(req: AuthRequest, res: Response) {
  const p = await own(req, res); if (!p) return;
  const d = clean({ recipient: p.recipient, kind: p.kind, carrier: p.carrier, trackingNo: p.trackingNo, note: p.note, unitId: p.unitId, ...req.body });
  if (!d.recipient) { res.status(400).json({ error: '收件人不能空白' }); return; }
  let tenantId = p.tenantId;
  if (d.unitId !== p.unitId) {
    if (d.unitId && !(await prisma.unit.findFirst({ where: { id: d.unitId, property: { userId: req.userId! } } }))) { res.status(404).json({ error: '找不到房間' }); return; }
    tenantId = d.unitId ? (await tenantOfUnit(d.unitId))?.id ?? null : null;
  }
  res.json(await prisma.parcel.update({ where: { id: p.id }, data: { ...d, recipient: d.recipient, tenantId } }));
}

export async function pickupParcel(req: AuthRequest, res: Response) {
  const p = await own(req, res); if (!p) return;
  if (p.status !== 'WAITING') { res.status(400).json({ error: '這件已經處理過了' }); return; }
  const by = typeof req.body?.by === 'string' && req.body.by.trim() ? req.body.by.trim().slice(0, 40) : p.recipient;
  res.json(await prisma.parcel.update({ where: { id: p.id }, data: { status: 'PICKED_UP', pickedUpAt: new Date(), pickedUpBy: by } }));
}

export async function returnParcel(req: AuthRequest, res: Response) {
  const p = await own(req, res); if (!p) return;
  if (p.status !== 'WAITING') { res.status(400).json({ error: '這件已經處理過了' }); return; }
  const note = typeof req.body?.note === 'string' && req.body.note.trim() ? `${p.note ? `${p.note}；` : ''}退回：${req.body.note.trim()}` : p.note;
  res.json(await prisma.parcel.update({ where: { id: p.id }, data: { status: 'RETURNED', returnedAt: new Date(), note } }));
}

/** 領錯了／按錯了：改回待領取 */
export async function undoParcel(req: AuthRequest, res: Response) {
  const p = await own(req, res); if (!p) return;
  res.json(await prisma.parcel.update({ where: { id: p.id }, data: { status: 'WAITING', pickedUpAt: null, pickedUpBy: null, returnedAt: null } }));
}

export async function notifyParcel(req: AuthRequest, res: Response) {
  const p = await own(req, res); if (!p) return;
  if (!p.tenantId) { res.status(400).json({ error: '這件沒有對應房客，無法通知' }); return; }
  res.json({ sent: await notifyArrival(p.id) });
}

export async function deleteParcel(req: AuthRequest, res: Response) {
  const p = await own(req, res); if (!p) return;
  await prisma.parcel.delete({ where: { id: p.id } });
  res.json({ ok: true });
}

/** 每天 10:00：放超過 3 天還沒領的，提醒房客一次（之後每 3 天再提醒） */
export async function remindWaitingParcels() {
  const cutoff = new Date(Date.now() - 3 * 864e5);
  const list = await prisma.parcel.findMany({
    where: { status: 'WAITING', tenantId: { not: null }, receivedAt: { lt: cutoff }, OR: [{ remindedAt: null }, { remindedAt: { lt: cutoff } }] },
    include: { unit: { include: { property: true } } },
  });
  const byTenant = new Map<string, typeof list>();
  for (const p of list) byTenant.set(p.tenantId!, [...(byTenant.get(p.tenantId!) ?? []), p]);
  let sent = 0;
  for (const [tenantId, ps] of byTenant) {
    if (!(await isOn(ps[0].userId, 'parcel'))) continue;
    const lines = ps.map((p) => `・${describe(p)}，${tw(p.receivedAt)} 到`).join('\n');
    const ok = await sendTenantMessage(tenantId, `📦 包裹還沒領取\n\n管理室還有您 ${ps.length} 件代收物品：\n${lines}\n\n請盡快領取，謝謝！`).catch(() => false);
    if (ok) { sent++; await prisma.parcel.updateMany({ where: { id: { in: ps.map((p) => p.id) } }, data: { remindedAt: new Date() } }); }
  }
  return { parcelReminders: sent };
}
