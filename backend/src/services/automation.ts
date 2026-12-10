import { prisma } from '../app';

// LINE 自動化開關（每位房東各自設定，後台「設定 → LINE 自動通知」）
// 每一項都會用到 LINE 訊息額度；關掉後該功能不再自動發送（後台資料照常記錄）。

export const AUTOMATIONS = [
  // key, 標題, 說明, 誰會收到, 預設
  { key: 'onlinePaid', group: '收款', label: '線上繳費成功通知', desc: '房客用信用卡／ATM／超商線上繳費成功、自動入帳後通知您', to: '房東', def: true },
  { key: 'transferCard', group: '收款', label: '轉帳回報通知', desc: '租客回報已轉帳時，傳卡片給您，可直接按「確認入帳」', to: '房東', def: true },
  { key: 'vaCredit', group: '收款', label: '無帳單入帳轉預繳餘額', desc: '虛擬帳號收到錢、但這份合約已經沒有未繳帳單時，整筆記成預繳餘額並自動抵下一期（關閉時列在對帳頁待人工處理）', to: '房東', def: false },
  { key: 'receipt', group: '收款', label: '繳費收據', desc: '入帳後自動傳電子收據給租客（可下載 PDF）', to: '租客', def: true },
  { key: 'monthlyReport', group: '報表', label: '月結報表', desc: '每月 1 日 09:30 傳上月收租率、未繳名單、收支給您', to: '房東', def: true },
  { key: 'weeklyAgenda', group: '報表', label: '每週行程摘要', desc: '每週一 08:30 傳本週行程、收租日、到期合約', to: '房東', def: true },
  { key: 'repair', group: '報修', label: '報修通知', desc: '租客 LINE 報修時傳卡片給您；排好維修時間時通知租客', to: '房東・租客', def: true },
  { key: 'repairRating', group: '報修', label: '維修完成評分', desc: '報修完成後請租客給 1～5 星評分', to: '租客', def: true },
  { key: 'tenantForward', group: '訊息', label: '租客留言通知', desc: '租客在 LINE 留言或傳照片時通知您（訊息中心照常記錄）', to: '房東', def: true },
  { key: 'unboundRemind', group: '訊息', label: '未綁定 LINE 提醒', desc: '簽約 3 天後租客還沒綁定，提醒您並附可轉傳的邀請', to: '房東', def: true },
  { key: 'renewalAsk', group: '合約', label: '續約詢問', desc: '到期前 60 天問您要不要續約（可直接在 LINE 選條件）', to: '房東', def: true },
  { key: 'renewalSignRemind', group: '合約', label: '續約簽署提醒', desc: '續約還沒簽，起租前 14、3 天提醒租客', to: '租客', def: true },
  { key: 'moveInGuide', group: '合約', label: '入住須知', desc: '租客綁定 LINE 時自動傳入住須知（內容在下方編輯）', to: '租客', def: true },
  { key: 'moveOut', group: '合約', label: '退租須知與預約點交', desc: '不續約的租約到期前 7 天傳退租須知，讓租客預約點交時間', to: '租客', def: true },
  { key: 'depositNotice', group: '合約', label: '押金退還通知', desc: '退押完成時通知租客退款明細', to: '租客', def: true },
  { key: 'taskDigest', group: '任務', label: '每日待辦提醒', desc: '每天 08:00 把今天到期和已逾期的任務傳給負責人（沒指派的傳給您）', to: '房東・員工', def: true },
  { key: 'parcel', group: '包裹', label: '包裹到貨通知', desc: '管理室登記代收包裹時通知房客；放超過 3 天沒領會再提醒', to: '租客', def: true },
  { key: 'meter', group: '電費', label: '抄表', desc: '每月請租客拍電表回報度數，您確認後自動算電費併入下期帳單', to: '房東・租客', def: false },
] as const;

export type AutomationKey = (typeof AUTOMATIONS)[number]['key'];
export interface GuideItem { title: string; body: string }

const cache = new Map<string, { at: number; v: Awaited<ReturnType<typeof load>> }>();
const TTL = 30_000;

async function load(ownerId: string) {
  const s = await prisma.automationSetting.findUnique({ where: { userId: ownerId } });
  const raw = (s?.flags ?? {}) as Record<string, unknown>;
  const flags = Object.fromEntries(AUTOMATIONS.map((a) => [a.key, typeof raw[a.key] === 'boolean' ? (raw[a.key] as boolean) : a.def])) as Record<AutomationKey, boolean>;
  return {
    flags,
    meterPrice: s?.meterPrice != null ? Number(s.meterPrice) : null,
    meterDay: s?.meterDay ?? 25,
    moveInGuide: (Array.isArray(s?.moveInGuide) ? s!.moveInGuide : []) as unknown as GuideItem[],
    moveOutGuide: (Array.isArray(s?.moveOutGuide) ? s!.moveOutGuide : []) as unknown as GuideItem[],
  };
}

export async function getAutomation(ownerId: string) {
  const c = cache.get(ownerId);
  if (c && Date.now() - c.at < TTL) return c.v;
  const v = await load(ownerId);
  cache.set(ownerId, { at: Date.now(), v });
  return v;
}

export async function isOn(ownerId: string, key: AutomationKey) {
  return (await getAutomation(ownerId)).flags[key];
}

export function invalidateAutomation(ownerId: string) {
  cache.delete(ownerId);
}

/** 抄表需要電價才能開 */
export function cleanGuide(v: unknown): GuideItem[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x: any) => ({ title: String(x?.title ?? '').trim().slice(0, 40), body: String(x?.body ?? '').trim().slice(0, 1000) }))
    .filter((x) => x.title && x.body)
    .slice(0, 10);
}

export const GUIDE_TEMPLATES: { moveIn: GuideItem[]; moveOut: GuideItem[] } = {
  moveIn: [
    { title: '📶 Wi-Fi', body: '網路名稱：\n密碼：' },
    { title: '🗑️ 垃圾與資源回收', body: '垃圾車時間：\n回收日：\n地點：' },
    { title: '💰 繳費方式', body: '每月繳租日前轉帳到帳單上的帳號，轉帳後在選單按「我已轉帳」回報即可。' },
    { title: '🚨 緊急聯絡', body: '房東電話：\n管理室：\n水電師傅：' },
    { title: '📋 生活公約', body: '晚上 10 點後請降低音量；公共區域請保持整潔；禁止在室內吸菸。' },
  ],
  moveOut: [
    { title: '🧹 清潔與復原', body: '請將房間清潔、垃圾清空，自行添購的物品請帶走，牆面釘孔請先告知。' },
    { title: '💡 水電結算', body: '點交當天會一起抄電表，結清最後一期水電費。' },
    { title: '🔑 鑰匙歸還', body: '點交時請歸還所有鑰匙、磁扣與遙控器。' },
    { title: '💰 押金退還', body: '點交確認屋況無誤後，押金扣除未結費用會在 7 天內退還到您指定的帳戶。' },
  ],
};
