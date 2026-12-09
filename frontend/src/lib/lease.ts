// 租約、帳單的顯示工具（與後端 rentService 的規則一致）

export const CYCLES: { value: number; label: string }[] = [
  { value: 1, label: '月繳' },
  { value: 2, label: '雙月繳' },
  { value: 3, label: '季繳' },
  { value: 6, label: '半年繳' },
  { value: 12, label: '年繳' },
];
export const cycleLabel = (n?: number | null) => CYCLES.find((c) => c.value === (n || 1))?.label ?? '月繳';

/** 不定期租約的 endDate 存 2099-12-31 */
export const isOpenEnd = (d?: string | null) => !!d && new Date(d).getUTCFullYear() >= 2099;
export const endLabel = (c: { endDate: string; openEnded?: boolean }) =>
  c.openEnded || isOpenEnd(c.endDate) ? '不定期' : new Date(c.endDate).toLocaleDateString('zh-TW');

/** 帳期：2026/10 或 2026/10～12 */
export function periodLabel(r: { year: number; month: number; months?: number | null }) {
  const n = r.months ?? 1;
  const p2 = (x: number) => String(x).padStart(2, '0');
  if (n <= 1) return `${r.year}/${p2(r.month)}`;
  const idx = r.year * 12 + r.month - 1 + n - 1;
  const ey = Math.floor(idx / 12);
  return `${r.year}/${p2(r.month)}～${ey !== r.year ? `${ey}/` : ''}${p2((idx % 12) + 1)}`;
}

export const FEE_ITEMS = ['管理費', '水費', '瓦斯費', '網路費'];
export const EQUIP_CATEGORIES = ['家具', '家電', '衛浴', '鑰匙', '門禁', '遙控', '其他'];
export const EQUIP_CONDITIONS = ['正常', '堪用', '需維修', '未知'];
export const COMMON_EQUIPMENT: Record<string, string[]> = {
  家具: ['床', '床墊', '衣櫃', '書桌', '椅子', '沙發', '鞋櫃'],
  家電: ['冷氣', '冰箱', '洗衣機', '電視', '熱水器', '微波爐', '除濕機'],
  衛浴: ['馬桶', '洗手台', '淋浴設備', '浴缸'],
  鑰匙: ['大門鑰匙', '房門鑰匙', '信箱鑰匙'],
  門禁: ['門禁卡', '感應扣'],
  遙控: ['冷氣遙控器', '電視遙控器', '鐵捲門遙控器'],
};

export const SUBSIDY_STATUS: Record<string, string> = { NONE: '未申請', APPLYING: '申請中', APPROVED: '已核定', REJECTED: '未通過', ENDED: '已結束' };

export const PAY_METHOD: Record<string, string> = {
  CREDIT: '預繳抵扣', TRANSFER: '轉帳', CASH: '現金', VIRTUAL_ACCOUNT: '虛擬帳號', OTHER: '其他',
};

export const money = (n: number | string | null | undefined) => `NT$${Math.round(Number(n ?? 0)).toLocaleString()}`;
export const errMsg = (e: any, fallback = '操作失敗，請稍後再試') => e?.response?.data?.error ?? fallback;
