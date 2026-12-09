import { prisma } from '../app';
import { sendLandlordMessages, sendLandlordMessage, sendTenantMessage, sendTenantMessages } from './lineService';
import { card, flex, row, txt, pbButton, uriButton } from './lineFlex';
import { issueSignInvite } from '../controllers/contractController';
import { generateMonthlyRentRecords, baseAmountOf } from './rentService';
import { isOn } from './automation';

// 續約自動化
// 1. 到期前 60 天：LINE 問房東要不要續約（原租金／調漲 3%／5%／自訂／不續約）
// 2. 續約：產生「待生效」新合約，傳簽署連結給租客；起租日當天自動生效、舊約到期、虛擬帳號移到新約
// 3. 不續約：排「退租點交」「刊登空房」行程，可同時通知租客
// 4. 新約起租前 14、3 天租客還沒簽：自動再提醒

const DAY = 864e5;
const APP = () => process.env.APP_URL ?? '';
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const ymd = (d: Date) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
const isoDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
/** 調漲後四捨五入到百元 */
export const raised = (rent: number, pct: number) => Math.round((rent * (1 + pct / 100)) / 100) * 100;

type C = Awaited<ReturnType<typeof loadContract>>;
function loadContract(id: string, ownerId: string) {
  return prisma.contract.findFirst({
    where: { id, unit: { property: { userId: ownerId } } },
    include: { tenant: true, unit: { include: { property: true } }, renewal: true },
  });
}
const roomOf = (c: NonNullable<C>) => `${c.unit.property.name} ${c.unit.unitNumber}`;

/** 原合約幾個月（續約沿用） */
function monthsOf(start: Date, end: Date) {
  const m = Math.round((end.getTime() - start.getTime() + DAY) / (30.44 * DAY));
  return m >= 1 && m <= 60 ? m : 12;
}

/** 新租期：舊約到期隔天起算 */
export function renewalPeriod(old: { startDate: Date; endDate: Date }, months?: number) {
  const start = new Date(old.endDate.getTime() + DAY);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + (months ?? monthsOf(old.startDate, old.endDate)));
  end.setTime(end.getTime() - DAY);
  return { start, end };
}

// ── LINE 卡片 ────────────────────────────────────────────────
export function renewalAskFlex(c: NonNullable<C>) {
  const rent = Number(c.monthlyRent);
  const daysLeft = Math.ceil((c.endDate.getTime() - Date.now()) / DAY);
  const { start, end } = renewalPeriod(c);
  const text = `📄 租約即將到期，要續約嗎？\n\n租客：${c.tenant.name}\n物件：${roomOf(c)}\n到期日：${ymd(c.endDate)}（剩 ${daysLeft} 天）\n目前租金：${NT(rent)}\n\n到後台決定：\n${APP()}/contracts?renew=${c.id}`;
  return {
    text,
    message: flex(`📄 ${c.tenant.name} 的租約 ${daysLeft} 天後到期，要續約嗎？`, card({
      title: '📄 租約即將到期',
      subtitle: `要跟 ${c.tenant.name} 續約嗎？`,
      tone: 'warning',
      body: [
        row('租客', c.tenant.name),
        row('物件', roomOf(c)),
        row('到期日', `${ymd(c.endDate)}（剩 ${daysLeft} 天）`, { bold: true }),
        row('目前租金', NT(rent)),
        row('續約租期', `${ymd(start)}～${ymd(end)}`),
        txt('選擇後會再確認一次，確定才會傳簽署連結給租客。', { size: 'xs', color: '#6B7280', margin: 'md' }),
      ],
      buttons: [
        pbButton(`原租金續約 ${NT(rent)}`, `act=rn_pick&id=${c.id}&rent=${rent}`, true, '原租金續約'),
        pbButton(`調漲 3%（${NT(raised(rent, 3))}）`, `act=rn_pick&id=${c.id}&rent=${raised(rent, 3)}`, false, '調漲 3% 續約'),
        pbButton(`調漲 5%（${NT(raised(rent, 5))}）`, `act=rn_pick&id=${c.id}&rent=${raised(rent, 5)}`, false, '調漲 5% 續約'),
        uriButton('自訂條件續約', `${APP()}/contracts?renew=${c.id}`, false),
        pbButton('不續約', `act=rn_no&id=${c.id}`, false, '不續約'),
      ],
    })),
  };
}

