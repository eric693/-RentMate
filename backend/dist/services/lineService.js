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
exports.sendLandlordMessage = sendLandlordMessage;
exports.sendTenantMessage = sendTenantMessage;
exports.sendTenantMessages = sendTenantMessages;
exports.handleWebhookEvent = handleWebhookEvent;
exports.parsePaidText = parsePaidText;
const line = __importStar(require("@line/bot-sdk"));
const app_1 = require("../app");
let client = null;
function getClient() {
    if (!process.env.LINE_CHANNEL_ACCESS_TOKEN || process.env.LINE_CHANNEL_ACCESS_TOKEN === 'your_line_channel_access_token') {
        return null;
    }
    if (!client) {
        client = new line.messagingApi.MessagingApiClient({
            channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
        });
    }
    return client;
}
async function sendLandlordMessage(userId, text) {
    const cl = getClient();
    if (!cl)
        return false;
    const binding = await app_1.prisma.lineBinding.findUnique({ where: { userId } });
    // pending_ 為產生綁定碼時的佔位值，尚未完成 LINE 綁定，不可推播
    if (!binding?.lineUserId || binding.lineUserId.startsWith('pending_'))
        return false;
    try {
        await cl.pushMessage({ to: binding.lineUserId, messages: [{ type: 'text', text }] });
        return true;
    }
    catch (err) {
        console.error('LINE push error:', err);
        return false;
    }
}
async function sendTenantMessage(tenantId, text) {
    const cl = getClient();
    if (!cl)
        return false;
    const tenant = await app_1.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant?.lineUserId)
        return false;
    try {
        await cl.pushMessage({ to: tenant.lineUserId, messages: [{ type: 'text', text }] });
        return true;
    }
    catch (err) {
        console.error('LINE push error:', err);
        return false;
    }
}
/** 推播多則訊息（文字＋圖片，最多 5 則）給租客 */
async function sendTenantMessages(tenantId, messages) {
    const cl = getClient();
    if (!cl || !messages.length)
        return false;
    const tenant = await app_1.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant?.lineUserId)
        return false;
    try {
        await cl.pushMessage({ to: tenant.lineUserId, messages: messages.slice(0, 5) });
        return true;
    }
    catch (err) {
        console.error('LINE push error:', err);
        return false;
    }
}
async function handleWebhookEvent(event, userId) {
    const cl = getClient();
    if (!cl || event.type !== 'message')
        return;
    if (event.message.type === 'image') {
        await handleTenantImage(cl, event);
        return;
    }
    if (event.message.type !== 'text')
        return;
    const lineUserId = event.source.userId;
    if (!lineUserId)
        return;
    const text = event.message.text.trim();
    // Check if this is a landlord binding code
    const landlordBinding = await app_1.prisma.lineBinding.findFirst({
        where: {
            bindingCode: text,
            bindingCodeExpiry: { gt: new Date() },
        },
        include: { user: true },
    });
    if (landlordBinding) {
        await app_1.prisma.lineBinding.update({
            where: { id: landlordBinding.id },
            data: { lineUserId, bindingCode: null, bindingCodeExpiry: null, boundAt: new Date() },
        });
        await cl.replyMessage({
            replyToken: event.replyToken,
            messages: [{ type: 'text', text: `✅ 綁定成功！歡迎 ${landlordBinding.user.name}，您現在可以透過 LINE 接收租屋管理通知。` }],
        });
        return;
    }
    // Check if this is a tenant binding code
    const tenant = await app_1.prisma.tenant.findFirst({
        where: {
            lineBindingCode: text,
            lineBindingCodeExpiry: { gt: new Date() },
        },
    });
    if (tenant) {
        await app_1.prisma.tenant.update({
            where: { id: tenant.id },
            data: {
                lineUserId,
                lineBindingCode: null,
                lineBindingCodeExpiry: null,
                lineBoundAt: new Date(),
            },
        });
        await cl.replyMessage({
            replyToken: event.replyToken,
            messages: [{ type: 'text', text: `✅ 租客綁定成功！${tenant.name} 您好，您現在可以透過 LINE 接收房東通知。` }],
        });
        return;
    }
    // 已綁定的租客：查帳單、回報已轉帳
    if (await handleTenantCommand(cl, lineUserId, text, event.replyToken))
        return;
    // Default welcome message
    if (text === '你好' || text === 'hi' || text === 'hello') {
        await cl.replyMessage({
            replyToken: event.replyToken,
            messages: [{
                    type: 'text',
                    text: '您好！請輸入綁定碼完成帳號綁定。\n\n房東請在 RentMate 設定頁面取得綁定碼，租客請向房東索取邀請碼。',
                }],
        });
    }
}
// ── 租客在 LINE 官方帳號的操作 ───────────────────────────────────
// 「帳單」→ 回覆目前未繳款項與匯款帳號
// 「已轉帳 9000 12345」→ 建立轉帳回報（同付款連結頁），房東 LINE＋後台響鈴；匯入對帳單時也會自動比對
// 傳轉帳截圖 → 附到最近一筆回報；沒有回報時依最早未繳的一期建立
const BILL_WORDS = /^(帳單|繳費|繳租|租金|應繳|匯款帳號|繳費帳號|帳號|查帳單|查詢帳單)$/;
const PAID_WORDS = /^(已轉帳|已匯款|已繳費|已繳租|已繳|轉帳好了|匯款好了|匯好了|轉好了)/;
const HELP_WORDS = /^(說明|選單|功能|help|\?|？)$/i;
const fmtNT = (n) => `NT$${n.toLocaleString()}`;
const todayTW = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
async function boundTenants(lineUserId) {
    return app_1.prisma.tenant.findMany({
        where: { lineUserId, contracts: { some: { status: 'ACTIVE' } } },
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
async function reply(cl, replyToken, text) {
    try {
        await cl.replyMessage({ replyToken, messages: [{ type: 'text', text: text.slice(0, 4900) }] });
    }
    catch (err) {
        console.error('LINE reply error:', err);
    }
}
async function handleTenantCommand(cl, lineUserId, text, replyToken) {
    const isBill = BILL_WORDS.test(text);
    const isPaid = PAID_WORDS.test(text);
    const isHelp = HELP_WORDS.test(text);
    if (!isBill && !isPaid && !isHelp)
        return false;
    const tenants = await boundTenants(lineUserId);
    if (!tenants.length)
        return false; // 不是有合約的租客（可能是房東），走原本流程
    if (isHelp) {
        await reply(cl, replyToken, '📋 可以直接傳以下文字：\n\n「帳單」查詢未繳款項與匯款帳號\n「已轉帳 金額 末五碼」回報已轉帳，例：已轉帳 9000 12345\n轉帳後也可以直接傳轉帳截圖\n\n房東確認入帳後會再 LINE 通知您。');
        return true;
    }
    const { buildStatement } = await Promise.resolve().then(() => __importStar(require('./statementService')));
    if (isBill) {
        const texts = [];
        for (const t of tenants)
            texts.push((await buildStatement(t.contracts[0].id)).text);
        await reply(cl, replyToken, texts.join('\n\n━━━━━━━━━━\n\n'));
        return true;
    }
    // 已轉帳
    const { createTransferReport } = await Promise.resolve().then(() => __importStar(require('../controllers/transferReportController')));
    const parsed = parsePaidText(text);
    const t = tenants[0];
    const st = await buildStatement(t.contracts[0].id);
    const amount = parsed.amount ?? st.items[0]?.remaining ?? null;
    if (!amount) {
        await reply(cl, replyToken, '目前沒有未繳的款項。如果有轉帳，請傳「已轉帳 金額 末五碼」，例：已轉帳 9000 12345');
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
        await reply(cl, replyToken, `⚠️ ${r.error}`);
        return true;
    }
    const guessed = parsed.amount === null;
    await reply(cl, replyToken, `✅ 已通知房東\n\n${r.room ? `${r.room}\n` : ''}金額：${fmtNT(r.amount)}${guessed ? '（依帳單金額）' : ''}\n轉帳日：${r.dateStr}${parsed.last5 ? `\n末五碼：${parsed.last5}` : ''}${r.period ? `\n期別：${r.period}` : ''}\n\n房東對帳確認後會再通知您。${parsed.last5 ? '' : '\n補傳轉帳截圖或末五碼，可以加快對帳。'}${guessed ? '\n金額不同請回覆「已轉帳 實際金額」。' : ''}`);
    return true;
}
async function handleTenantImage(cl, event) {
    const lineUserId = event.source.userId;
    if (!lineUserId)
        return;
    const tenants = await boundTenants(lineUserId);
    if (!tenants.length)
        return;
    const t = tenants[0];
    let dataUrl;
    try {
        const blob = new line.messagingApi.MessagingApiBlobClient({ channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN });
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
        await reply(cl, event.replyToken, '圖片下載失敗，請再傳一次，或傳「已轉帳 金額 末五碼」。');
        return;
    }
    const { saveBase64Image } = await Promise.resolve().then(() => __importStar(require('./uploadService')));
    const saved = saveBase64Image(dataUrl, 'transfers');
    if (!saved) {
        await reply(cl, event.replyToken, '圖片太大或格式不支援，請改傳「已轉帳 金額 末五碼」。');
        return;
    }
    // 最近 2 小時內還沒附截圖的待確認回報 → 附上
    const recent = await app_1.prisma.transferReport.findFirst({
        where: { tenantId: t.id, status: 'PENDING', screenshot: null, createdAt: { gt: new Date(Date.now() - 2 * 3600000) } },
        orderBy: { createdAt: 'desc' },
    });
    if (recent) {
        await app_1.prisma.transferReport.update({ where: { id: recent.id }, data: { screenshot: saved } });
        await sendLandlordMessage(t.userId, `🧾 ${t.name} 補傳了轉帳截圖（${fmtNT(Number(recent.amount))}），請到「轉帳回報」查看。`);
        await reply(cl, event.replyToken, '✅ 已收到轉帳截圖，已附在您的轉帳回報上。');
        return;
    }
    const { buildStatement } = await Promise.resolve().then(() => __importStar(require('./statementService')));
    const st = await buildStatement(t.contracts[0].id);
    const amount = st.items[0]?.remaining;
    if (!amount) {
        await reply(cl, event.replyToken, '已收到圖片。目前沒有未繳款項，如需回報轉帳請傳「已轉帳 金額 末五碼」。');
        return;
    }
    const { createTransferReport } = await Promise.resolve().then(() => __importStar(require('../controllers/transferReportController')));
    const r = await createTransferReport(t, { amount, dateStr: todayTW(), screenshot: saved, note: 'LINE 傳轉帳截圖', source: 'LINE' });
    if (!r.ok) {
        await reply(cl, event.replyToken, `⚠️ ${r.error}`);
        return;
    }
    await reply(cl, event.replyToken, `✅ 已收到轉帳截圖並通知房東\n\n金額：${fmtNT(r.amount)}（依帳單金額）${r.period ? `\n期別：${r.period}` : ''}\n\n金額不同請回覆「已轉帳 實際金額」，房東確認後會再通知您。`);
}
