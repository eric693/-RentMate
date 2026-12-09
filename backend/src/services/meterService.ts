import * as line from '@line/bot-sdk';
import { prisma } from '../app';
import { Channel, channelFor, reply, replyText, sendLandlordMessages, sendTenantMessages } from './lineService';
import { card, flex, row, txt, pbButton, uriButton } from './lineFlex';
import { getSession, setSession, clearSession, landlordOf } from './lineAutomation';
import { getAutomation, isOn } from './automation';
import { rentDueDate } from '../utils/dates';
import { billFor, periodContaining } from './rentService';

// 抄表自動化
// 每月（房東設定的日期）請租客在 LINE 拍電表、回報度數 → 房東在 LINE 或後台確認
// → 用量 × 電價 = 電費，併入下個月的租金單（帳單、轉帳回報、虛擬帳號銷帳都照常運作）
// 第一次回報只當起始度數，不計費。

type Msg = line.messagingApi.Message;
const APP = () => process.env.APP_URL ?? '';
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const TZ = 'Asia/Taipei';
const taipei = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); // YYYY-MM-DD
export const periodOf = (d = new Date()) => taipei(d).slice(0, 7);
const num = (v: unknown) => (v == null ? null : Number(v));

/** 夏月：6～9 月（台電夏月電價期間） */
export const isSummer = (period: string) => { const m = Number(period.slice(5, 7)); return m >= 6 && m <= 9; };

/** 這間房這一期的每度電價：物業有設就用物業的（夏月／非夏月），否則用系統抄表電價 */
export async function priceFor(unitId: string, period: string, fallback: number | null): Promise<number | null> {
  const u = await prisma.unit.findUnique({ where: { id: unitId }, select: { property: { select: { elecRate: true, elecSummerRate: true } } } });
  const base = num(u?.property.elecRate);
  const summer = num(u?.property.elecSummerRate);
  if (isSummer(period) && summer != null) return summer;
  if (base != null) return base;
  return fallback;
}
const kwhStr = (n: number) => `${Math.round(n * 10) / 10} 度`;

/** 解析租客輸入的度數：「12345」「12,345.6 度」 */
export function parseReading(text: string): number | null {
  const m = /^\s*([\d,]+(?:\.\d)?)\s*(度|kwh)?\s*$/i.exec(text);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(v) && v >= 0 && v < 10_000_000 ? v : null;
}

// ── 租客端 ───────────────────────────────────────────────────
function askCard(room: string, last: number | null): Msg {
  return {
    ...flex('⚡ 請回報電表度數', card({
      title: '⚡ 本月抄表',
      subtitle: room,
      tone: 'info',
      body: [
        txt('請拍一張電表照片，再輸入電表上的度數（只要數字）。房東確認後會把電費併入下期帳單。', { color: '#1F2937' }),
        ...(last != null ? [row('上次度數', kwhStr(last))] : []),
        txt('例：12345', { size: 'xs', color: '#9CA3AF', margin: 'md' }),
      ],
    })),
    quickReply: { items: [
      { type: 'action', action: { type: 'camera', label: '拍電表' } },
      { type: 'action', action: { type: 'cameraRoll', label: '選照片' } },
    ] },
  } as Msg;
}

/** 開始抄表對話（排程或租客傳「抄表」） */
export async function startMeterSession(ch: Channel, lineUserId: string, contractId: string): Promise<Msg | null> {
  const c = await prisma.contract.findUnique({ where: { id: contractId }, include: { unit: { include: { property: true } } } });
  if (!c || c.unit.prepaidEnabled) return null;
  await setSession(ch, lineUserId, 'METER', { contractId, unitId: c.unitId, period: periodOf(), photo: null }, 5 * 24 * 60);
  return askCard(`${c.unit.property.name} ${c.unit.unitNumber}`, num(c.unit.meterLastReading));
}