export function renewalConfirmFlex(c: NonNullable<C>, rent: number) {
  const { start, end } = renewalPeriod(c);
  return flex('確認續約條件', card({
    title: '✍️ 確認續約',
    subtitle: `${c.tenant.name}・${roomOf(c)}`,
    tone: 'brand',
    body: [
      row('新租期', `${ymd(start)}～${ymd(end)}`),
      row('月租金', NT(rent), { bold: true, big: true }),
      ...(rent !== Number(c.monthlyRent) ? [row('原租金', NT(Number(c.monthlyRent)))] : []),
      row('押金', `${NT(Number(c.depositAmount))}（沿用）`),
      row('繳租日', `每月 ${c.rentDueDay} 日`),
      txt('按「確定續約」後，系統會建立新合約並用 LINE 傳簽署連結給租客；起租日當天自動生效。', { size: 'xs', color: '#6B7280', margin: 'md' }),
    ],
    buttons: [
      pbButton('確定續約', `act=rn_ok&id=${c.id}&rent=${rent}`, true, '確定續約'),
      pbButton('取消', 'act=rn_cancel', false, '取消'),
    ],
  }));
}

export function declineConfirmFlex(c: NonNullable<C>) {
  return flex('確認不續約', card({
    title: '🚪 確認不續約',
    subtitle: `${c.tenant.name}・${roomOf(c)}`,
    tone: 'danger',
    body: [
      row('租約到期日', ymd(c.endDate), { bold: true }),
      txt('系統會在行事曆排好「退租點交」（到期日 10:00）和「刊登空房」提醒。', { size: 'xs', color: '#6B7280', margin: 'md', wrap: true }),
    ],
    buttons: [
      pbButton('不續約，並通知租客', `act=rn_dec&id=${c.id}&n=1`, true, '不續約，通知租客'),
      pbButton('不續約，先不通知租客', `act=rn_dec&id=${c.id}&n=0`, false, '不續約，先不通知'),
      pbButton('取消', 'act=rn_cancel', false, '取消'),
    ],
  }));
}

// ── 動作 ─────────────────────────────────────────────────────
export type RenewResult = { ok: true; contractId: string; signUrl: string; sent: boolean; start: Date; end: Date; rent: number; tenantName: string; room: string } | { ok: false; error: string };

