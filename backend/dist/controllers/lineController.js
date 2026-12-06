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
exports.webhook = webhook;
exports.webhookFor = webhookFor;
exports.getLandlordBinding = getLandlordBinding;
exports.generateLandlordBindingCode = generateLandlordBindingCode;
exports.unbindLandlord = unbindLandlord;
exports.getTenantBindings = getTenantBindings;
exports.botInfo = botInfo;
exports.getLineSettings = getLineSettings;
exports.saveLineSettings = saveLineSettings;
exports.testLineSettings = testLineSettings;
exports.removeLineSettings = removeLineSettings;
exports.applyRichMenu = applyRichMenu;
const line = __importStar(require("@line/bot-sdk"));
const app_1 = require("../app");
const lineService_1 = require("../services/lineService");
const richMenu_1 = require("../services/richMenu");
const secretBox_1 = require("../services/secretBox");
const config_1 = require("../config");
const crypto_1 = __importDefault(require("crypto"));
/** 驗簽：一定要用 LINE 送來的原始位元組 */
function verify(req, secret) {
    if (!secret)
        return false;
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body));
    const hash = crypto_1.default.createHmac('sha256', secret).update(raw).digest('base64');
    const a = Buffer.from(hash);
    const b = Buffer.from(String(req.headers['x-line-signature'] ?? ''));
    return a.length === b.length && crypto_1.default.timingSafeEqual(a, b);
}
async function runEvents(req, res, ch) {
    if (!ch) {
        res.status(404).json({ error: 'LINE 官方帳號未設定' });
        return;
    }
    if (!verify(req, ch.secret)) {
        res.status(401).json({ error: 'Invalid signature' });
        return;
    }
    const events = req.body.events ?? [];
    // 一個事件失敗不影響其他事件，也不要回 500（LINE 會一直重送）
    await Promise.all(events.map((e) => (0, lineService_1.handleWebhookEvent)(e, ch).catch((err) => console.error('LINE webhook event error:', err))));
    res.json({ ok: true });
}
/** 系統預設官方帳號 */
async function webhook(req, res) {
    await runEvents(req, res, (0, lineService_1.systemChannel)());
}
/** 房東自己的官方帳號 */
async function webhookFor(req, res) {
    await runEvents(req, res, await (0, lineService_1.channelByWebhookKey)(String(req.params.key)));
}
async function getLandlordBinding(req, res) {
    const binding = await app_1.prisma.lineBinding.findUnique({
        where: { userId: req.userId },
        select: { lineUserId: true, displayName: true, boundAt: true, bindingCode: true, bindingCodeExpiry: true },
    });
    res.json(binding ?? { lineUserId: null });
}
async function generateLandlordBindingCode(req, res) {
    const code = crypto_1.default.randomBytes(4).toString('hex').toUpperCase();
    const expiry = new Date(Date.now() + 30 * 60 * 1000);
    const existing = await app_1.prisma.lineBinding.findUnique({ where: { userId: req.userId } });
    if (existing) {
        await app_1.prisma.lineBinding.update({
            where: { userId: req.userId },
            data: { bindingCode: code, bindingCodeExpiry: expiry },
        });
    }
    else {
        await app_1.prisma.lineBinding.create({
            data: {
                userId: req.userId,
                lineUserId: `pending_${req.userId}`,
                bindingCode: code,
                bindingCodeExpiry: expiry,
            },
        });
    }
    res.json({ code, expiry, botUrl: process.env.LINE_BOT_WEBHOOK_URL?.replace('/webhook', '') });
}
async function unbindLandlord(req, res) {
    await app_1.prisma.lineBinding.deleteMany({ where: { userId: req.userId } });
    res.json({ success: true });
}
async function getTenantBindings(req, res) {
    const tenants = await app_1.prisma.tenant.findMany({
        where: { userId: req.userId },
        include: {
            contracts: {
                where: { status: 'ACTIVE' },
                include: { unit: { select: { unitNumber: true } } },
                take: 1,
            },
        },
    });
    const result = tenants.map(({ id, name, phone, lineUserId, lineDisplayName, lineBoundAt, lineBindingCode, lineBindingCodeExpiry, contracts }) => ({
        id, name, phone, lineUserId, lineDisplayName, lineBoundAt, lineBindingCode, lineBindingCodeExpiry, contracts,
    }));
    res.json(result);
}
/** 官方帳號：ID、名稱、加好友連結、QR code、帶入綁定碼的聊天連結格式 */
async function botInfo(req, res) {
    const info = await (0, lineService_1.getBotInfo)(req.userId);
    if (!info) {
        res.json({ configured: false });
        return;
    }
    const id = info.basicId; // 例：@029stfhh
    res.json({
        configured: true,
        basicId: id,
        displayName: info.displayName,
        addUrl: `https://line.me/R/ti/p/${encodeURIComponent(id)}`,
        qrUrl: `https://qr-official.line.me/sid/M/${id.replace(/^@/, '')}.png`,
        // 打開官方帳號聊天室並預先填好文字（綁定碼），使用者按送出即可
        messageUrl: `https://line.me/R/oaMessage/${encodeURIComponent(id)}/?`,
    });
}
// ── 後台：LINE 官方帳號設定 ─────────────────────────────────────
const webhookUrl = (key) => `${config_1.config.appUrl}/api/line/webhook${key ? `/${key}` : ''}`;
async function describeLine(userId) {
    const cfg = await app_1.prisma.lineChannel.findUnique({ where: { userId } });
    const sys = (0, lineService_1.systemChannel)();
    const info = await (0, lineService_1.getBotInfo)(userId);
    return {
        mode: cfg ? 'OWN' : sys ? 'SYSTEM' : 'NONE', // 自己的帳號／系統預設帳號／都沒有
        own: cfg && {
            channelId: cfg.channelId,
            channelSecret: (0, secretBox_1.open)(cfg.channelSecret) ? (0, secretBox_1.mask)((0, secretBox_1.open)(cfg.channelSecret)) : '（無法解密，請重新填寫）',
            accessToken: (0, secretBox_1.open)(cfg.accessToken) ? (0, secretBox_1.mask)((0, secretBox_1.open)(cfg.accessToken)) : '（無法解密，請重新填寫）',
            webhookUrl: webhookUrl(cfg.webhookKey),
            verifiedAt: cfg.verifiedAt,
            updatedAt: cfg.updatedAt,
        },
        systemWebhookUrl: webhookUrl(null),
        bot: info,
    };
}
async function getLineSettings(req, res) {
    res.json(await describeLine(req.userId));
}
/** 向 LINE 驗證 token、取得帳號資訊，並嘗試把 Webhook 網址設好 */
async function checkWithLine(token, endpoint, setWebhook) {
    const cl = new line.messagingApi.MessagingApiClient({ channelAccessToken: token });
    const info = await cl.getBotInfo();
    let webhook = { set: false };
    try {
        if (setWebhook) {
            await cl.setWebhookEndpoint({ endpoint });
            webhook.set = true;
        }
        const cur = await cl.getWebhookEndpoint();
        webhook = { ...webhook, current: cur.endpoint, active: cur.active };
    }
    catch (e) {
        webhook.error = e?.body ?? e?.message ?? '無法設定 Webhook';
    }
    return { basicId: info.premiumId ?? info.basicId, displayName: info.displayName, webhook };
}
async function saveLineSettings(req, res) {
    if (req.role === 'STAFF') {
        res.status(403).json({ error: '只有管理員可以設定 LINE 官方帳號' });
        return;
    }
    const channelId = String(req.body.channelId ?? '').trim();
    const secretIn = String(req.body.channelSecret ?? '').trim();
    const tokenIn = String(req.body.accessToken ?? '').replace(/\s+/g, '');
    const existing = await app_1.prisma.lineChannel.findUnique({ where: { userId: req.userId } });
    // 編輯時沒填 secret／token 代表沿用原本的
    const secret = secretIn || (existing && (0, secretBox_1.open)(existing.channelSecret)) || '';
    const token = tokenIn || (existing && (0, secretBox_1.open)(existing.accessToken)) || '';
    if (!/^\d{6,20}$/.test(channelId)) {
        res.status(400).json({ error: 'Channel ID 是一串數字，請到 LINE Developers 的 Basic settings 複製' });
        return;
    }
    if (!/^[0-9a-f]{32}$/i.test(secret)) {
        res.status(400).json({ error: 'Channel secret 應為 32 碼英數字（Basic settings → Channel secret）' });
        return;
    }
    if (token.length < 100) {
        res.status(400).json({ error: 'Channel access token 長度不對，請到 Messaging API 分頁按「Issue」產生長期 token 後整串貼上' });
        return;
    }
    const webhookKey = existing?.webhookKey ?? crypto_1.default.randomBytes(16).toString('hex');
    let checked;
    try {
        checked = await checkWithLine(token, webhookUrl(webhookKey), req.body.setWebhook !== false);
    }
    catch (e) {
        res.status(400).json({ error: `LINE 驗證失敗：Access token 無效或已過期（${e?.statusCode ?? e?.status ?? ''}）` });
        return;
    }
    const data = {
        channelId,
        channelSecret: (0, secretBox_1.seal)(secret),
        accessToken: (0, secretBox_1.seal)(token),
        basicId: checked.basicId,
        displayName: checked.displayName,
        verifiedAt: new Date(),
    };
    await app_1.prisma.lineChannel.upsert({
        where: { userId: req.userId },
        create: { userId: req.userId, webhookKey, ...data },
        update: data,
    });
    (0, lineService_1.invalidateChannel)(req.userId);
    // 自己的官方帳號：套用租客圖文選單
    const ch = await (0, lineService_1.channelFor)(req.userId);
    const richMenu = ch ? await (0, richMenu_1.ensureRichMenu)(ch, true) : null;
    res.json({ ...(await describeLine(req.userId)), webhook: checked.webhook, richMenu });
}
/** 測試：查帳號資訊、Webhook 狀態，並請 LINE 實際打一次 Webhook */
async function testLineSettings(req, res) {
    const cfg = await app_1.prisma.lineChannel.findUnique({ where: { userId: req.userId } });
    const token = cfg ? (0, secretBox_1.open)(cfg.accessToken) : (0, lineService_1.systemChannel)()?.token;
    if (!token) {
        res.status(400).json({ error: '尚未設定 LINE 官方帳號' });
        return;
    }
    const cl = new line.messagingApi.MessagingApiClient({ channelAccessToken: token });
    const out = {};
    try {
        const info = await cl.getBotInfo();
        out.bot = { basicId: info.premiumId ?? info.basicId, displayName: info.displayName };
    }
    catch (e) {
        res.status(400).json({ error: 'Access token 無效或已過期，請重新產生後更新' });
        return;
    }
    try {
        const cur = await cl.getWebhookEndpoint();
        out.webhook = { endpoint: cur.endpoint, active: cur.active, expected: webhookUrl(cfg?.webhookKey ?? null) };
        const t = await cl.testWebhookEndpoint({});
        out.webhook.test = { success: t.success, statusCode: t.statusCode, reason: t.reason };
    }
    catch (e) {
        out.webhook = { ...(out.webhook ?? {}), error: e?.body ?? e?.message };
    }
    try {
        const q = await cl.getMessageQuota();
        const used = await cl.getMessageQuotaConsumption();
        out.quota = { type: q.type, limit: q.value ?? null, used: used.totalUsage };
    }
    catch { /* 部分方案查不到 */ }
    const ch = await (0, lineService_1.channelFor)(req.userId);
    if (ch)
        out.richMenu = await (0, richMenu_1.richMenuStatus)(ch);
    if (cfg) {
        await app_1.prisma.lineChannel.update({ where: { id: cfg.id }, data: { verifiedAt: new Date(), basicId: out.bot.basicId, displayName: out.bot.displayName } });
        (0, lineService_1.invalidateChannel)(req.userId);
    }
    res.json(out);
}
/** 改回系統預設帳號 */
async function removeLineSettings(req, res) {
    if (req.role === 'STAFF') {
        res.status(403).json({ error: '只有管理員可以設定 LINE 官方帳號' });
        return;
    }
    await app_1.prisma.lineChannel.deleteMany({ where: { userId: req.userId } });
    (0, lineService_1.invalidateChannel)(req.userId);
    res.json(await describeLine(req.userId));
}
/** 套用（或重新套用）租客圖文選單 */
async function applyRichMenu(req, res) {
    if (req.role === 'STAFF') {
        res.status(403).json({ error: '只有管理員可以設定 LINE 官方帳號' });
        return;
    }
    const ch = await (0, lineService_1.channelFor)(req.userId);
    if (!ch) {
        res.status(400).json({ error: '尚未設定 LINE 官方帳號' });
        return;
    }
    // 系統預設帳號大家共用：只在不是最新版時才重建
    const r = await (0, richMenu_1.ensureRichMenu)(ch, !!ch.ownerId);
    if (!r.ok) {
        res.status(400).json({ error: `LINE 拒絕套用：${r.error}` });
        return;
    }
    res.json(r);
}
