import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Response } from 'express';
import * as line from '@line/bot-sdk';
import { AuthRequest } from '../middleware/auth';
import { prisma, UPLOAD_DIR } from '../app';
import { config } from '../config';
import { saveBase64File } from '../services/uploadService';
import { sendTenantMessages } from '../services/lineService';
import { card, flex, uriButton } from '../services/lineFlex';

// 房務檔案 ＋ 發訊息給租客（LINE）
// 流程：房務頁上傳照片／文件 → 勾選檔案「傳給租客」→ 訊息中心選收件人、寫內容 → LINE 推播
//       照片（JPG／PNG）直接以圖片訊息送出，其他檔案附下載連結；每次發送都留紀錄。

const CATEGORIES = ['PHOTO', 'NOTICE', 'DOC', 'OTHER'] as const;
const MAX_RECIPIENTS = 300;
const MAX_ATTACH = 10;

const publicUrl = (p: string) => `${config.appUrl}/api${p}`; // 正式站只有 /api/ 轉給後端
const isLineImage = (mime: string) => mime === 'image/jpeg' || mime === 'image/png';

function fileOut(f: { id: string; propertyId: string; unitId: string | null; name: string; path: string; mime: string; size: number; category: string; note: string | null; createdAt: Date; unit?: { unitNumber: string } | null }) {
  return { ...f, unitNumber: f.unit?.unitNumber ?? null, unit: undefined, url: `/api${f.path}` };
}

// ── 房務檔案 ─────────────────────────────────────────────────
export async function listPropertyFiles(req: AuthRequest, res: Response) {
  const propertyId = String(req.query.propertyId ?? '');
  const where: any = { userId: req.userId! };
  if (propertyId) where.propertyId = propertyId;
  if (req.query.unitId) where.OR = [{ unitId: String(req.query.unitId) }, { unitId: null }];
  const files = await prisma.propertyFile.findMany({
    where,
    include: { unit: { select: { unitNumber: true } } },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  res.json(files.map(fileOut));
}

export async function uploadPropertyFile(req: AuthRequest, res: Response) {
  const property = await prisma.property.findFirst({ where: { id: String(req.body.propertyId ?? ''), userId: req.userId! } });
  if (!property) { res.status(404).json({ error: '找不到物件' }); return; }
  let unitId: string | null = null;
  if (req.body.unitId) {
    const unit = await prisma.unit.findFirst({ where: { id: String(req.body.unitId), propertyId: property.id } });
    if (!unit) { res.status(400).json({ error: '房間不屬於這個物件' }); return; }
    unitId = unit.id;
  }
  const saved = saveBase64File(String(req.body.data ?? ''), 'files');
  if ('error' in saved) { res.status(400).json({ error: saved.error }); return; }
  const name = String(req.body.name ?? '').trim().slice(0, 120) || path.basename(saved.path);
  const category = (CATEGORIES as readonly string[]).includes(req.body.category)
    ? req.body.category
    : saved.mime.startsWith('image/') ? 'PHOTO' : 'DOC';
  const f = await prisma.propertyFile.create({
    data: {
      userId: req.userId!,
      propertyId: property.id,
      unitId,
      name,
      path: saved.path,
      mime: saved.mime,
      size: saved.size,
      category,
      note: String(req.body.note ?? '').trim().slice(0, 300) || null,
    },
    include: { unit: { select: { unitNumber: true } } },
  });
  res.status(201).json(fileOut(f));
}

export async function updatePropertyFile(req: AuthRequest, res: Response) {
  const f = await prisma.propertyFile.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!f) { res.status(404).json({ error: '找不到檔案' }); return; }
  const data: any = {};
  if (req.body.name !== undefined) data.name = String(req.body.name).trim().slice(0, 120) || f.name;
  if (req.body.note !== undefined) data.note = String(req.body.note ?? '').trim().slice(0, 300) || null;
  if (req.body.category !== undefined && (CATEGORIES as readonly string[]).includes(req.body.category)) data.category = req.body.category;
  if (req.body.unitId !== undefined) {
    if (!req.body.unitId) data.unitId = null;
    else {
      const unit = await prisma.unit.findFirst({ where: { id: String(req.body.unitId), propertyId: f.propertyId } });
      if (!unit) { res.status(400).json({ error: '房間不屬於這個物件' }); return; }
      data.unitId = unit.id;
    }
  }
  const out = await prisma.propertyFile.update({ where: { id: f.id }, data, include: { unit: { select: { unitNumber: true } } } });
  res.json(fileOut(out));
}

export async function deletePropertyFile(req: AuthRequest, res: Response) {
  const f = await prisma.propertyFile.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!f) { res.status(404).json({ error: '找不到檔案' }); return; }
  await prisma.propertyFile.delete({ where: { id: f.id } });
  fs.unlink(path.join(UPLOAD_DIR, 'files', path.basename(f.path)), () => {});
  res.json({ ok: true });
}

