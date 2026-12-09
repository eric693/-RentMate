import * as line from '@line/bot-sdk';
import { isOpenEnd } from './rentService';
import { prisma } from '../app';
import {
  Channel, reply, replyText, boundTenants, scopeWhere, handleTenantCommand, forwardTenantMessage,
  sendLandlordMessages, sendTenantMessages, sendLandlordMessage,
} from './lineService';
import { card, flex, row, txt, sep, pbButton, uriButton, dateTimeButton, helpFlex } from './lineFlex';
import { isOn } from './automation';

// LINE 自動化流程（後台 ↔ LINE）
// ・圖文選單：查帳單／我已轉帳／報修／我的合約／聯絡房東／使用說明
// ・房東在 LINE 直接「確認入帳」「金額不對」
// ・報修：租客選類別 → 傳照片 → 描述 → 自動建單 → 房東選維修時間（排進行事曆、通知租客）→ 修好 → 租客評分
// ・續約：房東在 LINE 選續約條件或不續約（實際動作在 renewalService）

type Msg = line.messagingApi.Message;
const APP = () => process.env.APP_URL ?? '';
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const ymd = (d: Date) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
const when = (d: Date) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
/** LINE datetimepicker 用的台北時間字串 YYYY-MM-DDTHH:mm */
const pickerTime = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(' ', 'T');

export const REPAIR_CATEGORIES = ['管路漏水', '水電', '家電', '門窗鎖具', '網路', '結構', '其他'];
const PRIORITY_LABEL: Record<string, string> = { HIGH: '緊急', MEDIUM: '一般', LOW: '不急' };

// ── 對話狀態（多步驟流程）────────────────────────────────────
const skey = (ch: Channel, uid: string) => `${ch.ownerId ?? 'sys'}:${uid}`;
export async function getSession(ch: Channel, uid: string) {
  const s = await prisma.lineSession.findUnique({ where: { key: skey(ch, uid) } });
  if (!s) return null;
  if (s.expiresAt < new Date()) {
    await prisma.lineSession.delete({ where: { key: s.key } }).catch(() => {});
    return null;
  }
  return { ...s, data: (s.data ?? {}) as Record<string, any> };
}
export async function setSession(ch: Channel, uid: string, state: string, data: Record<string, unknown>, minutes = 30) {
  const key = skey(ch, uid);
  const expiresAt = new Date(Date.now() + minutes * 60_000);
  await prisma.lineSession.upsert({ where: { key }, create: { key, state, data: data as any, expiresAt }, update: { state, data: data as any, expiresAt } });
}
export const clearSession = (ch: Channel, uid: string) => prisma.lineSession.deleteMany({ where: { key: skey(ch, uid) } });

// ── 身分 ─────────────────────────────────────────────────────
/** 傳訊者是不是這個官方帳號服務的房東（或有權限的員工） */
export async function landlordOf(ch: Channel, lineUserId: string, module: string) {
  const b = await prisma.lineBinding.findFirst({ where: { lineUserId }, include: { user: true } });
  if (!b || !b.user.active) return null;
  const ownerId = b.user.role === 'STAFF' && b.user.ownerId ? b.user.ownerId : b.user.id;
  const servesOwner = ch.ownerId ? ch.ownerId === ownerId : (await prisma.lineChannel.count({ where: { userId: ownerId } })) === 0;
  if (!servesOwner) return null;
  if (b.user.role === 'STAFF' && !b.user.permissions.includes(module)) return { ownerId, userId: b.user.id, denied: true as const };
  return { ownerId, userId: b.user.id, denied: false as const };
}

export async function tenantWithContract(ch: Channel, lineUserId: string) {
  const t = await prisma.tenant.findFirst({
    where: { lineUserId, ...scopeWhere(ch) },
    include: {
      user: { select: { name: true } },
      contracts: { where: { status: { in: ['ACTIVE', 'PENDING'] } }, include: { unit: { include: { property: true } }, renewal: true }, orderBy: { startDate: 'asc' } },
    },
  });
  return t;
}

const notBound = (ch: Channel, token: string) => reply(ch, token, [flex('請先完成綁定', card({
  title: '🔗 請先完成綁定',
  tone: 'warning',
  body: [txt('請傳送房東給您的 8 位邀請碼完成綁定，綁定後就能查帳單、回報轉帳、報修。', { color: '#1F2937' })],
}))], '請先傳送房東給您的 8 位邀請碼完成綁定。');

