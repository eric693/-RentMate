import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { AUTOMATIONS, GUIDE_TEMPLATES, cleanGuide, getAutomation, invalidateAutomation } from '../services/automation';

// ── LINE 自動通知設定 ─────────────────────────────────────────
export async function getAutomationSettings(req: AuthRequest, res: Response) {
  const cfg = await getAutomation(req.userId!);
  res.json({
    items: AUTOMATIONS.map((a) => ({ key: a.key, group: a.group, label: a.label, desc: a.desc, to: a.to, on: cfg.flags[a.key] })),
    meterPrice: cfg.meterPrice,
    meterDay: cfg.meterDay,
    moveInGuide: cfg.moveInGuide,
    moveOutGuide: cfg.moveOutGuide,
    templates: GUIDE_TEMPLATES,
  });
}

export async function saveAutomationSettings(req: AuthRequest, res: Response) {
  if (req.role === 'STAFF') { res.status(403).json({ error: '只有管理員可以修改自動通知設定' }); return; }
  const b = req.body ?? {};
  const cur = await getAutomation(req.userId!);
  const flags = { ...cur.flags };
  if (b.flags && typeof b.flags === 'object') {
    for (const a of AUTOMATIONS) if (typeof b.flags[a.key] === 'boolean') flags[a.key] = b.flags[a.key];
  }
  let meterPrice = cur.meterPrice;
  if (b.meterPrice !== undefined) {
    meterPrice = b.meterPrice === null || b.meterPrice === '' ? null : Number(b.meterPrice);
    if (meterPrice != null && !(meterPrice > 0 && meterPrice < 100)) { res.status(400).json({ error: '每度電價需介於 0～100 元' }); return; }
  }
  let meterDay = cur.meterDay;
  if (b.meterDay !== undefined) {
    meterDay = Number(b.meterDay);
    if (!Number.isInteger(meterDay) || meterDay < 1 || meterDay > 31) { res.status(400).json({ error: '抄表日需為 1～31' }); return; }
  }
  if (flags.meter && meterPrice == null) { res.status(400).json({ error: '開啟抄表前請先填每度電價' }); return; }
  const moveInGuide = b.moveInGuide !== undefined ? cleanGuide(b.moveInGuide) : cur.moveInGuide;
  const moveOutGuide = b.moveOutGuide !== undefined ? cleanGuide(b.moveOutGuide) : cur.moveOutGuide;
  const data = { flags, meterPrice, meterDay, moveInGuide: moveInGuide as any, moveOutGuide: moveOutGuide as any };
  await prisma.automationSetting.upsert({ where: { userId: req.userId! }, create: { userId: req.userId!, ...data }, update: data });
  invalidateAutomation(req.userId!);
  await getAutomationSettings(req, res);
}

/** 立即傳一份給自己看（月結報表、本週摘要） */
export async function previewReport(req: AuthRequest, res: Response) {
  const rp = await import('../services/lineReports');
  const { sendLandlordMessages } = await import('../services/lineService');
  const kind = String(req.body?.kind ?? '');
  let f: { message: any; text: string } | null = null;
  if (kind === 'monthlyReport') f = rp.monthlyReportFlex(await rp.monthlyReportFor(req.userId!));
  else if (kind === 'weeklyAgenda') f = rp.weeklyAgendaFlex(await rp.weeklyAgendaFor(req.userId!));
  else { res.status(400).json({ error: '不支援的報表' }); return; }
  if (!f) { res.json({ sent: false, message: '本週沒有任何行程或待處理事項，不會發送' }); return; }
  const sent = await sendLandlordMessages(req.userId!, [f.message], f.text);
  res.json({ sent, message: sent ? '已傳到您的 LINE' : '傳送失敗：請先在「帳號設定」綁定您的 LINE' });
}

// ── 抄表紀錄 ─────────────────────────────────────────────────
export async function listMeterReadings(req: AuthRequest, res: Response) {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const rows = await prisma.meterReading.findMany({
    where: { userId: req.userId!, ...(status ? { status } : {}) },
    include: { unit: { include: { property: true } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const tenants = await prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true } });
  const name = new Map(tenants.map((t) => [t.id, t.name]));
  const units = await prisma.unit.findMany({
    where: { property: { userId: req.userId! }, prepaidEnabled: false, contracts: { some: { status: 'ACTIVE' } } },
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
export async function createMeterReading(req: AuthRequest, res: Response) {
  const m = await import('../services/meterService');
  const unitId = String(req.body?.unitId ?? '');
  const reading = m.parseReading(String(req.body?.reading ?? ''));
  if (reading == null) { res.status(400).json({ error: '請輸入正確的度數' }); return; }
  const c = await prisma.contract.findFirst({ where: { unitId, status: 'ACTIVE', unit: { property: { userId: req.userId! } } }, include: { unit: true } });
  if (!c) { res.status(400).json({ error: '這間房目前沒有進行中的合約' }); return; }
  if (c.unit.meterLastReading != null && reading < Number(c.unit.meterLastReading)) { res.status(400).json({ error: `度數不能小於上次（${Number(c.unit.meterLastReading)}）` }); return; }
  const r = await m.submitReading({ ownerId: req.userId!, contractId: c.id, reading, photo: null, period: m.periodOf(), notify: false });
  res.status(201).json(r);
}

export async function updateMeterReading(req: AuthRequest, res: Response) {
  const m = await import('../services/meterService');
  const reading = m.parseReading(String(req.body?.reading ?? ''));
  if (reading == null) { res.status(400).json({ error: '請輸入正確的度數' }); return; }
  const r = await m.fixReading(req.userId!, req.params.id, reading);
  if (!r.ok) { res.status(400).json({ error: r.error }); return; }
  res.json({ ok: true });
}

export async function confirmMeterReading(req: AuthRequest, res: Response) {
  const m = await import('../services/meterService');
  const r = await m.confirmReading(req.userId!, req.params.id);
  if (!r.ok) { res.status(400).json({ error: r.error }); return; }
  res.json(r);
}

export async function rejectMeterReading(req: AuthRequest, res: Response) {
  const m = await import('../services/meterService');
  if (!(await m.rejectReading(req.userId!, req.params.id))) { res.status(404).json({ error: '找不到待確認的抄表' }); return; }
  res.json({ ok: true });
}
