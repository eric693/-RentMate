// 任務管理：待辦任務、指派、週期任務（完成後自動排下一次），
// 加上報修、續約、到期帳單等系統待辦，彙整成一張待辦清單。
import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { isOn } from '../services/automation';
import { sendLandlordMessage } from '../services/lineService';

export const REPEATS: Record<string, string> = { NONE: '不重複', DAILY: '每天', WEEKLY: '每週', MONTHLY: '每月', QUARTERLY: '每季', YEARLY: '每年' };
const PRIORITIES = ['NORMAL', 'HIGH'];

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** 台北今天（UTC 00:00 表示） */
export function todayTaipei(now = new Date()) {
  const t = new Date(now.getTime() + 8 * 3600e3);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
}
function parseDay(v: unknown): Date | null {
  const s = String(v ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(d.getTime()) || ymd(d) !== s ? null : d;
}

/** 下一次的到期日。每月／每季／每年以 anchorDay（原本是幾號）為準，月底不足時取月底 */
export function nextDue(due: Date, repeat: string, every: number, anchorDay?: number): Date | null {
  const n = Math.max(1, every || 1);
  if (repeat === 'DAILY') return new Date(due.getTime() + n * 86400e3);
  if (repeat === 'WEEKLY') return new Date(due.getTime() + n * 7 * 86400e3);
  const months = repeat === 'MONTHLY' ? n : repeat === 'QUARTERLY' ? 3 * n : repeat === 'YEARLY' ? 12 * n : 0;
  if (!months) return null;
  const day = anchorDay ?? due.getUTCDate();
  const y = due.getUTCFullYear(); const m = due.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}

async function teamIds(ownerId: string) {
  const staff = await prisma.user.findMany({ where: { ownerId }, select: { id: true } });
  return new Set([ownerId, ...staff.map((s) => s.id)]);
}

async function clean(req: AuthRequest, body: any, cur?: { title: string; dueDate: Date }) {
  const title = body.title !== undefined ? String(body.title).trim().slice(0, 100) : cur?.title ?? '';
  if (!title) return { error: '請填寫任務名稱' };
  const dueDate = body.dueDate !== undefined ? parseDay(body.dueDate) : cur?.dueDate ?? null;
  if (!dueDate) return { error: '請選擇到期日' };
  const data: Record<string, unknown> = { title, dueDate };
  if (body.notes !== undefined) data.notes = String(body.notes ?? '').trim().slice(0, 2000) || null;
  if (body.priority !== undefined) {
    if (!PRIORITIES.includes(body.priority)) return { error: '優先順序不正確' };
    data.priority = body.priority;
  }
  if (body.repeat !== undefined) {
    if (!REPEATS[body.repeat]) return { error: '重複週期不正確' };
    data.repeat = body.repeat;
  }
  if (body.repeatEvery !== undefined) {
    const n = Number(body.repeatEvery);
    if (!Number.isInteger(n) || n < 1 || n > 24) return { error: '重複間隔要是 1～24' };
    data.repeatEvery = n;
  }
  if (body.repeatUntil !== undefined) {
    if (body.repeatUntil === null || body.repeatUntil === '') data.repeatUntil = null;
    else {
      const u = parseDay(body.repeatUntil);
      if (!u) return { error: '重複結束日不正確' };
      if (u < dueDate) return { error: '重複結束日要在到期日之後' };
      data.repeatUntil = u;
    }
  }
  if (body.assigneeId !== undefined) {
    if (!body.assigneeId) data.assigneeId = null;
    else {
      if (!(await teamIds(req.userId!)).has(String(body.assigneeId))) return { error: '找不到這位負責人' };
      data.assigneeId = String(body.assigneeId);
    }
  }
  if (body.unitId !== undefined || body.propertyId !== undefined) {
    if (body.unitId) {
      const u = await prisma.unit.findFirst({ where: { id: String(body.unitId), property: { userId: req.userId! } } });
      if (!u) return { error: '找不到房間' };
      data.unitId = u.id; data.propertyId = u.propertyId;
    } else if (body.propertyId) {
      const p = await prisma.property.findFirst({ where: { id: String(body.propertyId), userId: req.userId! } });
      if (!p) return { error: '找不到物業' };
      data.propertyId = p.id; data.unitId = null;
    } else {
      // 限定物件的員工不能建立不屬於任何物件的任務以外的東西；沒指定物件的任務大家都看得到
      data.propertyId = null; data.unitId = null;
    }
  }
  return { data };
}

async function decorate(ownerId: string, tasks: Awaited<ReturnType<typeof prisma.task.findMany>>) {
  const pIds = [...new Set(tasks.map((t) => t.propertyId).filter(Boolean))] as string[];
  const uIds = [...new Set(tasks.map((t) => t.unitId).filter(Boolean))] as string[];
  const people = await prisma.user.findMany({ where: { OR: [{ id: ownerId }, { ownerId }] }, select: { id: true, name: true } });
  const props = new Map((await prisma.property.findMany({ where: { id: { in: pIds } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const units = new Map((await prisma.unit.findMany({ where: { id: { in: uIds } }, select: { id: true, unitNumber: true } })).map((u) => [u.id, u.unitNumber]));
  const names = new Map(people.map((p) => [p.id, p.name]));
  const today = todayTaipei();
  return tasks.map((t) => ({
    ...t,
    dueDate: ymd(t.dueDate),
    repeatUntil: t.repeatUntil ? ymd(t.repeatUntil) : null,
    propertyName: t.propertyId ? props.get(t.propertyId) ?? null : null,
    unitNumber: t.unitId ? units.get(t.unitId) ?? null : null,
    assigneeName: t.assigneeId ? names.get(t.assigneeId) ?? null : null,
    doneByName: t.doneBy ? names.get(t.doneBy) ?? null : null,
    overdue: t.status === 'OPEN' && t.dueDate < today,
  }));
}

/** GET /tasks?status=OPEN|DONE&assignee=me|<id>&propertyId= */
export async function listTasks(req: AuthRequest, res: Response) {
  const status = req.query.status === 'DONE' ? 'DONE' : 'OPEN';
  const where: Record<string, unknown> = { userId: req.userId!, status };
  if (req.query.assignee === 'me') where.assigneeId = req.authUserId;
  else if (req.query.assignee === 'none') where.assigneeId = null;
  else if (req.query.assignee) where.assigneeId = String(req.query.assignee);
  if (req.query.propertyId) where.propertyId = String(req.query.propertyId);
  const tasks = await prisma.task.findMany({
    where,
    orderBy: status === 'OPEN' ? [{ dueDate: 'asc' }, { priority: 'desc' }, { createdAt: 'asc' }] : [{ doneAt: 'desc' }],
    take: status === 'DONE' ? 200 : 1000,
  });
  res.json(await decorate(req.userId!, tasks));
}

/** 指派對象：自己與團隊成員 */
export async function taskPeople(req: AuthRequest, res: Response) {
  const people = await prisma.user.findMany({ where: { OR: [{ id: req.userId! }, { ownerId: req.userId!, active: true }] }, select: { id: true, name: true, role: true } });
  res.json(people.map((p) => ({ ...p, me: p.id === req.authUserId })));
}

export async function createTask(req: AuthRequest, res: Response) {
  const r = await clean(req, req.body ?? {});
  if ('error' in r) { res.status(400).json({ error: r.error }); return; }
  if (req.propertyIds?.length && !r.data.propertyId) { res.status(400).json({ error: '請選擇物業' }); return; }
  const t = await prisma.task.create({ data: { ...(r.data as any), userId: req.userId!, createdBy: req.authUserId } });
  res.status(201).json((await decorate(req.userId!, [t]))[0]);
}

export async function updateTask(req: AuthRequest, res: Response) {
  const cur = await prisma.task.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!cur) { res.status(404).json({ error: '找不到任務' }); return; }
  const r = await clean(req, req.body ?? {}, cur);
  if ('error' in r) { res.status(400).json({ error: r.error }); return; }
  const changedDue = ymd(r.data.dueDate as Date) !== ymd(cur.dueDate);
  const t = await prisma.task.update({ where: { id: cur.id }, data: { ...(r.data as any), ...(changedDue ? { remindedAt: null } : {}) } });
  res.json((await decorate(req.userId!, [t]))[0]);
}

/** 完成：週期任務自動排下一次 */
export async function completeTask(req: AuthRequest, res: Response) {
  const cur = await prisma.task.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!cur) { res.status(404).json({ error: '找不到任務' }); return; }
  const done = await prisma.task.updateMany({ where: { id: cur.id, status: 'OPEN' }, data: { status: 'DONE', doneAt: new Date(), doneBy: req.authUserId } });
  if (!done.count) { res.status(400).json({ error: '這個任務已經完成了' }); return; }
  let next = null;
  if (cur.repeat !== 'NONE') {
    const seriesId = cur.seriesId ?? cur.id;
    if (!cur.seriesId) await prisma.task.update({ where: { id: cur.id }, data: { seriesId } });
    const first = await prisma.task.findFirst({ where: { OR: [{ id: seriesId }, { seriesId }] }, orderBy: { dueDate: 'asc' } });
    const due = nextDue(cur.dueDate, cur.repeat, cur.repeatEvery, (first ?? cur).dueDate.getUTCDate());
    if (due && (!cur.repeatUntil || due <= cur.repeatUntil)) {
      const exists = await prisma.task.findFirst({ where: { seriesId, dueDate: due, status: { not: 'CANCELLED' } } });
      next = exists ?? await prisma.task.create({
        data: {
          userId: cur.userId, createdBy: cur.createdBy, assigneeId: cur.assigneeId, title: cur.title, notes: cur.notes,
          propertyId: cur.propertyId, unitId: cur.unitId, dueDate: due, priority: cur.priority,
          repeat: cur.repeat, repeatEvery: cur.repeatEvery, repeatUntil: cur.repeatUntil, seriesId,
        },
      });
    }
  }
  const t = await prisma.task.findUniqueOrThrow({ where: { id: cur.id } });
  res.json({ task: (await decorate(req.userId!, [t]))[0], next: next ? (await decorate(req.userId!, [next]))[0] : null });
}

/** 改回未完成：週期任務剛排出、還沒動過的下一次一併拿掉 */
export async function reopenTask(req: AuthRequest, res: Response) {
  const cur = await prisma.task.findFirst({ where: { id: req.params.id, userId: req.userId!, status: 'DONE' } });
  if (!cur) { res.status(404).json({ error: '找不到已完成的任務' }); return; }
  let removed = 0;
  if (cur.repeat !== 'NONE' && cur.seriesId) {
    const first = await prisma.task.findFirst({ where: { OR: [{ id: cur.seriesId }, { seriesId: cur.seriesId }] }, orderBy: { dueDate: 'asc' } });
    const due = nextDue(cur.dueDate, cur.repeat, cur.repeatEvery, (first ?? cur).dueDate.getUTCDate());
    if (due) removed = (await prisma.task.deleteMany({ where: { seriesId: cur.seriesId, dueDate: due, status: 'OPEN', id: { not: cur.id } } })).count;
  }
  const t = await prisma.task.update({ where: { id: cur.id }, data: { status: 'OPEN', doneAt: null, doneBy: null } });
  res.json({ task: (await decorate(req.userId!, [t]))[0], removedNext: removed });
}

/** 刪除；?series=1 連同之後還沒完成的週期任務一起刪 */
export async function deleteTask(req: AuthRequest, res: Response) {
  const cur = await prisma.task.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!cur) { res.status(404).json({ error: '找不到任務' }); return; }
  let n = (await prisma.task.deleteMany({ where: { id: cur.id } })).count;
  const seriesId = cur.seriesId ?? cur.id;
  if (req.query.series === '1') {
    n += (await prisma.task.deleteMany({ where: { userId: req.userId!, OR: [{ seriesId }, { id: seriesId }], status: 'OPEN', dueDate: { gte: cur.dueDate } } })).count;
  }
  res.json({ deleted: n });
}

/** 待辦清單：自己的任務＋系統待辦（報修、續約、逾期帳單、待確認轉帳） */
export async function taskBoard(req: AuthRequest, res: Response) {
  const uid = req.userId!;
  const today = todayTaipei();
  const in60 = new Date(today.getTime() + 60 * 86400e3);
  const [tasks, repairs, renewals, overdue, transfers] = await Promise.all([
    prisma.task.findMany({ where: { userId: uid, status: 'OPEN' }, orderBy: [{ dueDate: 'asc' }, { priority: 'desc' }] }),
    prisma.maintenanceRequest.findMany({
      where: { unit: { property: { userId: uid } }, status: { in: ['PENDING', 'IN_PROGRESS'] } },
      include: { unit: { include: { property: true } } }, orderBy: { reportedAt: 'asc' }, take: 100,
    }),
    prisma.contract.findMany({
      where: { unit: { property: { userId: uid } }, status: 'ACTIVE', openEnded: false, terminatedAt: null, endDate: { gte: today, lte: in60 }, renewal: null, OR: [{ renewalStatus: null }, { renewalStatus: { not: 'DECLINED' } }] },
      include: { tenant: true, unit: { include: { property: true } } }, orderBy: { endDate: 'asc' }, take: 100,
    }),
    prisma.rentRecord.count({ where: { contract: { unit: { property: { userId: uid } } }, status: 'OVERDUE' } }),
    prisma.transferReport.count({ where: { tenant: { userId: uid }, status: 'PENDING' } }),
  ]);
  const days = (d: Date) => Math.round((d.getTime() - today.getTime()) / 86400e3);
  res.json({
    today: ymd(today),
    tasks: await decorate(uid, tasks),
    system: [
      ...repairs.map((m) => ({
        kind: 'REPAIR', id: m.id, title: `報修：${m.title}`, sub: `${m.unit.property.name} ${m.unit.unitNumber}・${m.status === 'PENDING' ? '待處理' : '處理中'}`,
        date: ymd(m.reportedAt), to: '/maintenance', urgent: m.priority === 'HIGH',
      })),
      ...renewals.map((c) => ({
        kind: 'RENEWAL', id: c.id, title: `續約：${c.tenant.name}`, sub: `${c.unit.property.name} ${c.unit.unitNumber}・${days(c.endDate)} 天後到期`,
        date: ymd(c.endDate), to: '/contracts', urgent: days(c.endDate) <= 14,
      })),
      ...(overdue ? [{ kind: 'OVERDUE', id: 'overdue', title: `逾期帳單 ${overdue} 筆`, sub: '到收款工作台催繳或入帳', date: ymd(today), to: '/finance/workbench', urgent: true }] : []),
      ...(transfers ? [{ kind: 'TRANSFER', id: 'transfer', title: `待確認的轉帳回報 ${transfers} 筆`, sub: '對過存摺後確認入帳', date: ymd(today), to: '/finance/transfers', urgent: false }] : []),
    ],
  });
}

/** 每天早上：今天到期與逾期的任務傳給負責人（沒指派的傳給房東） */
export async function sendTaskDigests(now = new Date()) {
  const today = todayTaipei(now);
  const tasks = await prisma.task.findMany({ where: { status: 'OPEN', dueDate: { lte: today } }, orderBy: [{ dueDate: 'asc' }, { priority: 'desc' }] });
  const byOwner = new Map<string, typeof tasks>();
  for (const t of tasks) byOwner.set(t.userId, [...(byOwner.get(t.userId) ?? []), t]);
  let sent = 0;
  for (const [ownerId, list] of byOwner) {
    if (!(await isOn(ownerId, 'taskDigest'))) continue;
    const byPerson = new Map<string, typeof list>();
    for (const t of list) { const who = t.assigneeId ?? ownerId; byPerson.set(who, [...(byPerson.get(who) ?? []), t]); }
    const base = process.env.APP_URL ?? '';
    for (const [who, items] of byPerson) {
      const lines = items.slice(0, 15).map((t) => `${t.dueDate < today ? `⚠️ 逾期 ${Math.round((today.getTime() - t.dueDate.getTime()) / 86400e3)} 天` : '📌 今天'}　${t.priority === 'HIGH' ? '【急】' : ''}${t.title}`);
      const text = ['📋 今日待辦', '', ...lines, ...(items.length > 15 ? [`…還有 ${items.length - 15} 項`] : []), '', `到任務管理查看與完成：\n${base}/tasks`].join('\n');
      if (await sendLandlordMessage(who, text)) sent++;
    }
    await prisma.task.updateMany({ where: { id: { in: list.map((t) => t.id) } }, data: { remindedAt: new Date() } });
  }
  return { tasks: tasks.length, sent };
}

export const _test = { nextDue, parseDay, pad };