// ── 進入點 ───────────────────────────────────────────────────
/** postback；回傳 true 表示已處理 */
export async function handleAutomationPostback(ch: Channel, event: line.PostbackEvent): Promise<boolean> {
  const uid = event.source.userId;
  if (!uid) return false;
  const q = new URLSearchParams(event.postback.data);
  const act = q.get('act') ?? '';
  const id = q.get('id') ?? '';
  const token = event.replyToken;

  if (act === 'menu') { await menu(ch, uid, q.get('k') ?? '', token); return true; }

  // 租客：報修流程
  if (act === 'rp_cat') { await repairCategory(ch, uid, q.get('c') ?? '', token); return true; }
  if (act === 'rp_send') { await repairSubmit(ch, uid, '', token); return true; }
  if (act === 'rp_cancel') {
    await clearSession(ch, uid);
    await replyText(ch, token, '已取消報修');
    return true;
  }
  if (act === 'mt_rate') { await maintenanceRate(ch, uid, id, Number(q.get('s')), token); return true; }
  if (act === 'mt_busy') { await maintenanceBusy(ch, uid, id, token); return true; }

  // 房東：轉帳回報
  if (act === 'tr_ok' || act === 'tr_no' || act === 'tr_rej') { await transferAction(ch, uid, act, id, q.get('r'), token); return true; }
  // 房東：報修
  if (act === 'mt_sched' || act === 'mt_done') { await maintenanceAction(ch, uid, act, id, (event.postback.params as any)?.datetime, token); return true; }
  // 房東：續約
  if (act.startsWith('rn_')) { await renewalAction(ch, uid, act, id, q, token); return true; }
  // 抄表（房東確認／修改）
  if (act === 'mtr_ok' || act === 'mtr_fix') { await (await import('./meterService')).meterPostback(ch, uid, act, id, token); return true; }
  // 退租：租客預約點交
  if (act === 'mo_book') { await (await import('./lineReports')).bookMoveOut(ch, uid, id, (event.postback.params as any)?.datetime, token); return true; }
  return false;
}

/** 文字訊息；回傳 true 表示已處理 */
export async function handleAutomationText(ch: Channel, uid: string, text: string, token: string): Promise<boolean> {
  const meter = await import('./meterService');
  if (await meter.landlordMeterText(ch, uid, text, token)) return true;
  if (await meter.meterText(ch, uid, text, token)) return true;
  const s = await getSession(ch, uid);
  if (s?.state === 'REPAIR') {
    if (/^(取消|算了|不用了)$/.test(text)) {
      await clearSession(ch, uid);
      await replyText(ch, token, '已取消報修');
      return true;
    }
    await repairSubmit(ch, uid, text, token);
    return true;
  }
  if (/^(報修|我要報修|維修|修理)$/.test(text)) { await menu(ch, uid, 'repair', token); return true; }
  if (/^(我的合約|合約|租約|我的租約)$/.test(text)) { await menu(ch, uid, 'contract', token); return true; }
  if (/^(聯絡房東|找房東)$/.test(text)) { await menu(ch, uid, 'contact', token); return true; }
  if (/^(入住須知|住戶須知|生活須知)$/.test(text)) {
    const t = await tenantWithContract(ch, uid);
    if (!t) return false;
    await (await import('./lineReports')).replyMoveInGuide(ch, token, t.userId);
    return true;
  }
  if (/^(抄表|電表|回報電表|回報度數)$/.test(text)) {
    const t = await tenantWithContract(ch, uid);
    const c = t?.contracts.find((x) => x.status === 'ACTIVE');
    if (!t || !c) return false;
    if (!(await isOn(t.userId, 'meter'))) { await replyText(ch, token, '房東沒有開啟 LINE 抄表\n\n有問題可以直接留言給房東。'); return true; }
    const msg = await meter.startMeterSession(ch, uid, c.id);
    if (msg) await reply(ch, token, [msg]);
    else await replyText(ch, token, '這間房是預付電表，不需要回報度數。');
    return true;
  }
  return false;
}

/** 報修中傳的照片；回傳 true 表示已處理 */
export async function handleRepairImage(ch: Channel, uid: string, dataUrl: string, token: string): Promise<boolean> {
  if (await (await import('./meterService')).meterImage(ch, uid, dataUrl, token)) return true;
  const s = await getSession(ch, uid);
  if (s?.state !== 'REPAIR') return false;
  const { saveBase64Image } = await import('./uploadService');
  const saved = saveBase64Image(dataUrl, 'maintenance');
  const photos: string[] = [...(s.data.photos ?? [])];
  if (saved && photos.length < 6) photos.push(saved);
  await setSession(ch, uid, 'REPAIR', { ...s.data, photos });
  await reply(ch, token, [{
    type: 'text',
    text: `📷 已收到 ${photos.length} 張照片\n\n請再用文字描述問題（例：浴室水龍頭一直滴水），或直接按「送出報修」。`,
    quickReply: { items: [
      { type: 'action', action: { type: 'postback', label: '送出報修', data: 'act=rp_send', displayText: '送出報修' } },
      { type: 'action', action: { type: 'camera', label: '再拍一張' } },
      { type: 'action', action: { type: 'postback', label: '取消', data: 'act=rp_cancel', displayText: '取消報修' } },
    ] },
  }]);
  return true;
}

