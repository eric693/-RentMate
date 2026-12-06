import { Request, Response } from 'express';
import * as line from '@line/bot-sdk';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { handleWebhookEvent, getBotInfo, systemChannel, channelByWebhookKey, invalidateChannel, channelFor, Channel } from '../services/lineService';
import { ensureRichMenu, richMenuStatus } from '../services/richMenu';
import { seal, open, mask } from '../services/secretBox';
import { config } from '../config';
import crypto from 'crypto';

/** 驗簽：一定要用 LINE 送來的原始位元組 */
function verify(req: Request, secret: string) {
  if (!secret) return false;
  const raw: Buffer = (req as any).rawBody ?? Buffer.from(JSON.stringify(req.body));
  const hash = crypto.createHmac('sha256', secret).update(raw).digest('base64');
  const a = Buffer.from(hash);
  const b = Buffer.from(String(req.headers['x-line-signature'] ?? ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function runEvents(req: Request, res: Response, ch: Channel | null) {
  if (!ch) { res.status(404).json({ error: 'LINE 官方帳號未設定' }); return; }
  if (!verify(req, ch.secret)) { res.status(401).json({ error: 'Invalid signature' }); return; }
  const events: line.WebhookEvent[] = req.body.events ?? [];
  // 一個事件失敗不影響其他事件，也不要回 500（LINE 會一直重送）
  await Promise.all(events.map((e) => handleWebhookEvent(e, ch).catch((err) => console.error('LINE webhook event error:', err))));
  res.json({ ok: true });
}

/** 系統預設官方帳號 */
export async function webhook(req: Request, res: Response) {
  await runEvents(req, res, systemChannel());
}

/** 房東自己的官方帳號 */
export async function webhookFor(req: Request, res: Response) {
  await runEvents(req, res, await channelByWebhookKey(String(req.params.key)));
}

export async function getLandlordBinding(req: AuthRequest, res: Response) {
  const binding = await prisma.lineBinding.findUnique({
    where: { userId: req.userId! },
    select: { lineUserId: true, displayName: true, boundAt: true, bindingCode: true, bindingCodeExpiry: true },
  });
  res.json(binding ?? { lineUserId: null });
}

export async function generateLandlordBindingCode(req: AuthRequest, res: Response) {
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiry = new Date(Date.now() + 30 * 60 * 1000);

  const existing = await prisma.lineBinding.findUnique({ where: { userId: req.userId! } });
  if (existing) {
    await prisma.lineBinding.update({
      where: { userId: req.userId! },
      data: { bindingCode: code, bindingCodeExpiry: expiry },
    });
  } else {
    await prisma.lineBinding.create({
      data: {
        userId: req.userId!,
        lineUserId: `pending_${req.userId}`,
        bindingCode: code,
        bindingCodeExpiry: expiry,
      },
    });
  }
  res.json({ code, expiry, botUrl: process.env.LINE_BOT_WEBHOOK_URL?.replace('/webhook', '') });
}

export async function unbindLandlord(req: AuthRequest, res: Response) {
  await prisma.lineBinding.deleteMany({ where: { userId: req.userId! } });
  res.json({ success: true });
}

export async function getTenantBindings(req: AuthRequest, res: Response) {
  const tenants = await prisma.tenant.findMany({
    where: { userId: req.userId! },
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
export async function botInfo(req: AuthRequest, res: Response) {
  const info = await getBotInfo(req.userId!);
  if (!info) { res.json({ configured: false }); return; }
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
const webhookUrl = (key: string | null) => `${config.appUrl}/api/line/webhook${key ? `/${key}` : ''}`;

async function describeLine(userId: string) {
  const cfg = await prisma.lineChannel.findUnique({ where: { userId } });
  const sys = systemChannel();
  const info = await getBotInfo(userId);
  return {
    mode: cfg ? 'OWN' : sys ? 'SYSTEM' : 'NONE', // 自己的帳號／系統預設帳號／都沒有
    own: cfg && {
      channelId: cfg.channelId,
      channelSecret: open(cfg.channelSecret) ? mask(open(cfg.channelSecret)!) : '（無法解密，請重新填寫）',
      accessToken: open(cfg.accessToken) ? mask(open(cfg.accessToken)!) : '（無法解密，請重新填寫）',
      webhookUrl: webhookUrl(cfg.webhookKey),
      verifiedAt: cfg.verifiedAt,
      updatedAt: cfg.updatedAt,
    },
    systemWebhookUrl: webhookUrl(null),
    bot: info,
  };
}

export async function getLineSettings(req: AuthRequest, res: Response) {
  res.json(await describeLine(req.userId!));
}

/** 向 LINE 驗證 token、取得帳號資訊，並嘗試把 Webhook 網址設好 */
async function checkWithLine(token: string, endpoint: string, setWebhook: boolean) {
  const cl = new line.messagingApi.MessagingApiClient({ channelAccessToken: token });
  const info = await cl.getBotInfo();
  let webhook: { set: boolean; error?: string; current?: string; active?: boolean } = { set: false };
  try {
    if (setWebhook) {
      await cl.setWebhookEndpoint({ endpoint });
      webhook.set = true;
    }
    const cur = await cl.getWebhookEndpoint();
    webhook = { ...webhook, current: cur.endpoint, active: cur.active };
  } catch (e: any) {
    webhook.error = e?.body ?? e?.message ?? '無法設定 Webhook';
  }
  return { basicId: info.premiumId ?? info.basicId, displayName: info.displayName, webhook };
}

export async function saveLineSettings(req: AuthRequest, res: Response) {
  if (req.role === 'STAFF') { res.status(403).json({ error: '只有管理員可以設定 LINE 官方帳號' }); return; }
  const channelId = String(req.body.channelId ?? '').trim();
  const secretIn = String(req.body.channelSecret ?? '').trim();
  const tokenIn = String(req.body.accessToken ?? '').replace(/\s+/g, '');
  const existing = await prisma.lineChannel.findUnique({ where: { userId: req.userId! } });
  // 編輯時沒填 secret／token 代表沿用原本的
  const secret = secretIn || (existing && open(existing.channelSecret)) || '';
  const token = tokenIn || (existing && open(existing.accessToken)) || '';
  if (!/^\d{6,20}$/.test(channelId)) { res.status(400).json({ error: 'Channel ID 是一串數字，請到 LINE Developers 的 Basic settings 複製' }); return; }
  if (!/^[0-9a-f]{32}$/i.test(secret)) { res.status(400).json({ error: 'Channel secret 應為 32 碼英數字（Basic settings → Channel secret）' }); return; }
  if (token.length < 100) { res.status(400).json({ error: 'Channel access token 長度不對，請到 Messaging API 分頁按「Issue」產生長期 token 後整串貼上' }); return; }

  const webhookKey = existing?.webhookKey ?? crypto.randomBytes(16).toString('hex');
  let checked;
  try {
    checked = await checkWithLine(token, webhookUrl(webhookKey), req.body.setWebhook !== false);
  } catch (e: any) {
    res.status(400).json({ error: `LINE 驗證失敗：Access token 無效或已過期（${e?.statusCode ?? e?.status ?? ''}）` });
    return;
  }
  const data = {
    channelId,
    channelSecret: seal(secret),
    accessToken: seal(token),
    basicId: checked.basicId,
    displayName: checked.displayName,
    verifiedAt: new Date(),
  };
  await prisma.lineChannel.upsert({
    where: { userId: req.userId! },
    create: { userId: req.userId!, webhookKey, ...data },
    update: data,
  });
  invalidateChannel(req.userId!);
  // 自己的官方帳號：套用租客圖文選單
  const ch = await channelFor(req.userId!);
  const richMenu = ch ? await ensureRichMenu(ch, true) : null;
  res.json({ ...(await describeLine(req.userId!)), webhook: checked.webhook, richMenu });
}

/** 測試：查帳號資訊、Webhook 狀態，並請 LINE 實際打一次 Webhook */
export async function testLineSettings(req: AuthRequest, res: Response) {
  const cfg = await prisma.lineChannel.findUnique({ where: { userId: req.userId! } });
  const token = cfg ? open(cfg.accessToken) : systemChannel()?.token;
  if (!token) { res.status(400).json({ error: '尚未設定 LINE 官方帳號' }); return; }
  const cl = new line.messagingApi.MessagingApiClient({ channelAccessToken: token });
  const out: any = {};
  try {
    const info = await cl.getBotInfo();
    out.bot = { basicId: info.premiumId ?? info.basicId, displayName: info.displayName };
  } catch (e: any) {
    res.status(400).json({ error: 'Access token 無效或已過期，請重新產生後更新' });
    return;
  }
  try {
    const cur = await cl.getWebhookEndpoint();
    out.webhook = { endpoint: cur.endpoint, active: cur.active, expected: webhookUrl(cfg?.webhookKey ?? null) };
    const t = await cl.testWebhookEndpoint({});
    out.webhook.test = { success: t.success, statusCode: t.statusCode, reason: t.reason };
  } catch (e: any) {
    out.webhook = { ...(out.webhook ?? {}), error: e?.body ?? e?.message };
  }
  try {
    const q = await cl.getMessageQuota();
    const used = await cl.getMessageQuotaConsumption();
    out.quota = { type: q.type, limit: q.value ?? null, used: used.totalUsage };
  } catch { /* 部分方案查不到 */ }
  const ch = await channelFor(req.userId!);
  if (ch) out.richMenu = await richMenuStatus(ch);
  if (cfg) {
    await prisma.lineChannel.update({ where: { id: cfg.id }, data: { verifiedAt: new Date(), basicId: out.bot.basicId, displayName: out.bot.displayName } });
    invalidateChannel(req.userId!);
  }
  res.json(out);
}

/** 改回系統預設帳號 */
export async function removeLineSettings(req: AuthRequest, res: Response) {
  if (req.role === 'STAFF') { res.status(403).json({ error: '只有管理員可以設定 LINE 官方帳號' }); return; }
  await prisma.lineChannel.deleteMany({ where: { userId: req.userId! } });
  invalidateChannel(req.userId!);
  res.json(await describeLine(req.userId!));
}

/** 套用（或重新套用）租客圖文選單 */
export async function applyRichMenu(req: AuthRequest, res: Response) {
  if (req.role === 'STAFF') { res.status(403).json({ error: '只有管理員可以設定 LINE 官方帳號' }); return; }
  const ch = await channelFor(req.userId!);
  if (!ch) { res.status(400).json({ error: '尚未設定 LINE 官方帳號' }); return; }
  // 系統預設帳號大家共用：只在不是最新版時才重建
  const r = await ensureRichMenu(ch, !!ch.ownerId);
  if (!r.ok) { res.status(400).json({ error: `LINE 拒絕套用：${r.error}` }); return; }
  res.json(r);
}
