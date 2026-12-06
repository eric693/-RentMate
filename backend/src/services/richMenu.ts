import fs from 'fs';
import path from 'path';
import * as line from '@line/bot-sdk';
import type { Channel } from './lineService';

// LINE 圖文選單（聊天室下方的六格按鈕）
// 圖片：backend/assets/richmenu.jpg（原始檔 richmenu.html，改完用瀏覽器截 2500×1686）
// 名稱含版本號：改了版面或按鈕就把 v 加一，系統啟動時會自動換新

export const RICH_MENU_NAME = 'RentMate 租客選單 v1';
const IMAGE = path.join(__dirname, '../../assets/richmenu.jpg');

const W = [833, 834, 833];
const H = 843;
const ITEMS: { k: string; label: string }[] = [
  { k: 'bill', label: '查帳單' },
  { k: 'paid', label: '我已轉帳' },
  { k: 'repair', label: '我要報修' },
  { k: 'contract', label: '我的合約' },
  { k: 'contact', label: '聯絡房東' },
  { k: 'help', label: '使用說明' },
];

function areas(): line.messagingApi.RichMenuArea[] {
  return ITEMS.map((it, i) => {
    const col = i % 3;
    const rowIdx = Math.floor(i / 3);
    return {
      bounds: { x: W.slice(0, col).reduce((a, b) => a + b, 0), y: rowIdx * H, width: W[col], height: H },
      action: { type: 'postback', data: `act=menu&k=${it.k}`, displayText: it.label, label: it.label },
    };
  });
}

export type RichMenuStatus = { ok: boolean; id?: string; created?: boolean; error?: string };

/** 確保這個官方帳號的預設選單是最新版；force 時一律重建 */
export async function ensureRichMenu(ch: Channel, force = false, onlyIfOurs = false): Promise<RichMenuStatus> {
  try {
    const { richmenus } = await ch.client.getRichMenuList();
    // 只升級已經套用過 RentMate 選單的帳號（不動房東自己在 LINE 後台做的選單）
    if (onlyIfOurs && !richmenus.some((m) => m.name.startsWith('RentMate'))) return { ok: true, created: false };
    let defaultId: string | null = null;
    try { defaultId = (await ch.client.getDefaultRichMenuId()).richMenuId; } catch { /* 沒有預設選單時 LINE 回 404 */ }
    const current = richmenus.find((m) => m.name === RICH_MENU_NAME && m.richMenuId === defaultId);
    if (current && !force) return { ok: true, id: current.richMenuId, created: false };

    const { richMenuId } = await ch.client.createRichMenu({
      size: { width: 2500, height: 1686 },
      selected: true,
      name: RICH_MENU_NAME,
      chatBarText: '功能選單',
      areas: areas(),
    });
    const blob = new line.messagingApi.MessagingApiBlobClient({ channelAccessToken: ch.token });
    await blob.setRichMenuImage(richMenuId, new Blob([fs.readFileSync(IMAGE)], { type: 'image/jpeg' }));
    await ch.client.setDefaultRichMenu(richMenuId);
    // 清掉系統之前建的舊選單（不動房東在 LINE 後台自己做的）
    for (const m of richmenus) {
      if (m.name.startsWith('RentMate') && m.richMenuId !== richMenuId) await ch.client.deleteRichMenu(m.richMenuId).catch(() => {});
    }
    return { ok: true, id: richMenuId, created: true };
  } catch (err: any) {
    const msg = err?.body ? String(err.body).slice(0, 200) : err?.message ?? String(err);
    console.error('[richmenu] 套用失敗', msg);
    return { ok: false, error: msg };
  }
}

/** 只查狀態，不改 */
export async function richMenuStatus(ch: Channel): Promise<{ applied: boolean; name?: string }> {
  try {
    const id = (await ch.client.getDefaultRichMenuId()).richMenuId;
    const m = await ch.client.getRichMenu(id);
    return { applied: m.name === RICH_MENU_NAME, name: m.name };
  } catch {
    return { applied: false };
  }
}
