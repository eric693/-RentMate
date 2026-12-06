"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RICH_MENU_NAME = void 0;
exports.ensureRichMenu = ensureRichMenu;
exports.richMenuStatus = richMenuStatus;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const line = __importStar(require("@line/bot-sdk"));
// LINE 圖文選單（聊天室下方的六格按鈕）
// 圖片：backend/assets/richmenu.jpg（原始檔 richmenu.html，改完用瀏覽器截 2500×1686）
// 名稱含版本號：改了版面或按鈕就把 v 加一，系統啟動時會自動換新
exports.RICH_MENU_NAME = 'RentMate 租客選單 v1';
const IMAGE = path_1.default.join(__dirname, '../../assets/richmenu.jpg');
const W = [833, 834, 833];
const H = 843;
const ITEMS = [
    { k: 'bill', label: '查帳單' },
    { k: 'paid', label: '我已轉帳' },
    { k: 'repair', label: '我要報修' },
    { k: 'contract', label: '我的合約' },
    { k: 'contact', label: '聯絡房東' },
    { k: 'help', label: '使用說明' },
];
function areas() {
    return ITEMS.map((it, i) => {
        const col = i % 3;
        const rowIdx = Math.floor(i / 3);
        return {
            bounds: { x: W.slice(0, col).reduce((a, b) => a + b, 0), y: rowIdx * H, width: W[col], height: H },
            action: { type: 'postback', data: `act=menu&k=${it.k}`, displayText: it.label, label: it.label },
        };
    });
}
/** 確保這個官方帳號的預設選單是最新版；force 時一律重建 */
async function ensureRichMenu(ch, force = false, onlyIfOurs = false) {
    try {
        const { richmenus } = await ch.client.getRichMenuList();
        // 只升級已經套用過 RentMate 選單的帳號（不動房東自己在 LINE 後台做的選單）
        if (onlyIfOurs && !richmenus.some((m) => m.name.startsWith('RentMate')))
            return { ok: true, created: false };
        let defaultId = null;
        try {
            defaultId = (await ch.client.getDefaultRichMenuId()).richMenuId;
        }
        catch { /* 沒有預設選單時 LINE 回 404 */ }
        const current = richmenus.find((m) => m.name === exports.RICH_MENU_NAME && m.richMenuId === defaultId);
        if (current && !force)
            return { ok: true, id: current.richMenuId, created: false };
        const { richMenuId } = await ch.client.createRichMenu({
            size: { width: 2500, height: 1686 },
            selected: true,
            name: exports.RICH_MENU_NAME,
            chatBarText: '功能選單',
            areas: areas(),
        });
        const blob = new line.messagingApi.MessagingApiBlobClient({ channelAccessToken: ch.token });
        await blob.setRichMenuImage(richMenuId, new Blob([fs_1.default.readFileSync(IMAGE)], { type: 'image/jpeg' }));
        await ch.client.setDefaultRichMenu(richMenuId);
        // 清掉系統之前建的舊選單（不動房東在 LINE 後台自己做的）
        for (const m of richmenus) {
            if (m.name.startsWith('RentMate') && m.richMenuId !== richMenuId)
                await ch.client.deleteRichMenu(m.richMenuId).catch(() => { });
        }
        return { ok: true, id: richMenuId, created: true };
    }
    catch (err) {
        const msg = err?.body ? String(err.body).slice(0, 200) : err?.message ?? String(err);
        console.error('[richmenu] 套用失敗', msg);
        return { ok: false, error: msg };
    }
}
/** 只查狀態，不改 */
async function richMenuStatus(ch) {
    try {
        const id = (await ch.client.getDefaultRichMenuId()).richMenuId;
        const m = await ch.client.getRichMenu(id);
        return { applied: m.name === exports.RICH_MENU_NAME, name: m.name };
    }
    catch {
        return { applied: false };
    }
}