// ── 圖文選單 ─────────────────────────────────────────────────
async function menu(ch: Channel, uid: string, k: string, token: string) {
  const t = await tenantWithContract(ch, uid);
  if (!t) {
    const ll = await landlordOf(ch, uid, 'dashboard');
    if (ll) {
      await replyText(ch, token, `👋 您是房東帳號\n\n這個選單是給租客用的。房東的通知（轉帳回報、報修、續約）會直接用卡片傳給您，按卡片上的按鈕就能處理。\n\n後台：${APP()}`);
      return;
    }
    if (k === 'help') {
      await notBound(ch, token);
      return;
    }
    await notBound(ch, token);
    return;
  }
  const c = t.contracts.find((x) => x.status === 'ACTIVE') ?? t.contracts[0];

  if (k === 'help') return reply(ch, token, [helpFlex()], '使用說明：點聊天室下方「功能選單」');
  if (k === 'bill') {
    if (!(await handleTenantCommand(ch, uid, '帳單', token))) await replyText(ch, token, '目前沒有進行中的租約\n\n有問題請直接留言給房東。');
    return;
  }
  if (k === 'paid') {
    if (!c || c.status !== 'ACTIVE') return replyText(ch, token, '目前沒有進行中的租約\n\n有問題請直接留言給房東。');
    const { buildStatement } = await import('./statementService');
    const st = await buildStatement(c.id);
    const due = st.items[0]?.remaining ?? 0;
    const items: line.messagingApi.QuickReplyItem[] = [
      ...(due > 0 ? [{ type: 'action' as const, action: { type: 'message' as const, label: `已轉 ${NT(due)}`.slice(0, 20), text: `已轉帳 ${due}` } }] : []),
      { type: 'action', action: { type: 'cameraRoll', label: '傳轉帳截圖' } },
      { type: 'action', action: { type: 'camera', label: '拍轉帳畫面' } },
    ];
    await reply(ch, token, [{
      ...flex('回報已轉帳', card({
        title: '💸 回報已轉帳',
        subtitle: due > 0 ? `本期應繳 ${NT(due)}` : '目前沒有未繳款項',
        tone: 'brand',
        body: [
          txt('選一種方式回報，房東對帳後會傳收據給您：', { color: '#6B7280' }),
          sep(),
          ...(due > 0 ? [row('① 金額相同', `按下方「已轉 ${NT(due)}」`)] : []),
          row(due > 0 ? '② 傳截圖' : '① 傳截圖', '按「傳轉帳截圖」'),
          row(due > 0 ? '③ 其他金額' : '② 輸入金額', '傳「已轉帳 金額 末五碼」'),
          txt('例：已轉帳 9000 12345', { size: 'xs', color: '#9CA3AF', margin: 'md' }),
        ],
      })),
      quickReply: { items },
    } as Msg]);
    return;
  }
  if (k === 'repair') {
    if (!c) return replyText(ch, token, '目前沒有進行中的租約，無法報修\n\n有問題請直接留言給房東。');
    await reply(ch, token, [{
      type: 'text',
      text: '🔧 要報修什麼呢？請選擇類別：',
      quickReply: { items: [
        ...REPAIR_CATEGORIES.map((cat) => ({ type: 'action' as const, action: { type: 'postback' as const, label: cat, data: `act=rp_cat&c=${encodeURIComponent(cat)}`, displayText: cat } })),
        { type: 'action', action: { type: 'postback', label: '取消', data: 'act=rp_cancel', displayText: '取消報修' } },
      ] },
    }]);
    return;
  }
  if (k === 'contract') {
    if (!c) return replyText(ch, token, '目前沒有進行中的租約');
    const daysLeft = Math.ceil((c.endDate.getTime() - Date.now()) / 864e5);
    const next = t.contracts.find((x) => x.status === 'PENDING');
    const docUrl = c.signToken ? `${APP()}/sign/${c.signToken}` : null;
    await reply(ch, token, [flex('我的租約', card({
      title: '📄 我的租約',
      subtitle: `${c.unit.property.name} ${c.unit.unitNumber}`,
      tone: 'info',
      body: [
        row('租期', isOpenEnd(c.endDate) ? `${ymd(c.startDate)} 起（不定期）` : `${ymd(c.startDate)}～${ymd(c.endDate)}`),
        row('剩餘', c.status === 'ACTIVE' ? `${daysLeft} 天` : '尚未開始'),
        row('月租金', NT(Number(c.monthlyRent)), { bold: true }),
        row('繳租日', `每月 ${c.rentDueDay} 日`),
        row('押金', `${NT(Number(c.depositAmount))}${c.depositPaid ? '（已付）' : ''}`),
        row('電子簽署', c.signedAt ? `已簽（${ymd(c.signedAt)}）` : '尚未簽署'),
        ...(next ? [sep(), row('續約', `${ymd(next.startDate)} 起・${NT(Number(next.monthlyRent))}`), row('續約簽署', next.signedAt ? '已簽' : '尚未簽署', { color: next.signedAt ? '#15803D' : '#B91C1C' })] : []),
      ],
      buttons: [
        ...(next && !next.signedAt && next.signToken ? [uriButton('簽署續約', `${APP()}/sign/${next.signToken}`)] : []),
        ...(docUrl ? [uriButton(c.signedAt ? '查看租約書' : '查看並簽署租約', docUrl, !next || !!next.signedAt)] : []),
      ],
    }))], `我的租約：${c.unit.property.name} ${c.unit.unitNumber}，${ymd(c.startDate)}～${isOpenEnd(c.endDate) ? '不定期' : ymd(c.endDate)}，月租 ${NT(Number(c.monthlyRent))}`);
    return;
  }
  if (k === 'contact') {
    await reply(ch, token, [flex('聯絡房東', card({
      title: '💬 聯絡房東',
      subtitle: t.user.name,
      tone: 'brand',
      body: [
        txt('直接在聊天室輸入訊息或傳照片，房東會立刻收到通知，回覆也會傳到這裡。', { color: '#1F2937' }),
        txt('要報修請用選單的「報修」，房東可以直接排維修時間。', { size: 'xs', color: '#6B7280', margin: 'md' }),
      ],
      buttons: [pbButton('我要報修', 'act=menu&k=repair', false, '我要報修')],
    }))], '直接在聊天室輸入訊息，房東會收到並回覆您。');
  }
}

