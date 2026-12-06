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
Object.defineProperty(exports, "__esModule", { value: true });
exports.replyText = void 0;
exports.systemChannel = systemChannel;
exports.ownChannel = ownChannel;
exports.channelFor = channelFor;
exports.invalidateChannel = invalidateChannel;
exports.channelByWebhookKey = channelByWebhookKey;
exports.getBotInfo = getBotInfo;
exports.sendLandlordMessage = sendLandlordMessage;
exports.sendTenantMessage = sendTenantMessage;
exports.sendTenantMessages = sendTenantMessages;
exports.sendLandlordMessages = sendLandlordMessages;
exports.sendTenantStatement = sendTenantStatement;
exports.scopeWhere = scopeWhere;
exports.reply = reply;
exports.handleWebhookEvent = handleWebhookEvent;
exports.forwardTenantMessage = forwardTenantMessage;
exports.boundTenants = boundTenants;
exports.parsePaidText = parsePaidText;
exports.handleTenantCommand = handleTenantCommand;
const line = __importStar(require("@line/bot-sdk"));
const app_1 = require("../app");
const secretBox_1 = require("./secretBox");
const lineFlex_1 = require("./lineFlex");
const PLACEHOLDER = /^your_/;
let defaultChannel;
const ownChannels = new Map();
const CACHE_MS = 60000;
function makeChannel(ownerId, token, secret) {
    return { ownerId, token, secret, client: new line.messagingApi.MessagingApiClient({ channelAccessToken: token }) };
}
function systemChannel() {
    if (defaultChannel !== undefined)
        return defaultChannel;
    const token = process.env.LINE_CHANNEL_ACCESS_TOKEN ?? '';
    const secret = process.env.LINE_CHANNEL_SECRET ?? '';
    defaultChannel = token && !PLACEHOLDER.test(token) ? makeChannel(null, token, PLACEHOLDER.test(secret) ? '' : secret) : null;
    return defaultChannel;
}
/** 房東自己設定的官方帳號（沒有就回 null） */
async function ownChannel(ownerId) {
    const hit = ownChannels.get(ownerId);
    if (hit && Date.now() - hit.at < CACHE_MS)
        return hit.ch;
    const cfg = await app_1.prisma.lineChannel.findUnique({ where: { userId: ownerId } });
    const token = cfg && (0, secretBox_1.open)(cfg.accessToken);
    const secret = cfg && (0, secretBox_1.open)(cfg.channelSecret);
    const ch = token && secret ? makeChannel(ownerId, token, secret) : null;
    ownChannels.set(ownerId, { at: Date.now(), ch });
    return ch;
}
/** 房東實際使用的官方帳號：自己的優先，否則系統預設 */
async function channelFor(ownerId) {
    return (await ownChannel(ownerId)) ?? systemChannel();
}
function invalidateChannel(ownerId) {
    ownChannels.delete(ownerId);
    botInfoCache.delete(ownerId);
}
async function channelByWebhookKey(key) {
    const cfg = await app_1.prisma.lineChannel.findUnique({ where: { webhookKey: key } });
    return cfg ? ownChannel(cfg.userId) : null;
}
// ── 官方帳號資訊 ─────────────────────────────────────────────
const botInfoCache = new Map();
async function getBotInfo(ownerId) {
    const ch = ownerId ? await channelFor(ownerId) : systemChannel();
    if (!ch)
        return null;
    const k = ch.ownerId ?? '__system__';
    const hit = botInfoCache.get(k);
    if (hit)
        return hit;
    try {
        const info = await ch.client.getBotInfo();
        const v = { basicId: info.premiumId ?? info.basicId, displayName: info.displayName };
        botInfoCache.set(k, v);
        return v;
    }
    catch (err) {
        console.error('LINE bot info error:', err);
        return null;
    }
}
/** 送出；Flex 被拒時改送 fallback 純文字 */
async function push(ch, to, messages, fallbackText) {
    try {
        await ch.client.pushMessage({ to, messages: messages.slice(0, 5) });
        return true;
    }
    catch (err) {
        const hasFlex = messages.some((m) => m.type === 'flex');
        if (hasFlex && fallbackText) {
            console.error('LINE flex push 失敗，改送純文字:', err?.body ?? err?.message ?? err);
            try {
                const plain = [{ type: 'text', text: fallbackText.slice(0, 4900) }, ...messages.filter((m) => m.type !== 'flex')];
                await ch.client.pushMessage({ to, messages: plain.slice(0, 5) });
                return true;
            }
            catch (err2) {
                console.error('LINE push error:', err2);
                return false;
            }
        }
        console.error('LINE push error:', err?.body ?? err);
        return false;
    }
}
async function landlordTarget(userId) {
    const binding = await app_1.prisma.lineBinding.findUnique({ where: { userId } });
    // pending_ 為產生綁定碼時的佔位值，尚未完成 LINE 綁定，不可推播
    if (!binding?.lineUserId || binding.lineUserId.startsWith('pending_'))
        return null;
    const ch = await channelFor(userId);
    return ch ? { ch, to: binding.lineUserId } : null;
}
async function tenantTarget(tenantId) {
    const tenant = await app_1.prisma.tenant.findUnique({ where: { id: tenantId }, select: { lineUserId: true, userId: true } });
    if (!tenant?.lineUserId)
        return null;
    const ch = await channelFor(tenant.userId);
    return ch ? { ch, to: tenant.lineUserId } : null;
}
/** 文字通知 → 自動排成 Flex 卡片送給房東 */
async function sendLandlordMessage(userId, text) {
    const t = await landlordTarget(userId);
    return t ? push(t.ch, t.to, [(0, lineFlex_1.textToFlex)(text)], text) : false;
}
/** 文字通知 → 自動排成 Flex 卡片送給租客 */
async function sendTenantMessage(tenantId, text) {
    const t = await tenantTarget(tenantId);
    return t ? push(t.ch, t.to, [(0, lineFlex_1.textToFlex)(text)], text) : false;
}
/** 自訂訊息（Flex、圖片、文字）給租客；fallbackText 在 Flex 失敗時使用 */
async function sendTenantMessages(tenantId, messages, fallbackText) {
    if (!messages.length)
        return false;
    const t = await tenantTarget(tenantId);
    return t ? push(t.ch, t.to, messages, fallbackText) : false;
}
async function sendLandlordMessages(userId, messages, fallbackText) {
    if (!messages.length)
        return false;
    const t = await landlordTarget(userId);
    return t ? push(t.ch, t.to, messages, fallbackText) : false;
}
/** 帳單卡片 */
async function sendTenantStatement(tenantId, st, headline) {
    return sendTenantMessages(tenantId, [(0, lineFlex_1.statementFlex)(st, headline)], st.text);
}
// ── Webhook ─────────────────────────────────────────────────
/**
 * 這個官方帳號負責哪些房東：房東自己的帳號 → 只有該房東；系統預設帳號 → 沒有自己帳號的房東。
 * 用來限制綁定碼、租客查詢的範圍，避免不同房東的資料互相串到。
 */