export async function renewContract(
  ownerId: string,
  contractId: string,
  o: { monthlyRent?: number; months?: number; rentDueDay?: number; depositAmount?: number; sendInvite?: boolean } = {},
): Promise<RenewResult> {
  const c = await loadContract(contractId, ownerId);
  if (!c) return { ok: false, error: '找不到合約' };
  if (c.renewal) return { ok: false, error: '這份合約已經續約過了' };
  if (c.status === 'TERMINATED' || c.status === 'PENDING') return { ok: false, error: '這份合約無法續約' };
  if (c.openEnded) return { ok: false, error: '不定期租約沒有到期日，不需要續約' };
  const rent = o.monthlyRent != null ? Math.round(Number(o.monthlyRent)) : Number(c.monthlyRent);
  if (!(rent > 0) || rent > 10_000_000) return { ok: false, error: '租金金額不正確' };
  const months = o.months != null ? Number(o.months) : undefined;
  if (months != null && (!Number.isInteger(months) || months < 1 || months > 60)) return { ok: false, error: '租期需為 1～60 個月' };
  const dueDay = o.rentDueDay != null ? Number(o.rentDueDay) : c.rentDueDay;
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) return { ok: false, error: '每月繳租日需為 1～31' };
  const deposit = o.depositAmount != null ? Number(o.depositAmount) : Number(c.depositAmount);
  if (!(deposit >= 0)) return { ok: false, error: '押金金額不正確' };

  const { start, end } = renewalPeriod(c, months);
  const startsNow = start.getTime() <= Date.now();
  const created = await prisma.$transaction(async (tx) => {
    // 同時按兩次：第二次在這裡擋下（renewedFromId 唯一）
    const again = await tx.contract.findUnique({ where: { renewedFromId: c.id } });
    if (again) return null;
    const n = await tx.contract.create({
      data: {
        unitId: c.unitId,
        tenantId: c.tenantId,
        startDate: start,
        endDate: end,
        monthlyRent: rent,
        depositAmount: deposit,
        depositPaid: c.depositPaid,
        rentDueDay: dueDay,
        status: startsNow ? 'ACTIVE' : 'PENDING',
        notes: `續約（原租約 ${isoDay(c.startDate)}～${isoDay(c.endDate)}，月租 ${NT(Number(c.monthlyRent))}）`,
        documentBody: c.documentBody,
        documentUpdatedAt: c.documentBody ? new Date() : null,
        renewedFromId: c.id,
        billingCycle: c.billingCycle,
        fees: (c.fees ?? undefined) as any,
        coTenants: (c.coTenants ?? undefined) as any,
        subsidy: (c.subsidy ?? undefined) as any,
      },
    });
    await tx.contract.update({ where: { id: c.id }, data: { renewalStatus: 'RENEWED', ...(startsNow && c.status === 'ACTIVE' ? { status: 'EXPIRED' } : {}) } });
    return n;
  }).catch((e) => { if (e?.code === 'P2002') return null; throw e; });
  if (!created) return { ok: false, error: '這份合約已經續約過了' };
  if (startsNow) await activateOne(created.id, false);
  const inv = o.sendInvite === false ? { signUrl: '', sent: false } : await issueSignInvite(created.id, { renewal: true });
  return { ok: true, contractId: created.id, signUrl: inv.signUrl, sent: inv.sent, start, end, rent, tenantName: c.tenant.name, room: roomOf(c) };
}

export async function declineRenewal(ownerId: string, contractId: string, notifyTenant: boolean, by?: string) {
  const c = await loadContract(contractId, ownerId);
  if (!c) return { ok: false as const, error: '找不到合約' };
  if (c.renewal) return { ok: false as const, error: '這份合約已經續約了' };
  if (c.renewalStatus === 'DECLINED') return { ok: false as const, error: '已經設定不續約了' };
  const room = roomOf(c);
  const moveAt = new Date(`${isoDay(c.endDate)}T10:00:00+08:00`);
  const listAt = new Date(Math.max(Date.now() + DAY, c.endDate.getTime() - 30 * DAY));
  await prisma.$transaction([
    prisma.contract.update({ where: { id: c.id }, data: { renewalStatus: 'DECLINED' } }),
    prisma.calendarEvent.create({
      data: {
        userId: ownerId, createdBy: by ?? ownerId, title: `退租點交：${room} ${c.tenant.name}`, type: 'MOVE', startAt: moveAt,
        propertyId: c.unit.propertyId, unitId: c.unitId, tenantId: c.tenantId, remindMinutes: 1440, notifyTenant,
        notes: '租約到期不續約。點交時確認屋況、鑰匙、水電度數，結清後退還押金。',
      },
    }),
    prisma.calendarEvent.create({
      data: {
        userId: ownerId, createdBy: by ?? ownerId, title: `刊登空房：${room}`, type: 'OTHER', startAt: new Date(`${isoDay(listAt)}T10:00:00+08:00`),
        propertyId: c.unit.propertyId, unitId: c.unitId, remindMinutes: 0,
        notes: `${c.tenant.name} 將於 ${isoDay(c.endDate)} 退租，記得提早刊登招租：${APP()}/listings`,
      },
    }),
  ]);
  let tenantNotified = false;
  if (notifyTenant) {
    const text = `📄 租約到期通知\n\n${c.tenant.name} 您好，您的 ${room} 租約將於 ${ymd(c.endDate)} 到期，屆時不再續約。\n預定點交時間：${ymd(c.endDate)} 10:00\n\n到期前請結清租金與水電費，點交完成後退還押金。時間不方便請直接回覆這則訊息。`;
    tenantNotified = await sendTenantMessages(c.tenantId, [flex(`📄 租約將於 ${ymd(c.endDate)} 到期`, card({
      title: '📄 租約到期通知',
      subtitle: room,
      tone: 'info',
      body: [
        txt(`${c.tenant.name} 您好，您的租約到期後將不再續約，謝謝您這段時間的承租。`, { color: '#6B7280' }),
        row('到期日', ymd(c.endDate), { bold: true }),
        row('預定點交', `${ymd(c.endDate)} 10:00`),
        txt('到期前請結清租金與水電費，點交完成後退還押金。時間不方便請直接回覆這則訊息。', { size: 'xs', color: '#6B7280', margin: 'md' }),
      ],
    }))], text);
  }
  return { ok: true as const, tenantNotified, room, tenantName: c.tenant.name, endDate: c.endDate };
}