// ── 報修（租客）────────────────────────────────────────────────
async function repairCategory(ch: Channel, uid: string, cat: string, token: string) {
  if (!REPAIR_CATEGORIES.includes(cat)) return;
  const t = await tenantWithContract(ch, uid);
  if (!t?.contracts.length) return notBound(ch, token);
  await setSession(ch, uid, 'REPAIR', { category: cat, photos: [] });
  await reply(ch, token, [{
    type: 'text',
    text: `🔧 ${cat}\n\n請描述問題（例：浴室水龍頭一直滴水、冷氣不冷）。\n可以先傳照片，再傳文字說明。`,
    quickReply: { items: [
      { type: 'action', action: { type: 'camera', label: '拍照' } },
      { type: 'action', action: { type: 'cameraRoll', label: '選照片' } },
      { type: 'action', action: { type: 'postback', label: '取消', data: 'act=rp_cancel', displayText: '取消報修' } },
    ] },
  }]);
}

async function repairSubmit(ch: Channel, uid: string, text: string, token: string) {
  const s = await getSession(ch, uid);
  if (s?.state !== 'REPAIR') return replyText(ch, token, '報修已逾時，請重新點選單的「報修」。');
  const photos: string[] = s.data.photos ?? [];
  const desc = text.trim().slice(0, 1000);
  if (!desc && !photos.length) return replyText(ch, token, '請描述問題或傳照片');
  const t = await tenantWithContract(ch, uid);
  const c = t?.contracts.find((x) => x.status === 'ACTIVE') ?? t?.contracts[0];
  if (!t || !c) {
    await clearSession(ch, uid);
    return notBound(ch, token);
  }
  const category: string = s.data.category ?? '其他';
  const title = `${category}：${(desc || '（見照片）').replace(/\s+/g, ' ').slice(0, 24)}`;
  const { classifyMaintenance } = await import('./aiService');
  const ai = await classifyMaintenance(title, desc || category);
  const req = await prisma.maintenanceRequest.create({
    data: {
      unitId: c.unitId, tenantId: t.id, title, description: desc || '（租客只傳了照片）',
      priority: ai.priority, category: category === '其他' ? ai.category : category, aiClassified: ai.aiClassified,
      photos, source: 'LINE',
    },
  });
  await clearSession(ch, uid);
  const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
  await reply(ch, token, [flex('✅ 已收到報修', card({
    title: '✅ 已收到報修',
    subtitle: '房東安排好時間會再通知您',
    tone: 'success',
    body: [
      row('單號', req.id.slice(-6).toUpperCase()),
      row('物件', room),
      row('類別', req.category ?? category),
      row('緊急程度', PRIORITY_LABEL[req.priority] ?? '一般'),
      ...(photos.length ? [row('照片', `${photos.length} 張`)] : []),
      ...(desc ? [txt(desc, { size: 'xs', color: '#6B7280', margin: 'md' })] : []),
    ],
  }))], `✅ 已收到報修（${room}），房東安排好時間會再通知您。`);
  await notifyLandlordRepair(req.id);
}