function scopeWhere(ch) {
    return ch.ownerId ? { userId: ch.ownerId } : { user: { lineChannel: { is: null } } };
}
async function reply(ch, replyToken, messages, fallbackText) {
    try {
        await ch.client.replyMessage({ replyToken, messages: messages.slice(0, 5) });
    }
    catch (err) {
        if (fallbackText && messages.some((m) => m.type === 'flex')) {
            try {
                await ch.client.replyMessage({ replyToken, messages: [{ type: 'text', text: fallbackText.slice(0, 4900) }] });
                return;
            }
            catch { /* replyToken 只能用一次，失敗就算了 */ }
        }
        console.error('LINE reply error:', err?.body ?? err?.message ?? err);
    }
}
const replyText = (ch, token, text) => reply(ch, token, [(0, lineFlex_1.textToFlex)(text)], text);
exports.replyText = replyText;
async function handleWebhookEvent(event, ch = systemChannel()) {
    if (!ch)
        return;
    if (event.type === 'follow') {
        // 加好友：說明要傳綁定碼
        await reply(ch, event.replyToken, [(0, lineFlex_1.flex)('歡迎加入！請傳送綁定碼完成綁定', (0, lineFlex_1.card)({
                title: '👋 歡迎加入',
                tone: 'brand',
                body: [{ type: 'text', text: '請傳送房東給您的 8 位邀請碼完成綁定，之後繳租提醒、帳單、公告都會用 LINE 通知您。', wrap: true, size: 'sm', color: '#1F2937' }],
            }))], '歡迎加入！請傳送房東給您的 8 位邀請碼完成綁定。');
        return;
    }
    if (event.type === 'postback') {
        await handlePostback(ch, event);
        return;
    }
    if (event.type !== 'message')
        return;
    if (event.message.type === 'image') {
        await handleTenantImage(ch, event);
        return;
    }
    if (event.message.type !== 'text')
        return;
    const lineUserId = event.source.userId;
    if (!lineUserId)
        return;
    const text = event.message.text.trim();
    const replyToken = event.replyToken;
    const scope = scopeWhere(ch);
    // 房東綁定碼
    const landlordBinding = await app_1.prisma.lineBinding.findFirst({
        where: { bindingCode: text.toUpperCase(), bindingCodeExpiry: { gt: new Date() }, ...scope },
        include: { user: true },
    });
    if (landlordBinding) {
        await app_1.prisma.lineBinding.update({
            where: { id: landlordBinding.id },
            data: { lineUserId, bindingCode: null, bindingCodeExpiry: null, boundAt: new Date() },
        });
        await reply(ch, replyToken, [(0, lineFlex_1.welcomeFlex)(landlordBinding.user.name, 'landlord')], `✅ 綁定成功！歡迎 ${landlordBinding.user.name}，您現在可以透過 LINE 接收租屋管理通知。`);
        return;
    }
    // 租客邀請碼
    const tenant = await app_1.prisma.tenant.findFirst({
        where: { lineBindingCode: text.toUpperCase(), lineBindingCodeExpiry: { gt: new Date() }, ...scope },
    });
    if (tenant) {
        // 同一個 LINE 帳號之前綁在別筆租客資料上 → 先解除，避免唯一鍵衝突
        await app_1.prisma.tenant.updateMany({ where: { lineUserId, NOT: { id: tenant.id } }, data: { lineUserId: null } });
        await app_1.prisma.tenant.update({
            where: { id: tenant.id },
            data: { lineUserId, lineBindingCode: null, lineBindingCodeExpiry: null, lineBoundAt: new Date() },
        });
        // 入住須知跟歡迎訊息一起回覆（reply 不佔訊息額度）
        const guide = tenant.moveInGuideSentAt ? [] : await (await Promise.resolve().then(() => __importStar(require('./lineReports')))).moveInGuideMessages(tenant.userId);
        await reply(ch, replyToken, [(0, lineFlex_1.welcomeFlex)(tenant.name, 'tenant'), ...guide], `✅ 租客綁定成功！${tenant.name} 您好，您現在可以透過 LINE 接收房東通知。`);
        if (guide.length)
            await app_1.prisma.tenant.update({ where: { id: tenant.id }, data: { moveInGuideSentAt: new Date() } });
        return;
    }
    // 進行中的流程（報修描述）與「報修」「我的合約」等關鍵字
    const auto = await Promise.resolve().then(() => __importStar(require('./lineAutomation')));
    if (await auto.handleAutomationText(ch, lineUserId, text, replyToken))
        return;
    // 已綁定的租客：查帳單、回報已轉帳
    if (await handleTenantCommand(ch, lineUserId, text, replyToken))
        return;
    // 已綁定的租客傳一般訊息 → 記錄並轉給房東
    if (await forwardTenantMessage(ch, lineUserId, text, null))
        return;
    if (/^(你好|您好|hi|hello|嗨)$/i.test(text)) {
        await (0, exports.replyText)(ch, replyToken, '👋 您好！\n\n請輸入綁定碼完成帳號綁定。\n房東請在 RentMate 設定頁取得綁定碼，租客請向房東索取邀請碼。');
    }
}
/** 租客在 LINE 的一般訊息（文字或照片）：存到訊息中心，並 LINE 通知房東 */
async function forwardTenantMessage(ch, lineUserId, text, imagePath) {
    const tenant = await app_1.prisma.tenant.findFirst({
        where: { lineUserId, ...scopeWhere(ch) },
        include: { contracts: { where: { status: 'ACTIVE' }, include: { unit: { include: { property: true } } }, take: 1 } },
    });
    if (!tenant)
        return false;
    const c = tenant.contracts[0];
    const room = c ? `${c.unit.property.name} ${c.unit.unitNumber}` : null;
    await app_1.prisma.tenantMessage.create({
        data: {
            userId: tenant.userId,
            tenantId: tenant.id,
            batchId: `in-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
            text: text || (imagePath ? '（傳了一張照片）' : ''),
            attachments: imagePath ? [{ id: 'line-image', name: 'LINE 照片', path: imagePath, mime: 'image/jpeg' }] : undefined,
            sent: true,
            direction: 'IN',
        },
    });
    const appUrl = process.env.APP_URL ?? '';
    const { isOn } = await Promise.resolve().then(() => __importStar(require('./automation')));
    if (await isOn(tenant.userId, 'tenantForward'))
        await sendLandlordMessage(tenant.userId, `💬 租客 LINE 訊息\n\n租客：${tenant.name}${room ? `\n物件：${room}` : ''}\n\n${text || '（傳了一張照片）'}${imagePath ? `\n\n照片：\n${appUrl}/api${imagePath}` : ''}\n\n到訊息中心回覆：\n${appUrl}/messages?tenant=${tenant.id}`);
    return true;
}
/** 照片用途選擇（quick reply 按鈕回傳） */
async function handlePostback(ch, event) {
    const lineUserId = event.source.userId;
    if (!lineUserId)
        return;
    const auto = await Promise.resolve().then(() => __importStar(require('./lineAutomation')));
    if (await auto.handleAutomationPostback(ch, event))
        return;
    const q = new URLSearchParams(event.postback.data);
    const img = q.get('img') ?? '';
    if (!/^\/uploads\/transfers\/[\w.-]+$/.test(img))
        return;
    if (q.get('act') === 'forward') {
        if (await forwardTenantMessage(ch, lineUserId, '', img))
            await (0, exports.replyText)(ch, event.replyToken, '✅ 已把照片轉給房東\n\n房東看到後會再跟您聯絡。');
        return;
    }
    if (q.get('act') === 'transfer') {
        const tenants = await boundTenants(ch, lineUserId);
        if (!tenants.length)
            return;
        await reportFromImage(ch, tenants[0], img, event.replyToken);
    }
}
// ── 租客在 LINE 官方帳號的操作 ───────────────────────────────────
// 「帳單」→ 帳單卡片（未繳款項、匯款帳號、付款連結）
// 「已轉帳 9000 12345」→ 建立轉帳回報（同付款連結頁），房東 LINE＋後台響鈴；匯入對帳單時也會自動比對
// 傳轉帳截圖 → 附到最近一筆回報；沒有回報時依最早未繳的一期建立
const BILL_WORDS = /^(帳單|繳費|繳租|租金|應繳|匯款帳號|繳費帳號|帳號|查帳單|查詢帳單)$/;
const PAID_WORDS = /^(已轉帳|已匯款|已繳費|已繳租|已繳|轉帳好了|匯款好了|匯好了|轉好了)/;
const HELP_WORDS = /^(說明|選單|功能|help|\?|？)$/i;
const fmtNT = (n) => `NT$${n.toLocaleString()}`;
const todayTW = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
async function boundTenants(ch, lineUserId) {
    return app_1.prisma.tenant.findMany({
        where: { lineUserId, contracts: { some: { status: 'ACTIVE' } }, ...scopeWhere(ch) },
        include: { contracts: { where: { status: 'ACTIVE' }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
}
/** 解析「已轉帳 9000 末五碼 12345」「已匯款 9,000 12345」 */
function parsePaidText(text) {
    let body = text.replace(PAID_WORDS, '').trim();
    let last5 = null;
    const tail = /(?:末五碼|末5碼|後五碼|後5碼|帳號末|末碼)[：:\s]*(\d{5})/.exec(body);
    if (tail) {
        last5 = tail[1];
        body = body.replace(tail[0], ' ');
    }
    const nums = (body.match(/\d[\d,]*/g) ?? []).map((x) => x.replace(/,/g, ''));
    let amount = null;
    if (nums.length) {
        amount = Number(nums[0]);
        if (!last5 && nums[1] && nums[1].length === 5)
            last5 = nums[1];
    }
    return { amount: amount && amount > 0 ? amount : null, last5 };
}
async function handleTenantCommand(ch, lineUserId, text, replyToken) {
    const isBill = BILL_WORDS.test(text);
    const isPaid = PAID_WORDS.test(text);
    const isHelp = HELP_WORDS.test(text);
    if (!isBill && !isPaid && !isHelp)
        return false;
    const tenants = await boundTenants(ch, lineUserId);
    if (!tenants.length)
        return false; // 不是有合約的租客（可能是房東），走原本流程
    if (isHelp) {
        await reply(ch, replyToken, [(0, lineFlex_1.helpFlex)()], '📋 點聊天室下方「功能選單」，或直接傳：\n「帳單」查詢未繳款項與匯款帳號\n「已轉帳 金額 末五碼」回報已轉帳\n「報修」線上報修');
        return true;
    }
    const { buildStatement } = await Promise.resolve().then(() => __importStar(require('./statementService')));
    if (isBill) {
        const sts = await Promise.all(tenants.slice(0, 5).map((t) => buildStatement(t.contracts[0].id)));
        await reply(ch, replyToken, sts.map((st) => (0, lineFlex_1.statementFlex)(st)), sts.map((s) => s.text).join('\n\n━━━━━━━━━━\n\n'));
        return true;
    }
    // 已轉帳
    const { createTransferReport } = await Promise.resolve().then(() => __importStar(require('../controllers/transferReportController')));
    const parsed = parsePaidText(text);
    const t = tenants[0];
    const st = await buildStatement(t.contracts[0].id);
    const amount = parsed.amount ?? st.items[0]?.remaining ?? null;
    if (!amount) {
        await (0, exports.replyText)(ch, replyToken, '目前沒有未繳的款項\n\n如果有轉帳，請傳「已轉帳 金額 末五碼」，例：已轉帳 9000 12345');
        return true;
    }
    const r = await createTransferReport(t, {
        amount,
        dateStr: todayTW(),
        last5: parsed.last5 ?? undefined,
        note: `LINE：${text}`.slice(0, 200),
        source: 'LINE',
    });
    if (!r.ok) {
        await (0, exports.replyText)(ch, replyToken, `⚠️ 無法回報\n\n${r.error}`);
        return true;
    }
    const guessed = parsed.amount === null;
    const fallback = `✅ 已通知房東\n\n${r.room ? `物件：${r.room}\n` : ''}金額：${fmtNT(r.amount)}${guessed ? '（依帳單金額）' : ''}\n轉帳日：${r.dateStr}${parsed.last5 ? `\n末五碼：${parsed.last5}` : ''}${r.period ? `\n期別：${r.period}` : ''}\n\n房東對帳確認後會再通知您。${parsed.last5 ? '' : '\n補傳轉帳截圖或末五碼，可以加快對帳。'}${guessed ? '\n金額不同請回覆「已轉帳 實際金額」。' : ''}`;
    await reply(ch, replyToken, [(0, lineFlex_1.flex)('✅ 已通知房東，等待確認入帳', (0, lineFlex_1.card)({
            title: '✅ 已通知房東',
            subtitle: '等待房東確認入帳',
            tone: 'success',
            body: [
                ...(r.room ? [(0, lineFlex_1.row)('物件', r.room)] : []),
                (0, lineFlex_1.row)('金額', `${fmtNT(r.amount)}${guessed ? '（依帳單）' : ''}`, { bold: true }),
                (0, lineFlex_1.row)('轉帳日', r.dateStr),
                ...(parsed.last5 ? [(0, lineFlex_1.row)('末五碼', parsed.last5)] : []),
                ...(r.period ? [(0, lineFlex_1.row)('期別', r.period)] : []),
                { type: 'text', text: `房東對帳確認後會再通知您。${parsed.last5 ? '' : '\n補傳轉帳截圖或末五碼，可以加快對帳。'}${guessed ? '\n金額不同請回覆「已轉帳 實際金額」。' : ''}`, wrap: true, size: 'xs', color: '#6B7280', margin: 'lg' },
            ],
            buttons: [(0, lineFlex_1.msgButton)('查詢帳單', '帳單')],
        }))], fallback);
    return true;
}
async function handleTenantImage(ch, event) {
    const lineUserId = event.source.userId;
    if (!lineUserId)
        return;
    const tenants = await boundTenants(ch, lineUserId);
    const anyTenant = tenants.length ? null : await app_1.prisma.tenant.findFirst({ where: { lineUserId, ...scopeWhere(ch) }, select: { id: true } });
    if (!tenants.length && !anyTenant)
        return;
    const t = tenants[0];
    let dataUrl;
    try {
        const blob = new line.messagingApi.MessagingApiBlobClient({ channelAccessToken: ch.token });
        const stream = await blob.getMessageContent(event.message.id);
        const chunks = [];
        for await (const c of stream)
            chunks.push(Buffer.from(c));
        const buf = Buffer.concat(chunks);
        const mime = buf[0] === 0x89 ? 'image/png' : 'image/jpeg';
        dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    }
    catch (err) {
        console.error('LINE image download error:', err);
        await (0, exports.replyText)(ch, event.replyToken, '⚠️ 圖片下載失敗\n\n請再傳一次，或傳「已轉帳 金額 末五碼」。');
        return;
    }
    const auto = await Promise.resolve().then(() => __importStar(require('./lineAutomation')));
    if (await auto.handleRepairImage(ch, lineUserId, dataUrl, event.replyToken))
        return;
    const { saveBase64Image } = await Promise.resolve().then(() => __importStar(require('./uploadService')));
    const saved = saveBase64Image(dataUrl, 'transfers');
    if (!saved) {
        await (0, exports.replyText)(ch, event.replyToken, '⚠️ 圖片無法使用\n\n圖片太大或格式不支援，請改傳「已轉帳 金額 末五碼」。');
        return;
    }
    if (!t) {
        // 沒有在租合約（例如已退租）→ 照片直接轉給房東
        await forwardTenantMessage(ch, lineUserId, '', saved);
        await (0, exports.replyText)(ch, event.replyToken, '✅ 已把照片轉給房東');
        return;
    }
    // 最近 2 小時內還沒附截圖的待確認回報 → 附上
    const recent = await app_1.prisma.transferReport.findFirst({
        where: { tenantId: t.id, status: 'PENDING', screenshot: null, createdAt: { gt: new Date(Date.now() - 2 * 3600000) } },
        orderBy: { createdAt: 'desc' },
    });
    if (recent) {
        await app_1.prisma.transferReport.update({ where: { id: recent.id }, data: { screenshot: saved } });
        const { notifyLandlordTransfer } = await Promise.resolve().then(() => __importStar(require('../controllers/transferReportController')));
        await notifyLandlordTransfer(recent.id, '🧾 租客補傳轉帳截圖');
        await (0, exports.replyText)(ch, event.replyToken, '✅ 已收到轉帳截圖\n\n已附在您的轉帳回報上，房東確認後會再通知您。');
        return;
    }
    // 不確定是轉帳截圖還是其他照片（例如報修）→ 讓租客選
    const pb = (act) => `act=${act}&img=${encodeURIComponent(saved)}`;
    await reply(ch, event.replyToken, [{
            type: 'text',
            text: '📷 收到照片！這是轉帳截圖嗎？',
            quickReply: {
                items: [
                    { type: 'action', action: { type: 'postback', label: '是，回報轉帳', data: pb('transfer'), displayText: '是轉帳截圖' } },
                    { type: 'action', action: { type: 'postback', label: '不是，轉給房東', data: pb('forward'), displayText: '轉給房東' } },
                ],
            },
        }]);
}
async function reportFromImage(ch, t, saved, replyToken) {
    if (await app_1.prisma.transferReport.findFirst({ where: { tenantId: t.id, screenshot: saved } })) {
        await (0, exports.replyText)(ch, replyToken, '✅ 這張截圖已經回報過了\n\n房東確認後會再通知您。');
        return;
    }
    const { buildStatement } = await Promise.resolve().then(() => __importStar(require('./statementService')));
    const st = await buildStatement(t.contracts[0].id);
    const amount = st.items[0]?.remaining;
    if (!amount) {
        await (0, exports.replyText)(ch, replyToken, '目前沒有未繳款項\n\n如需回報轉帳請傳「已轉帳 金額 末五碼」。');
        return;
    }
    const { createTransferReport } = await Promise.resolve().then(() => __importStar(require('../controllers/transferReportController')));
    const r = await createTransferReport(t, { amount, dateStr: todayTW(), screenshot: saved, note: 'LINE 傳轉帳截圖', source: 'LINE' });
    if (!r.ok) {
        await (0, exports.replyText)(ch, replyToken, `⚠️ 無法回報\n\n${r.error}`);
        return;
    }
    await (0, exports.replyText)(ch, replyToken, `✅ 已收到轉帳截圖並通知房東\n\n金額：${fmtNT(r.amount)}（依帳單金額）${r.period ? `\n期別：${r.period}` : ''}\n\n金額不同請回覆「已轉帳 實際金額」，房東確認後會再通知您。`);
}
