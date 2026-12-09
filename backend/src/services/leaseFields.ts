// 租約的附加欄位（共同承租人、租金補貼）與房間設備、預設費用的格式檢查。
// 這些都存成 JSON，進資料庫前一律在這裡清乾淨。

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime());

export interface CoTenant { name: string; phone: string; idNumber: string; relation: string; signer: boolean }

export function cleanCoTenants(input: unknown): CoTenant[] | string {
  if (input == null || input === '') return [];
  if (!Array.isArray(input)) return '其他承租人格式不正確';
  if (input.length > 10) return '其他承租人最多 10 位';
  const out: CoTenant[] = [];
  for (const t of input as any[]) {
    const name = str(t?.name, 30);
    const phone = str(t?.phone, 20);
    if (!name && !phone) continue;
    if (!name) return '其他承租人要填姓名';
    const idNumber = str(t?.idNumber, 12).toUpperCase();
    if (idNumber && !/^[A-Z0-9]{8,12}$/.test(idNumber)) return `${name} 的身分證字號格式不正確`;
    out.push({ name, phone, idNumber, relation: str(t?.relation, 20), signer: t?.signer !== false });
  }
  return out;
}

export const SUBSIDY_STATUS: Record<string, string> = { NONE: '未申請', APPLYING: '申請中', APPROVED: '已核定', REJECTED: '未通過', ENDED: '已結束' };

export interface Subsidy { status: string; amount: number | null; start: string | null; end: string | null; payout: string; disclose: boolean; note: string }

export function cleanSubsidy(input: unknown): Subsidy | null | string {
  if (input == null || input === '') return null;
  if (typeof input !== 'object') return '租金補貼格式不正確';
  const s = input as any;
  const status = SUBSIDY_STATUS[s.status] ? String(s.status) : 'NONE';
  if (status === 'NONE' && !s.amount && !s.note) return null;
  const amount = s.amount === '' || s.amount == null ? null : Number(s.amount);
  if (amount != null && (!Number.isFinite(amount) || amount < 0 || amount > 100000)) return '補貼金額不正確';
  const start = str(s.start, 10) || null;
  const end = str(s.end, 10) || null;
  if ((start && !isDay(start)) || (end && !isDay(end))) return '補貼起訖日格式不正確';
  if (start && end && end < start) return '補貼迄日要晚於起日';
  return {
    status, amount: amount == null ? null : Math.round(amount), start, end,
    payout: ['TENANT', 'LANDLORD'].includes(s.payout) ? s.payout : 'TENANT',
    disclose: !!s.disclose, note: str(s.note, 200),
  };
}

// ── 房間設備 ─────────────────────────────────────────────
export const EQUIP_CATEGORIES = ['家具', '家電', '衛浴', '鑰匙', '門禁', '遙控', '其他'];
export const EQUIP_CONDITIONS = ['正常', '堪用', '需維修', '未知'];

export interface Equipment { id: string; name: string; category: string; qty: number; condition: string; photos: string[]; note: string }

/** photos 只收 /uploads/units/ 底下、由我們自己存的路徑；新照片（data URL）由 controller 先存檔再換成路徑 */
export function cleanEquipment(input: unknown): Equipment[] | string {
  if (input == null || input === '') return [];
  if (!Array.isArray(input)) return '設備清單格式不正確';
  if (input.length > 100) return '設備最多 100 項';
  const out: Equipment[] = [];
  for (const e of input as any[]) {
    const name = str(e?.name, 30);
    if (!name) continue;
    const qty = e?.qty === '' || e?.qty == null ? 1 : Number(e.qty);
    if (!Number.isInteger(qty) || qty < 0 || qty > 999) return `「${name}」數量要是 0～999 的整數`;
    const photos = Array.isArray(e?.photos) ? (e.photos as unknown[]).map(String).filter((p) => /^\/uploads\/units\/[\w.-]+$/.test(p)).slice(0, 5) : [];
    out.push({
      id: /^[\w-]{4,40}$/.test(String(e?.id ?? '')) ? String(e.id) : Math.random().toString(36).slice(2, 12),
      name,
      category: EQUIP_CATEGORIES.includes(e?.category) ? e.category : '其他',
      qty,
      condition: EQUIP_CONDITIONS.includes(e?.condition) ? e.condition : '正常',
      photos,
      note: str(e?.note, 100),
    });
  }
  return out;
}

export interface FeeDefault { name: string; amount: number }

export function cleanFeeDefaults(input: unknown): FeeDefault[] | string {
  if (input == null || input === '') return [];
  if (!Array.isArray(input)) return '預設費用格式不正確';
  if (input.length > 20) return '預設費用最多 20 項';
  const out: FeeDefault[] = [];
  for (const f of input as any[]) {
    const name = str(f?.name, 20);
    const raw = f?.amount;
    if (!name && (raw === '' || raw == null)) continue;
    if (!name) return '預設費用要填名稱';
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) return `「${name}」金額不能是負數或空白`;
    out.push({ name, amount: Math.round(amount) });
  }
  return out;
}

// ── 物業的費用負擔設定 ─────────────────────────────────────
export const FEE_ITEMS = ['管理費', '水費', '瓦斯費', '網路費'];
export interface FeeSetting { bearer: 'LANDLORD' | 'TENANT' | 'SPLIT'; collect: 'SELF' | 'LANDLORD'; billing: 'ACTUAL' | 'FIXED'; note: string }

export function cleanFeeSettings(input: unknown): Record<string, FeeSetting> | string {
  if (input == null || input === '') return {};
  if (typeof input !== 'object' || Array.isArray(input)) return '費用設定格式不正確';
  const out: Record<string, FeeSetting> = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    const name = str(k, 20);
    if (!name || !v || typeof v !== 'object') continue;
    if (Object.keys(out).length >= 20) break;
    out[name] = {
      bearer: ['LANDLORD', 'TENANT', 'SPLIT'].includes(v.bearer) ? v.bearer : 'TENANT',
      collect: v.collect === 'LANDLORD' ? 'LANDLORD' : 'SELF',
      billing: v.billing === 'FIXED' ? 'FIXED' : 'ACTUAL',
      note: str(v.note, 60),
    };
  }
  return out;
}

/** 依物業設定決定這項費用算收入還是代收代付：房東代收、實報實銷 → 代收代付 */
export function feeKindFor(settings: unknown, name: string): 'INCOME' | 'PASS' {
  const s = settings && typeof settings === 'object' ? (settings as any)[name] : null;
  return s && s.collect === 'LANDLORD' && s.billing === 'ACTUAL' ? 'PASS' : 'INCOME';
}

export const BEARER_TEXT = (s: FeeSetting) =>
  s.bearer === 'LANDLORD' ? '由甲方（出租人）負擔'
    : s.bearer === 'SPLIT' ? `由甲乙雙方分擔${s.note ? `（${s.note}）` : ''}`
      : s.collect === 'LANDLORD' ? `由乙方（承租人）負擔，甲方代收${s.billing === 'ACTUAL' ? '，依實際帳單金額收取' : '，按約定固定金額收取'}`
        : '由乙方（承租人）負擔，自行繳納';