// ── 排程 ─────────────────────────────────────────────────────
/** 每天：到期前 60 天內、還沒決定的合約 → LINE 問房東 */
export async function askRenewals(now = new Date()) {
  const list = await prisma.contract.findMany({
    where: { status: 'ACTIVE', renewalStatus: null, renewal: null, terminatedAt: null, endDate: { gte: now, lte: new Date(now.getTime() + 60 * DAY) } },
    include: { tenant: true, unit: { include: { property: true } }, renewal: true },
  });
  let sent = 0;
  for (const c of list) {
    if (!(await isOn(c.unit.property.userId, 'renewalAsk'))) continue;
    const { message, text } = renewalAskFlex(c);
    if (await sendLandlordMessages(c.unit.property.userId, [message], text)) {
      await prisma.contract.update({ where: { id: c.id }, data: { renewalStatus: 'ASKED', renewalAskedAt: now } });
      sent++;
    }
  }
  return { asked: sent };
}

/** 新約生效：舊約到期、虛擬帳號移過來、產生帳單、通知雙方 */
async function activateOne(id: string, notify = true) {
  const n = await prisma.contract.findUnique({ where: { id }, include: { renewedFrom: { include: { virtualAccount: true } }, virtualAccount: true, tenant: true, unit: { include: { property: true } } } });
  if (!n) return;
  const old = n.renewedFrom;
  await prisma.$transaction([
    prisma.contract.update({ where: { id }, data: { status: 'ACTIVE' } }),
    ...(old && old.status === 'ACTIVE' ? [prisma.contract.update({ where: { id: old.id }, data: { status: 'EXPIRED' } })] : []),
    ...(old?.virtualAccount && !n.virtualAccount ? [prisma.virtualAccount.update({ where: { id: old.virtualAccount.id }, data: { contractId: id } })] : []),
    prisma.unit.update({ where: { id: n.unitId }, data: { status: 'OCCUPIED' } }),
  ]);
  await generateMonthlyRentRecords(id);
  // 月中換約：起租當月舊約已經開過帳單 → 新約這個月不重複收
  if (old) {
    const y = Number(isoDay(n.startDate).slice(0, 4));
    const m = Number(isoDay(n.startDate).slice(5, 7));
    const oldBill = await prisma.rentRecord.findUnique({ where: { contractId_year_month: { contractId: old.id, year: y, month: m } } });
    const dup = oldBill && await prisma.rentRecord.findFirst({ where: { contractId: id, year: y, month: m, status: { in: ['PENDING', 'OVERDUE'] }, paidAmount: null } });
    if (oldBill && dup) {
      // 新約這張已經併了電費等額外費用 → 移到舊約那張，不要跟著刪掉
      const extra = Number(dup.amount) - baseAmountOf(dup, n);
      if (extra > 0) {
        await prisma.rentRecord.update({
          where: { id: oldBill.id },
          data: { amount: Number(oldBill.amount) + extra, notes: [oldBill.notes, dup.notes].filter(Boolean).join('\n'), ...(oldBill.status === 'PAID' ? { status: 'PARTIAL' } : {}) },
        });
        await prisma.meterReading.updateMany({ where: { rentRecordId: dup.id }, data: { rentRecordId: oldBill.id } });
      }
      await prisma.rentRecord.delete({ where: { id: dup.id } });
    }
  }
  if (!notify) return;
  const room = `${n.unit.property.name} ${n.unit.unitNumber}`;
  await sendLandlordMessage(n.unit.property.userId, `✅ 續約已生效\n\n租客：${n.tenant.name}\n物件：${room}\n租期：${ymd(n.startDate)}～${ymd(n.endDate)}\n月租金：${NT(Number(n.monthlyRent))}${n.signedAt ? '' : '\n\n⚠️ 租客還沒完成線上簽署，請提醒租客簽名。'}\n\n${APP()}/contracts`);
  await sendTenantMessage(n.tenantId, `📄 新租約今天開始生效\n\n租客：${n.tenant.name}\n物件：${room}\n租期：${ymd(n.startDate)}～${ymd(n.endDate)}\n月租金：${NT(Number(n.monthlyRent))}\n每月繳租日：${n.rentDueDay} 日\n\n謝謝您續租！`);
}