/** 租客在抄表對話中傳照片 */
export async function meterImage(ch: Channel, uid: string, dataUrl: string, token: string): Promise<boolean> {
  const s = await getSession(ch, uid);
  if (s?.state !== 'METER') return false;
  const { saveBase64Image } = await import('./uploadService');
  const saved = saveBase64Image(dataUrl, 'meters');
  await setSession(ch, uid, 'METER', { ...s.data, photo: saved ?? s.data.photo }, 5 * 24 * 60);
  await replyText(ch, token, '📷 已收到電表照片\n\n請輸入電表上的度數（只要數字，例：12345）。');
  return true;
}

/** 租客在抄表對話中輸入度數 */
export async function meterText(ch: Channel, uid: string, text: string, token: string): Promise<boolean> {
  const s = await getSession(ch, uid);
  if (s?.state !== 'METER') return false;
  if (/^(取消|算了)$/.test(text)) {
    await clearSession(ch, uid);
    await replyText(ch, token, '已取消抄表，之後可以傳「抄表」重新回報。');
    return true;
  }
  const v = parseReading(text);
  if (v == null) {
    // 不是數字：可能是在問別的事 → 不攔截，但提醒一次
    if (/^\d/.test(text)) {
      await replyText(ch, token, '請只輸入電表上的數字，例：12345');
      return true;
    }
    return false;
  }
  const c = await prisma.contract.findUnique({ where: { id: s.data.contractId }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!c || c.tenant.lineUserId !== uid) {
    await clearSession(ch, uid);
    return false;
  }
  const prev = num(c.unit.meterLastReading);
  if (prev != null && v < prev) {
    await replyText(ch, token, `⚠️ 這個度數比上次（${kwhStr(prev)}）還小\n\n請再確認一次電表上的數字。`);
    return true;
  }
  const r = await submitReading({ ownerId: c.unit.property.userId, contractId: c.id, reading: v, photo: s.data.photo ?? null, period: s.data.period ?? periodOf() });
  await clearSession(ch, uid);
  await reply(ch, token, [flex('✅ 已送出抄表', card({
    title: '✅ 已送出抄表',
    subtitle: `${c.unit.property.name} ${c.unit.unitNumber}`,
    tone: 'success',
    body: [
      row('本次度數', kwhStr(v), { bold: true }),
      ...(r.kwh != null ? [row('本期用電', kwhStr(r.kwh)), row('預估電費', NT(r.amount ?? 0))] : [txt('第一次回報，作為起始度數，本期不計費。', { size: 'xs', color: '#6B7280', margin: 'md' })]),
      txt('房東確認後會通知您，電費併入下期帳單。', { size: 'xs', color: '#6B7280', margin: 'md' }),
    ],
  }))], `✅ 已送出抄表：${v} 度`);
  return true;
}

/** 建立（或更新同期待確認的）抄表紀錄，並通知房東 */
export async function submitReading(o: { ownerId: string; contractId: string; reading: number; photo: string | null; period: string; notify?: boolean }) {
  const c = await prisma.contract.findUniqueOrThrow({ where: { id: o.contractId }, include: { unit: true } });
  const cfg = await getAutomation(o.ownerId);
  const prev = num(c.unit.meterLastReading);
  const kwh = prev != null ? Math.round((o.reading - prev) * 10) / 10 : null;
  const price = await priceFor(c.unitId, o.period, cfg.meterPrice);
  const amount = kwh != null && price != null ? Math.round(kwh * price) : null;
  const pending = await prisma.meterReading.findFirst({ where: { unitId: c.unitId, period: o.period, status: 'PENDING' } });
  const data = { reading: o.reading, prevReading: prev, kwh, unitPrice: price, amount, photo: o.photo ?? pending?.photo ?? null };
  const r = pending
    ? await prisma.meterReading.update({ where: { id: pending.id }, data })
    : await prisma.meterReading.create({ data: { ...data, userId: o.ownerId, unitId: c.unitId, contractId: c.id, tenantId: c.tenantId, period: o.period } });
  if (o.notify !== false) await notifyLandlordMeter(r.id);
  return { id: r.id, kwh, amount };
}

// ── 房東端 ───────────────────────────────────────────────────
function meterCard(r: Awaited<ReturnType<typeof loadReading>>) {
  const room = `${r!.unit.property.name} ${r!.unit.unitNumber}`;
  const kwh = num(r!.kwh);
  return flex(`⚡ 抄表待確認：${room} ${num(r!.reading)} 度`, card({
    title: '⚡ 抄表待確認',
    subtitle: `${room}・${r!.tenantName}`,
    tone: 'warning',
    body: [
      row('期別', r!.period),
      row('本次度數', kwhStr(num(r!.reading)!), { bold: true }),
      ...(r!.prevReading != null ? [row('上次度數', kwhStr(num(r!.prevReading)!))] : []),
      ...(kwh != null
        ? [row('用電', kwhStr(kwh)), row('電價', r!.unitPrice != null ? `${NT(num(r!.unitPrice)!)}／度` : '未設定'), row('電費', NT(num(r!.amount) ?? 0), { bold: true, big: true })]
        : [txt('第一次回報，確認後作為起始度數，不計費。', { size: 'xs', color: '#6B7280', margin: 'md' })]),
      ...(kwh != null ? [txt('確認後併入下個月租金單並通知租客。', { size: 'xs', color: '#6B7280', margin: 'md' })] : []),
    ],
    buttons: [
      pbButton('確認', `act=mtr_ok&id=${r!.id}`, true, '確認抄表'),
      pbButton('度數不對，我來改', `act=mtr_fix&id=${r!.id}`, false, '度數不對'),
      ...(r!.photo ? [uriButton('看電表照片', `${APP()}/api${r!.photo}`, false)] : []),
    ],
  }));
}

async function loadReading(id: string, ownerId?: string) {
  const r = await prisma.meterReading.findFirst({ where: { id, ...(ownerId ? { userId: ownerId } : {}) }, include: { unit: { include: { property: true } } } });
  if (!r) return null;
  const t = await prisma.tenant.findUnique({ where: { id: r.tenantId }, select: { name: true } });
  return { ...r, tenantName: t?.name ?? '' };
}

export async function notifyLandlordMeter(id: string) {
  const r = await loadReading(id);
  if (!r) return false;
  const text = `⚡ 抄表待確認\n\n${r.unit.property.name} ${r.unit.unitNumber} ${r.tenantName}\n本次度數：${num(r.reading)}\n用電：${r.kwh != null ? kwhStr(num(r.kwh)!) : '（起始度數）'}\n電費：${r.amount != null ? NT(num(r.amount)!) : '—'}\n\n${APP()}/finance/meters`;
  return sendLandlordMessages(r.userId, [meterCard(r)], text);
}

/** 確認抄表：更新起始度數；有用量時把電費併入下個月租金單 */
export async function confirmReading(ownerId: string, id: string): Promise<{ ok: true; amount: number; month: string | null; tenantNotified: boolean } | { ok: false; error: string }> {
  const r = await prisma.meterReading.findFirst({ where: { id, userId: ownerId }, include: { unit: true } });
  if (!r) return { ok: false, error: '找不到這筆抄表' };
  if (r.status !== 'PENDING') return { ok: false, error: '這筆抄表已經處理過了' };
  const c = await prisma.contract.findUnique({ where: { id: r.contractId }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!c) return { ok: false, error: '找不到合約' };
  const amount = num(r.amount) ?? 0;
  let recordId: string | null = null;
  let month: string | null = null;
  if (r.kwh != null && amount > 0) {
    // 併入下個月的租金單
    const [y0, m0] = r.period.split('-').map(Number);
    const y = m0 === 12 ? y0 + 1 : y0;
    const m = m0 === 12 ? 1 : m0 + 1;
    month = `${y}/${String(m).padStart(2, '0')}`;
    const note = `電費 ${r.period}：${kwhStr(num(r.kwh)!)} × ${NT(num(r.unitPrice) ?? 0)} = ${NT(amount)}`;
    // 已續約 → 下個月的帳單在新約上；合約在那個月已經結束 → 只開電費，不多收一個月租金
    const renewal = await prisma.contract.findUnique({ where: { renewedFromId: c.id } });
    const covers = (k: { startDate: Date; endDate: Date }) => {
      const first = new Date(y, m - 1, 1);
      return first >= new Date(k.startDate.getFullYear(), k.startDate.getMonth(), 1) && first <= k.endDate;
    };
    const target = renewal && covers(renewal) ? renewal : c;
    const existing = await prisma.rentRecord.findUnique({ where: { contractId_year_month: { contractId: target.id, year: y, month: m } } });
    const per = periodContaining(target, y, m);
    const rentHere = covers(target) && (!per || (per.year === y && per.month === m));
    if (existing) {
      const newAmount = Number(existing.amount) + amount;
      const paid = Number(existing.paidAmount ?? 0);
      const rec = await prisma.rentRecord.update({
        where: { id: existing.id },
        data: {
          amount: newAmount,
          notes: [existing.notes, note].filter(Boolean).join('\n'),
          ...(existing.status === 'PAID' && paid < newAmount ? { status: 'PARTIAL' } : {}),
        },
      });
      recordId = rec.id;
    } else {
      const rec = await prisma.rentRecord.create({
        data: {
          contractId: target.id, year: y, month: m, dueDate: rentDueDate(y, m, target.rentDueDay),
          ...(rentHere && per
            ? { amount: billFor(target, per.months, per).amount + amount, items: billFor(target, per.months, per).items as any, months: per.months }
            : { amount, items: [] }),
          status: 'PENDING', notes: rentHere ? note : `${note}（只收電費）`,
        },
      });
      recordId = rec.id;
    }
  }
  await prisma.$transaction([
    prisma.meterReading.update({ where: { id: r.id }, data: { status: 'CONFIRMED', confirmedAt: new Date(), rentRecordId: recordId } }),
    prisma.unit.update({ where: { id: r.unitId }, data: { meterLastReading: r.reading } }),
  ]);
  let tenantNotified = false;
  if (await isOn(ownerId, 'meter')) {
    const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
    const text = amount > 0
      ? `⚡ 本期電費\n\n${room}\n用電：${kwhStr(num(r.kwh)!)}\n電價：${NT(num(r.unitPrice) ?? 0)}／度\n電費：${NT(amount)}\n\n已併入 ${month} 帳單。`
      : `⚡ 抄表完成\n\n${room}\n度數：${kwhStr(num(r.reading)!)}（起始度數）\n\n下個月起依用量計算電費。`;
    tenantNotified = await sendTenantMessages(c.tenantId, [flex(amount > 0 ? `⚡ 本期電費 ${NT(amount)}` : '⚡ 抄表完成', card({
      title: amount > 0 ? '⚡ 本期電費' : '⚡ 抄表完成',
      subtitle: room,
      tone: 'info',
      body: amount > 0
        ? [row('用電', `${kwhStr(num(r.prevReading)!)} → ${kwhStr(num(r.reading)!)}`), row('用量', kwhStr(num(r.kwh)!)), row('電價', `${NT(num(r.unitPrice) ?? 0)}／度`), row('電費', NT(amount), { bold: true, big: true }), txt(`已併入 ${month} 帳單，繳租時一起繳即可。`, { size: 'xs', color: '#6B7280', margin: 'md' })]
        : [row('度數', kwhStr(num(r.reading)!)), txt('這次作為起始度數，下個月起依用量計算電費。', { size: 'xs', color: '#6B7280', margin: 'md' })],
      buttons: amount > 0 ? [pbButton('查詢帳單', 'act=menu&k=bill', false, '查帳單')] : [],
    }))], text);
  }
  return { ok: true, amount, month, tenantNotified };
}

export async function rejectReading(ownerId: string, id: string) {
  const r = await prisma.meterReading.updateMany({ where: { id, userId: ownerId, status: 'PENDING' }, data: { status: 'REJECTED' } });
  return r.count > 0;
}

/** 修改待確認的度數（房東） */
export async function fixReading(ownerId: string, id: string, reading: number) {
  const r = await prisma.meterReading.findFirst({ where: { id, userId: ownerId, status: 'PENDING' } });
  if (!r) return { ok: false as const, error: '找不到待確認的抄表' };
  const prev = num(r.prevReading);
  if (prev != null && reading < prev) return { ok: false as const, error: `度數不能小於上次（${prev}）` };
  const cfg = await getAutomation(ownerId);
  const kwh = prev != null ? Math.round((reading - prev) * 10) / 10 : null;
  const price = (await priceFor(r.unitId, r.period, cfg.meterPrice)) ?? num(r.unitPrice);
  await prisma.meterReading.update({ where: { id }, data: { reading, kwh, unitPrice: price, amount: kwh != null && price != null ? Math.round(kwh * price) : null } });
  return { ok: true as const };
}

/** LINE：房東按「確認」「度數不對」，或改度數時輸入數字 */
export async function meterPostback(ch: Channel, uid: string, act: string, id: string, token: string) {
  const ll = await landlordOf(ch, uid, 'finance');
  if (!ll) return;
  if (ll.denied) return replyText(ch, token, '⚠️ 您沒有帳務權限');
  if (act === 'mtr_fix') {
    const r = await loadReading(id, ll.ownerId);
    if (!r || r.status !== 'PENDING') return replyText(ch, token, '這筆抄表已經處理過了');
    await setSession(ch, uid, 'METER_FIX', { id }, 30);
    return replyText(ch, token, `請輸入 ${r.unit.property.name} ${r.unit.unitNumber} 正確的電表度數（只要數字）`);
  }
  const res = await confirmReading(ll.ownerId, id);
  if (!res.ok) return replyText(ch, token, res.error);
  await replyText(ch, token, res.amount > 0
    ? `✅ 已確認抄表\n\n電費 ${NT(res.amount)} 已併入 ${res.month} 租金單${res.tenantNotified ? '，並通知租客' : ''}。`
    : '✅ 已確認起始度數\n\n下個月起依用量計算電費。');
}

export async function landlordMeterText(ch: Channel, uid: string, text: string, token: string): Promise<boolean> {
  const s = await getSession(ch, uid);
  if (s?.state !== 'METER_FIX') return false;
  if (/^(取消|算了)$/.test(text)) {
    await clearSession(ch, uid);
    await replyText(ch, token, '已取消修改');
    return true;
  }
  const v = parseReading(text);
  if (v == null) {
    await replyText(ch, token, '請只輸入數字，例：12345（傳「取消」放棄修改）');
    return true;
  }
  const ll = await landlordOf(ch, uid, 'finance');
  if (!ll || ll.denied) return false;
  const res = await fixReading(ll.ownerId, s.data.id, v);
  if (!res.ok) {
    await replyText(ch, token, `⚠️ ${res.error}`);
    return true;
  }
  await clearSession(ch, uid);
  const r = await loadReading(s.data.id, ll.ownerId);
  await reply(ch, token, [meterCard(r)], `已改為 ${v} 度，請按確認`);
  return true;
}

// ── 排程：每天檢查哪些房東今天要抄表 ─────────────────────────────
export async function sendMeterRequests(now = new Date()) {
  const today = taipei(now);
  const day = Number(today.slice(8, 10));
  const lastDay = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  const settings = await prisma.automationSetting.findMany({ select: { userId: true, meterPrice: true } });
  let sent = 0;
  for (const s of settings) {
    const cfg = await getAutomation(s.userId);
    if (!cfg.flags.meter) continue;
    // 沒設系統電價、也沒有任何物業自己設電價 → 不抄
    if (cfg.meterPrice == null && !(await prisma.property.count({ where: { userId: s.userId, elecRate: { not: null } } }))) continue;
    if (Math.min(cfg.meterDay, lastDay) !== day) continue;
    const ch = await channelFor(s.userId);
    if (!ch) continue;
    const contracts = await prisma.contract.findMany({
      where: { status: 'ACTIVE', unit: { property: { userId: s.userId }, prepaidEnabled: false }, tenant: { lineUserId: { not: null } } },
      include: { tenant: true },
    });
    const period = periodOf(now);
    for (const c of contracts) {
      if (await prisma.meterReading.findFirst({ where: { unitId: c.unitId, period, status: { not: 'REJECTED' } } })) continue;
      const msg = await startMeterSession(ch, c.tenant.lineUserId!, c.id);
      if (msg && (await sendTenantMessages(c.tenantId, [msg], '⚡ 本月抄表：請拍電表照片並輸入度數'))) sent++;
    }
  }
  return { meterRequests: sent };
}