// ── 收件人 ──────────────────────────────────────────────────
export async function listRecipients(req: AuthRequest, res: Response) {
  const tenants = await prisma.tenant.findMany({
    where: { userId: req.userId! },
    include: {
      contracts: {
        where: { status: 'ACTIVE' },
        include: { unit: { include: { property: { select: { id: true, name: true } } } } },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
    orderBy: { name: 'asc' },
  });
  res.json(tenants.map((t) => {
    const c = t.contracts[0];
    return {
      id: t.id,
      name: t.name,
      phone: t.phone,
      lineBound: Boolean(t.lineUserId),
      active: Boolean(c),
      propertyId: c?.unit.property.id ?? null,
      propertyName: c?.unit.property.name ?? null,
      unitId: c?.unit.id ?? null,
      unitNumber: c?.unit.unitNumber ?? null,
    };
  }));
}

// ── 發送 ────────────────────────────────────────────────────
export async function sendMessages(req: AuthRequest, res: Response) {
  const ids: string[] = Array.isArray(req.body.tenantIds) ? [...new Set<string>(req.body.tenantIds.map(String))] : [];
  const text = String(req.body.text ?? '').trim().slice(0, 4000);
  const fileIds: string[] = Array.isArray(req.body.fileIds) ? [...new Set<string>(req.body.fileIds.map(String))].slice(0, MAX_ATTACH) : [];
  if (!ids.length) { res.status(400).json({ error: '請選擇收件人' }); return; }
  if (ids.length > MAX_RECIPIENTS) { res.status(400).json({ error: `一次最多傳給 ${MAX_RECIPIENTS} 位租客` }); return; }
  if (!text && !fileIds.length) { res.status(400).json({ error: '請輸入訊息內容或附上檔案' }); return; }

  const tenants = await prisma.tenant.findMany({
    where: { id: { in: ids }, userId: req.userId! },
    include: { contracts: { where: { status: 'ACTIVE' }, include: { unit: { include: { property: true } } }, orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  if (tenants.length !== ids.length) { res.status(404).json({ error: '有收件人找不到，請重新整理後再試' }); return; }
  const files = fileIds.length ? await prisma.propertyFile.findMany({ where: { id: { in: fileIds }, userId: req.userId! } }) : [];
  if (files.length !== fileIds.length) { res.status(404).json({ error: '有附件找不到（可能已被刪除）' }); return; }
  const ordered = fileIds.map((id) => files.find((f) => f.id === id)!);

  // 圖片訊息最多 4 張（加上 1 則文字 = LINE 單次推播上限 5 則），其他附件放連結
  const images = ordered.filter((f) => isLineImage(f.mime)).slice(0, 4);
  const linked = ordered.filter((f) => !images.includes(f));
  const attachments = ordered.map((f) => ({ id: f.id, name: f.name, path: f.path, mime: f.mime }));
  const batchId = crypto.randomBytes(8).toString('hex');

  const results: { tenantId: string; name: string; room: string | null; sent: boolean }[] = [];
  for (const t of tenants) {
    const c = t.contracts[0];
    const room = c ? `${c.unit.property.name} ${c.unit.unitNumber}` : null;
    // 個人化：{{姓名}}、{{房號}}
    const body = text.replace(/\{\{\s*姓名\s*\}\}/g, t.name).replace(/\{\{\s*房號\s*\}\}/g, room ?? '');
    const parts: string[] = [];
    if (body) parts.push(body);
    if (linked.length) parts.push(`📎 附件：\n${linked.map((f) => `${f.name}\n${publicUrl(f.path)}`).join('\n')}`);
    const msgs: line.messagingApi.Message[] = [];
    const plain = parts.join('\n\n').slice(0, 4900);
    if (body || linked.length) {
      // 卡片：房東名義的通知，附件做成按鈕（超過 3 個的放在內文連結）
      const btnFiles = linked.slice(0, 3);
      const extra = linked.slice(3);
      msgs.push(flex(`📢 ${room ?? '房東通知'}：${body.slice(0, 60)}`, card({
        title: '📢 房東通知',
        subtitle: room ?? undefined,
        tone: 'brand',
        body: [
          { type: 'text', text: body || '請查看附件', wrap: true, size: 'sm', color: '#1F2937' },
          ...(extra.length ? [{ type: 'text' as const, text: `📎 其他附件：\n${extra.map((f) => `${f.name}\n${publicUrl(f.path)}`).join('\n')}`, wrap: true, size: 'xs' as const, color: '#6B7280', margin: 'lg' as const }] : []),
        ],
        buttons: btnFiles.map((f, i) => uriButton(`📎 ${f.name}`, publicUrl(f.path), i === 0)),
        note: '有問題可以直接在這裡回覆',
      })));
    }
    for (const f of images) msgs.push({ type: 'image', originalContentUrl: publicUrl(f.path), previewImageUrl: publicUrl(f.path) });
    const sent = t.lineUserId ? await sendTenantMessages(t.id, msgs, plain || undefined) : false;
    await prisma.tenantMessage.create({
      data: {
        userId: req.userId!,
        senderId: req.authUserId ?? null,
        tenantId: t.id,
        batchId,
        text: body,
        attachments: attachments.length ? attachments : undefined,
        sent,
      },
    });
    results.push({ tenantId: t.id, name: t.name, room, sent });
  }
  res.json({
    batchId,
    total: results.length,
    sent: results.filter((r) => r.sent).length,
    notSent: results.filter((r) => !r.sent),
  });
}

// ── 紀錄 ────────────────────────────────────────────────────
export async function listMessages(req: AuthRequest, res: Response) {
  const where: any = { userId: req.userId! };
  if (req.query.tenantId) where.tenantId = String(req.query.tenantId);
  if (req.query.direction === 'IN' || req.query.direction === 'OUT') where.direction = req.query.direction;
  const rows = await prisma.tenantMessage.findMany({
    where,
    include: { tenant: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Number(req.query.limit) || 300, 1000),
  });
  // 依批次合併：同一次群發顯示成一筆；租客回覆各自一筆
  const batches = new Map<string, any>();
  for (const r of rows) {
    let b = batches.get(r.batchId);
    if (!b) {
      b = { batchId: r.batchId, direction: r.direction, createdAt: r.createdAt, text: r.text, attachments: r.attachments ?? [], unread: r.direction === 'IN' && !r.readAt, recipients: [] as any[] };
      batches.set(r.batchId, b);
    }
    b.recipients.push({ tenantId: r.tenantId, name: r.tenant.name, sent: r.sent, text: r.text });
  }
  res.json([...batches.values()]);
}

/** 未讀的租客回覆數（側邊欄紅點） */
export async function unreadCount(req: AuthRequest, res: Response) {
  const count = await prisma.tenantMessage.count({ where: { userId: req.userId!, direction: 'IN', readAt: null } });
  res.json({ count });
}

/** 標記租客回覆為已讀（不帶 tenantId = 全部） */
export async function markRead(req: AuthRequest, res: Response) {
  const where: any = { userId: req.userId!, direction: 'IN', readAt: null };
  if (req.body?.tenantId) where.tenantId = String(req.body.tenantId);
  const r = await prisma.tenantMessage.updateMany({ where, data: { readAt: new Date() } });
  res.json({ updated: r.count });
}