/** 每天凌晨：起租日已到的待生效合約 → 生效 */
export async function activateRenewals(now = new Date()) {
  const list = await prisma.contract.findMany({ where: { status: 'PENDING', startDate: { lte: now } }, select: { id: true } });
  for (const c of list) await activateOne(c.id).catch((e) => console.error('[renewal] activate 失敗', c.id, e));
  return { activated: list.length };
}

/** 每天：續約還沒簽，起租前 14、3 天再提醒租客 */
export async function remindRenewalSign(now = new Date()) {
  const list = await prisma.contract.findMany({ where: { status: 'PENDING', signedAt: null, renewedFromId: { not: null }, signToken: { not: null } } });
  let sent = 0;
  for (const c of list) {
    const days = Math.ceil((c.startDate.getTime() - now.getTime()) / DAY);
    if (days !== 14 && days !== 3) continue;
    const owner = await prisma.unit.findUnique({ where: { id: c.unitId }, select: { property: { select: { userId: true } } } });
    if (!owner || !(await isOn(owner.property.userId, 'renewalSignRemind'))) continue;
    if ((await issueSignInvite(c.id, { renewal: true, reuseToken: true, reminder: true })).sent) sent++;
  }
  return { reminded: sent };
}

export { loadContract as loadRenewalContract };

/**
 * 每天凌晨：租期已過（到期日隔天起）的合約 → 已到期。
 * 同一間還有生效中／待生效的合約（續約、新租客）時，房間維持出租中。
 */
export async function expireEndedContracts(now = new Date()) {
  const { startOfTodayTaipei } = await import('../utils/dates');
  const list = await prisma.contract.findMany({
    where: { status: 'ACTIVE', endDate: { lt: startOfTodayTaipei(now) } },
    select: { id: true, unitId: true, terminatedAt: true },
  });
  for (const c of list) {
    await prisma.contract.update({ where: { id: c.id }, data: { status: c.terminatedAt ? 'TERMINATED' : 'EXPIRED' } });
    await syncUnitStatus(c.unitId);
  }
  return { expired: list.length };
}

/** 房間狀態跟著合約走：有生效中或待生效的合約 → 出租中，否則空房 */
export async function syncUnitStatus(unitId: string) {
  const u = await prisma.unit.findUnique({ where: { id: unitId }, select: { status: true } });
  if (!u) return;
  const live = await prisma.contract.count({ where: { unitId, status: { in: ['ACTIVE', 'PENDING'] } } });
  const next = live ? 'OCCUPIED' : 'VACANT';
  if (next !== u.status) await prisma.unit.update({ where: { id: unitId }, data: { status: next } });
}