/** 報修卡片給房東：直接選維修時間 */
export async function notifyLandlordRepair(id: string) {
  const r = await prisma.maintenanceRequest.findUnique({ where: { id }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!r) return false;
  if (!(await isOn(r.unit.property.userId, 'repair'))) return false;
  const room = `${r.unit.property.name} ${r.unit.unitNumber}`;
  const tomorrow10 = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(Date.now() + 864e5))}T10:00:00+08:00`);
  const text = `🔧 新報修（LINE）\n\n物件：${room}\n租客：${r.tenant?.name ?? '—'}\n類別：${r.category ?? '—'}\n緊急程度：${PRIORITY_LABEL[r.priority]}\n\n${r.description}\n\n${APP()}/maintenance`;
  return sendLandlordMessages(r.unit.property.userId, [flex(`🔧 新報修：${room} ${r.title}`, card({
    title: '🔧 新報修',
    subtitle: `${room}・${r.tenant?.name ?? ''}`,
    tone: r.priority === 'HIGH' ? 'danger' : 'warning',
    body: [
      row('項目', r.title),
      row('類別', r.category ?? '—'),
      row('緊急程度', PRIORITY_LABEL[r.priority], { bold: true, color: r.priority === 'HIGH' ? '#B91C1C' : undefined }),
      ...(r.photos.length ? [row('照片', `${r.photos.length} 張`)] : []),
      txt(r.description, { size: 'xs', color: '#6B7280', margin: 'md' }),
    ],
    buttons: [
      dateTimeButton('安排維修時間', `act=mt_sched&id=${r.id}`, pickerTime(tomorrow10), pickerTime(new Date())),
      ...(r.photos.length ? [uriButton('看照片', `${APP()}/api${r.photos[0]}`, false)] : []),
      pbButton('已修好', `act=mt_done&id=${r.id}`, false, '已修好'),
    ],
    note: '選好時間會自動排進行事曆並通知租客',
  }))], text);
}

// ── 報修（房東）────────────────────────────────────────────────
async function maintenanceAction(ch: Channel, uid: string, act: string, id: string, datetime: string | undefined, token: string) {
  const ll = await landlordOf(ch, uid, 'maintenance');
  if (!ll) return;
  if (ll.denied) return replyText(ch, token, '⚠️ 您沒有報修權限');
  const r = await prisma.maintenanceRequest.findFirst({ where: { id, unit: { property: { userId: ll.ownerId } } }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!r) return replyText(ch, token, '找不到這張報修單（可能已刪除）');
  const room = `${r.unit.property.name} ${r.unit.unitNumber}`;

  if (act === 'mt_sched') {
    if (r.status === 'COMPLETED' || r.status === 'CANCELLED') return replyText(ch, token, '這張報修單已經結案了');
    const at = datetime && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(datetime) ? new Date(`${datetime}:00+08:00`) : null;
    if (!at || isNaN(at.getTime())) return replyText(ch, token, '時間格式不正確，請再選一次');
    await scheduleMaintenance(ll.ownerId, ll.userId, r.id, at);
    const tenantNotified = !!r.tenantId && (await notifyTenantSchedule(r.id));
    await reply(ch, token, [flex('已安排維修時間', card({
      title: '📅 已安排維修',
      subtitle: room,
      tone: 'success',
      body: [
        row('項目', r.title),
        row('時間', when(at), { bold: true }),
        row('租客', r.tenant ? `${r.tenant.name}${tenantNotified ? '（已 LINE 通知）' : '（未綁 LINE，請自行聯絡）'}` : '—'),
        txt('已排進行事曆，前 1 小時會提醒您。', { size: 'xs', color: '#6B7280', margin: 'md' }),
      ],
      buttons: [
        dateTimeButton('改時間', `act=mt_sched&id=${r.id}`, pickerTime(at), pickerTime(new Date()), false),
        pbButton('已修好', `act=mt_done&id=${r.id}`, true, '已修好'),
      ],
    }))], `已安排維修：${room} ${when(at)}`);
    return;
  }

  // 已修好
  if (r.status === 'COMPLETED') return replyText(ch, token, '這張報修單已經標記完成了');
  await prisma.maintenanceRequest.update({ where: { id: r.id }, data: { status: 'COMPLETED', resolvedAt: new Date() } });
  await prisma.calendarEvent.updateMany({ where: { maintenanceId: r.id }, data: { done: true } });
  const asked = await onMaintenanceCompleted(r.id);
  await replyText(ch, token, `✅ 已標記完成\n\n物件：${room}\n項目：${r.title}${asked ? '\n\n已請租客評分，結果會再通知您。' : ''}\n\n要記錄維修費用請到後台：\n${APP()}/maintenance`);
}

/** 排維修時間：建立／更新行事曆行程，報修單改成處理中 */
export async function scheduleMaintenance(ownerId: string, byUserId: string, id: string, at: Date) {
  const r = await prisma.maintenanceRequest.findUniqueOrThrow({ where: { id }, include: { unit: true } });
  await prisma.maintenanceRequest.update({ where: { id }, data: { status: 'IN_PROGRESS', scheduledAt: at } });
  const ev = await prisma.calendarEvent.findFirst({ where: { maintenanceId: id, userId: ownerId } });
  const data = {
    title: `維修：${r.title}`.slice(0, 80), type: 'REPAIR', startAt: at, allDay: false, done: false, remindedAt: null,
    propertyId: r.unit.propertyId, unitId: r.unitId, tenantId: r.tenantId, remindMinutes: 60, notifyTenant: !!r.tenantId,
    notes: `報修單 ${id.slice(-6).toUpperCase()}：${r.description}`.slice(0, 1000),
  };
  if (ev) await prisma.calendarEvent.update({ where: { id: ev.id }, data });
  else await prisma.calendarEvent.create({ data: { ...data, userId: ownerId, createdBy: byUserId, maintenanceId: id } });
}

async function notifyTenantSchedule(id: string) {
  const r = await prisma.maintenanceRequest.findUnique({ where: { id }, include: { unit: { include: { property: true } } } });
  if (!r?.tenantId || !r.scheduledAt) return false;
  if (!(await isOn(r.unit.property.userId, 'repair'))) return false;
  const room = `${r.unit.property.name} ${r.unit.unitNumber}`;
  return sendTenantMessages(r.tenantId, [flex(`🔧 維修時間：${when(r.scheduledAt)}`, card({
    title: '🔧 維修時間已安排',
    subtitle: room,
    tone: 'info',
    body: [
      row('項目', r.title),
      row('時間', when(r.scheduledAt), { bold: true, big: true }),
      txt('前 1 小時會再提醒您，請留人在家或告知房東如何進門。', { size: 'xs', color: '#6B7280', margin: 'md' }),
    ],
    buttons: [pbButton('這個時間不方便', `act=mt_busy&id=${r.id}`, false, '這個時間不方便')],
  }))], `🔧 維修時間已安排\n\n${room}\n項目：${r.title}\n時間：${when(r.scheduledAt)}`);
}

async function maintenanceBusy(ch: Channel, uid: string, id: string, token: string) {
  const r = await prisma.maintenanceRequest.findFirst({ where: { id, tenant: { lineUserId: uid } }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!r || !r.scheduledAt) return;
  const room = `${r.unit.property.name} ${r.unit.unitNumber}`;
  await sendLandlordMessages(r.unit.property.userId, [flex('租客表示維修時間不方便', card({
    title: '⏰ 維修時間要改',
    subtitle: `${room}・${r.tenant?.name ?? ''}`,
    tone: 'warning',
    body: [row('項目', r.title), row('原定時間', when(r.scheduledAt)), txt('租客表示這個時間不方便，請重新選時間。', { size: 'xs', color: '#6B7280', margin: 'md' })],
    buttons: [dateTimeButton('重新安排時間', `act=mt_sched&id=${r.id}`, pickerTime(r.scheduledAt), pickerTime(new Date()))],
  }))], `⏰ 租客表示維修時間不方便：${room} ${r.title}，原定 ${when(r.scheduledAt)}`);
  await replyText(ch, token, '✅ 已通知房東重新安排時間\n\n也可以直接在這裡留言告訴房東方便的時段。');
}

/** 報修完成（LINE 或後台）→ 請租客評分 */
export async function onMaintenanceCompleted(id: string) {
  const r = await prisma.maintenanceRequest.findUnique({ where: { id }, include: { unit: { include: { property: true } } } });
  if (!r?.tenantId || r.rating) return false;
  if (!(await isOn(r.unit.property.userId, 'repairRating'))) return false;
  const stars = [5, 4, 3, 2, 1];
  return sendTenantMessages(r.tenantId, [{
    ...flex('✅ 維修完成，請幫我們評分', card({
      title: '✅ 維修完成',
      subtitle: `${r.unit.property.name} ${r.unit.unitNumber}`,
      tone: 'success',
      body: [row('項目', r.title), txt('請問這次維修還滿意嗎？點下方星星評分（沒修好也可以直接留言告訴房東）。', { size: 'xs', color: '#6B7280', margin: 'md' })],
    })),
    quickReply: { items: stars.map((s) => ({ type: 'action' as const, action: { type: 'postback' as const, label: '⭐'.repeat(s), data: `act=mt_rate&id=${r.id}&s=${s}`, displayText: `${'⭐'.repeat(s)}（${s} 分）` } })) },
  } as Msg], `✅ 維修完成：${r.title}`);
}

async function maintenanceRate(ch: Channel, uid: string, id: string, s: number, token: string) {
  if (!(s >= 1 && s <= 5)) return;
  const r = await prisma.maintenanceRequest.findFirst({ where: { id, tenant: { lineUserId: uid } }, include: { tenant: true, unit: { include: { property: true } } } });
  if (!r) return;
  if (r.rating) return replyText(ch, token, '已經評分過了，謝謝您！');
  await prisma.maintenanceRequest.update({ where: { id }, data: { rating: s, ratedAt: new Date() } });
  await replyText(ch, token, s >= 4 ? '🙏 謝謝您的評分！' : '🙏 謝謝您的回饋\n\n已轉告房東，有任何問題可以直接在這裡留言。');
  if (s <= 3) {
    await sendLandlordMessage(r.unit.property.userId, `⚠️ 租客對維修不太滿意\n\n物件：${r.unit.property.name} ${r.unit.unitNumber}\n租客：${r.tenant?.name ?? ''}\n項目：${r.title}\n評分：${'⭐'.repeat(s)}（${s} 分）\n\n建議主動關心一下：\n${APP()}/messages?tenant=${r.tenantId}`);
  }
}

// ── 轉帳回報（房東）──────────────────────────────────────────
async function transferAction(ch: Channel, uid: string, act: string, id: string, reason: string | null, token: string) {
  const ll = await landlordOf(ch, uid, 'finance');
  if (!ll) return;
  if (ll.denied) return replyText(ch, token, '⚠️ 您沒有帳務權限');
  const tc = await import('../controllers/transferReportController');

  if (act === 'tr_ok') {
    const r = await tc.applyTransferReport(id, ll.ownerId);
    if (!r.ok) {
      await reply(ch, token, [flex('無法確認入帳', card({
        title: '⚠️ 無法確認入帳', tone: 'warning',
        body: [txt(r.error, { color: '#1F2937' })],
        buttons: [uriButton('到後台處理', `${APP()}/finance/transfers`)],
      }))], `⚠️ ${r.error}`);
      return;
    }
    const rp = await prisma.transferReport.findUnique({ where: { id }, include: { tenant: true } });
    await reply(ch, token, [flex('✅ 已確認入帳', card({
      title: '✅ 已確認入帳',
      subtitle: r.rentStatus === 'PAID' ? '本期已繳清' : '部分繳款',
      tone: 'success',
      body: [
        row('租客', rp?.tenant.name ?? ''),
        row('金額', NT(Number(rp?.amount ?? 0)), { bold: true }),
        row('收據', r.lineSent ? '已用 LINE 傳給租客' : '租客未綁 LINE，未傳送'),
      ],
    }))], '✅ 已確認入帳');
    return;
  }
  if (act === 'tr_no') {
    const rp = await prisma.transferReport.findFirst({ where: { id, userId: ll.ownerId }, include: { tenant: true } });
    if (!rp || rp.status !== 'PENDING') return replyText(ch, token, '這筆回報已經處理過了');
    await reply(ch, token, [{
      type: 'text',
      text: `要退回 ${rp.tenant.name} 的轉帳回報（${NT(Number(rp.amount))}）嗎？請選原因，系統會 LINE 告知租客：`,
      quickReply: { items: [
        { type: 'action', action: { type: 'postback', label: '查無此筆入帳', data: `act=tr_rej&id=${id}&r=1`, displayText: '查無此筆入帳' } },
        { type: 'action', action: { type: 'postback', label: '入帳金額不符', data: `act=tr_rej&id=${id}&r=2`, displayText: '入帳金額不符' } },
        { type: 'action', action: { type: 'uri', label: '到後台處理', uri: `${APP()}/finance/transfers` } },
      ] },
    }]);
    return;
  }
  // tr_rej
  const why = reason === '2' ? '確認入帳金額與回報不符' : '查無此筆入帳';
  const r = await tc.rejectReport(id, ll.ownerId, why);
  if (!r.ok) return replyText(ch, token, r.error);
  await replyText(ch, token, `已退回\n\n租客：${r.tenantName}\n金額：${NT(r.amount)}\n原因：${why}${r.lineSent ? '\n\n已 LINE 通知租客' : '\n\n租客未綁 LINE，請自行聯絡'}`);
}

// ── 續約（房東）──────────────────────────────────────────────
async function renewalAction(ch: Channel, uid: string, act: string, id: string, q: URLSearchParams, token: string) {
  const ll = await landlordOf(ch, uid, 'contracts');
  if (!ll) return;
  if (ll.denied) return replyText(ch, token, '⚠️ 您沒有合約權限');
  if (act === 'rn_cancel') return replyText(ch, token, '好的，先不處理。之後也可以到後台合約頁決定。');
  const rs = await import('./renewalService');
  const c = await rs.loadRenewalContract(id, ll.ownerId);
  if (!c) return replyText(ch, token, '找不到這份合約');
  if (c.renewal) return replyText(ch, token, `這份合約已經續約了（${ymd(c.renewal.startDate)} 起）`);
  if (c.renewalStatus === 'DECLINED') return replyText(ch, token, '這份合約已經設定不續約了');
  const rent = Math.round(Number(q.get('rent')));

  if (act === 'rn_pick') {
    if (!(rent > 0)) return;
    return reply(ch, token, [rs.renewalConfirmFlex(c, rent)], `確定以 ${NT(rent)} 續約嗎？`);
  }
  if (act === 'rn_ok') {
    if (!(rent > 0)) return;
    const r = await rs.renewContract(ll.ownerId, id, { monthlyRent: rent });
    if (!r.ok) return replyText(ch, token, `⚠️ ${r.error}`);
    await reply(ch, token, [flex('✅ 已建立續約', card({
      title: '✅ 已建立續約',
      subtitle: `${r.tenantName}・${r.room}`,
      tone: 'success',
      body: [
        row('新租期', `${ymd(r.start)}～${ymd(r.end)}`),
        row('月租金', NT(r.rent), { bold: true }),
        row('簽署連結', r.sent ? '已 LINE 傳給租客' : '租客未綁 LINE，請轉傳連結'),
        txt('租客簽完會通知您；起租日當天自動生效並開始產生帳單。', { size: 'xs', color: '#6B7280', margin: 'md' }),
      ],
      buttons: r.sent ? [uriButton('查看合約', `${APP()}/contracts`, false)] : [uriButton('開啟簽署連結（可轉傳）', r.signUrl)],
    }))], `✅ 已建立續約：${r.tenantName} ${ymd(r.start)}～${ymd(r.end)} ${NT(r.rent)}`);
    return;
  }
  if (act === 'rn_no') return reply(ch, token, [rs.declineConfirmFlex(c)], '確定不續約嗎？');
  if (act === 'rn_dec') {
    const r = await rs.declineRenewal(ll.ownerId, id, q.get('n') === '1', ll.userId);
    if (!r.ok) return replyText(ch, token, `⚠️ ${r.error}`);
    await reply(ch, token, [flex('已設定不續約', card({
      title: '🚪 已設定不續約',
      subtitle: `${r.tenantName}・${r.room}`,
      tone: 'brand',
      body: [
        row('到期日', ymd(r.endDate)),
        row('租客', q.get('n') === '1' ? (r.tenantNotified ? '已 LINE 通知' : '未綁 LINE，請自行告知') : '尚未通知'),
        txt('已在行事曆排好「退租點交」與「刊登空房」提醒。', { size: 'xs', color: '#6B7280', margin: 'md' }),
      ],
      buttons: [uriButton('建立空房刊登', `${APP()}/listings`), uriButton('看行事曆', `${APP()}/calendar`, false)],
    }))], `已設定不續約：${r.tenantName}，到期日 ${ymd(r.endDate)}`);
  }
}

export { forwardTenantMessage, boundTenants };
