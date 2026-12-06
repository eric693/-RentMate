"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listPropertyFiles = listPropertyFiles;
exports.uploadPropertyFile = uploadPropertyFile;
exports.updatePropertyFile = updatePropertyFile;
exports.deletePropertyFile = deletePropertyFile;
exports.listRecipients = listRecipients;
exports.sendMessages = sendMessages;
exports.listMessages = listMessages;
exports.unreadCount = unreadCount;
exports.markRead = markRead;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const app_1 = require("../app");
const config_1 = require("../config");
const uploadService_1 = require("../services/uploadService");
const lineService_1 = require("../services/lineService");
const lineFlex_1 = require("../services/lineFlex");
// 房務檔案 ＋ 發訊息給租客（LINE）
// 流程：房務頁上傳照片／文件 → 勾選檔案「傳給租客」→ 訊息中心選收件人、寫內容 → LINE 推播
//       照片（JPG／PNG）直接以圖片訊息送出，其他檔案附下載連結；每次發送都留紀錄。
const CATEGORIES = ['PHOTO', 'NOTICE', 'DOC', 'OTHER'];
const MAX_RECIPIENTS = 300;
const MAX_ATTACH = 10;
const publicUrl = (p) => `${config_1.config.appUrl}/api${p}`; // 正式站只有 /api/ 轉給後端
const isLineImage = (mime) => mime === 'image/jpeg' || mime === 'image/png';
function fileOut(f) {
    return { ...f, unitNumber: f.unit?.unitNumber ?? null, unit: undefined, url: `/api${f.path}` };
}
// ── 房務檔案 ─────────────────────────────────────────────────
async function listPropertyFiles(req, res) {
    const propertyId = String(req.query.propertyId ?? '');
    const where = { userId: req.userId };
    if (propertyId)
        where.propertyId = propertyId;
    if (req.query.unitId)
        where.OR = [{ unitId: String(req.query.unitId) }, { unitId: null }];
    const files = await app_1.prisma.propertyFile.findMany({
        where,
        include: { unit: { select: { unitNumber: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
    });
    res.json(files.map(fileOut));
}
async function uploadPropertyFile(req, res) {
    const property = await app_1.prisma.property.findFirst({ where: { id: String(req.body.propertyId ?? ''), userId: req.userId } });
    if (!property) {
        res.status(404).json({ error: '找不到物件' });
        return;
    }
    let unitId = null;
    if (req.body.unitId) {
        const unit = await app_1.prisma.unit.findFirst({ where: { id: String(req.body.unitId), propertyId: property.id } });
        if (!unit) {
            res.status(400).json({ error: '房間不屬於這個物件' });
            return;
        }
        unitId = unit.id;
    }
    const saved = (0, uploadService_1.saveBase64File)(String(req.body.data ?? ''), 'files');
    if ('error' in saved) {
        res.status(400).json({ error: saved.error });
        return;
    }
    const name = String(req.body.name ?? '').trim().slice(0, 120) || path_1.default.basename(saved.path);
    const category = CATEGORIES.includes(req.body.category)
        ? req.body.category
        : saved.mime.startsWith('image/') ? 'PHOTO' : 'DOC';
    const f = await app_1.prisma.propertyFile.create({
        data: {
            userId: req.userId,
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
async function updatePropertyFile(req, res) {
    const f = await app_1.prisma.propertyFile.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!f) {
        res.status(404).json({ error: '找不到檔案' });
        return;
    }
    const data = {};
    if (req.body.name !== undefined)
        data.name = String(req.body.name).trim().slice(0, 120) || f.name;
    if (req.body.note !== undefined)
        data.note = String(req.body.note ?? '').trim().slice(0, 300) || null;
    if (req.body.category !== undefined && CATEGORIES.includes(req.body.category))
        data.category = req.body.category;
    if (req.body.unitId !== undefined) {
        if (!req.body.unitId)
            data.unitId = null;
        else {
            const unit = await app_1.prisma.unit.findFirst({ where: { id: String(req.body.unitId), propertyId: f.propertyId } });
            if (!unit) {
                res.status(400).json({ error: '房間不屬於這個物件' });
                return;
            }
            data.unitId = unit.id;
        }
    }
    const out = await app_1.prisma.propertyFile.update({ where: { id: f.id }, data, include: { unit: { select: { unitNumber: true } } } });
    res.json(fileOut(out));
}
async function deletePropertyFile(req, res) {
    const f = await app_1.prisma.propertyFile.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!f) {
        res.status(404).json({ error: '找不到檔案' });
        return;
    }
    await app_1.prisma.propertyFile.delete({ where: { id: f.id } });
    fs_1.default.unlink(path_1.default.join(app_1.UPLOAD_DIR, 'files', path_1.default.basename(f.path)), () => { });
    res.json({ ok: true });
}
// ── 收件人 ──────────────────────────────────────────────────
async function listRecipients(req, res) {
    const tenants = await app_1.prisma.tenant.findMany({
        where: { userId: req.userId },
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
async function sendMessages(req, res) {
    const ids = Array.isArray(req.body.tenantIds) ? [...new Set(req.body.tenantIds.map(String))] : [];
    const text = String(req.body.text ?? '').trim().slice(0, 4000);
    const fileIds = Array.isArray(req.body.fileIds) ? [...new Set(req.body.fileIds.map(String))].slice(0, MAX_ATTACH) : [];
    if (!ids.length) {
        res.status(400).json({ error: '請選擇收件人' });
        return;
    }
    if (ids.length > MAX_RECIPIENTS) {
        res.status(400).json({ error: `一次最多傳給 ${MAX_RECIPIENTS} 位租客` });
        return;
    }
    if (!text && !fileIds.length) {
        res.status(400).json({ error: '請輸入訊息內容或附上檔案' });
        return;
    }
    const tenants = await app_1.prisma.tenant.findMany({
        where: { id: { in: ids }, userId: req.userId },
        include: { contracts: { where: { status: 'ACTIVE' }, include: { unit: { include: { property: true } } }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (tenants.length !== ids.length) {
        res.status(404).json({ error: '有收件人找不到，請重新整理後再試' });
        return;
    }
    const files = fileIds.length ? await app_1.prisma.propertyFile.findMany({ where: { id: { in: fileIds }, userId: req.userId } }) : [];
    if (files.length !== fileIds.length) {
        res.status(404).json({ error: '有附件找不到（可能已被刪除）' });
        return;
    }
    const ordered = fileIds.map((id) => files.find((f) => f.id === id));
    // 圖片訊息最多 4 張（加上 1 則文字 = LINE 單次推播上限 5 則），其他附件放連結
    const images = ordered.filter((f) => isLineImage(f.mime)).slice(0, 4);
    const linked = ordered.filter((f) => !images.includes(f));
    const attachments = ordered.map((f) => ({ id: f.id, name: f.name, path: f.path, mime: f.mime }));
    const batchId = crypto_1.default.randomBytes(8).toString('hex');
    const results = [];
    for (const t of tenants) {
        const c = t.contracts[0];
        const room = c ? `${c.unit.property.name} ${c.unit.unitNumber}` : null;
        // 個人化：{{姓名}}、{{房號}}
        const body = text.replace(/\{\{\s*姓名\s*\}\}/g, t.name).replace(/\{\{\s*房號\s*\}\}/g, room ?? '');
        const parts = [];
        if (body)
            parts.push(body);
        if (linked.length)
            parts.push(`📎 附件：\n${linked.map((f) => `${f.name}\n${publicUrl(f.path)}`).join('\n')}`);
        const msgs = [];
        const plain = parts.join('\n\n').slice(0, 4900);
        if (body || linked.length) {
            // 卡片：房東名義的通知，附件做成按鈕（超過 3 個的放在內文連結）
            const btnFiles = linked.slice(0, 3);
            const extra = linked.slice(3);
            msgs.push((0, lineFlex_1.flex)(`📢 ${room ?? '房東通知'}：${body.slice(0, 60)}`, (0, lineFlex_1.card)({
                title: '📢 房東通知',
                subtitle: room ?? undefined,
                tone: 'brand',
                body: [
                    { type: 'text', text: body || '請查看附件', wrap: true, size: 'sm', color: '#1F2937' },
                    ...(extra.length ? [{ type: 'text', text: `📎 其他附件：\n${extra.map((f) => `${f.name}\n${publicUrl(f.path)}`).join('\n')}`, wrap: true, size: 'xs', color: '#6B7280', margin: 'lg' }] : []),
                ],
                buttons: btnFiles.map((f, i) => (0, lineFlex_1.uriButton)(`📎 ${f.name}`, publicUrl(f.path), i === 0)),
                note: '有問題可以直接在這裡回覆',
            })));
        }
        for (const f of images)
            msgs.push({ type: 'image', originalContentUrl: publicUrl(f.path), previewImageUrl: publicUrl(f.path) });
        const sent = t.lineUserId ? await (0, lineService_1.sendTenantMessages)(t.id, msgs, plain || undefined) : false;
        await app_1.prisma.tenantMessage.create({
            data: {
                userId: req.userId,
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
async function listMessages(req, res) {
    const where = { userId: req.userId };
    if (req.query.tenantId)
        where.tenantId = String(req.query.tenantId);
    if (req.query.direction === 'IN' || req.query.direction === 'OUT')
        where.direction = req.query.direction;
    const rows = await app_1.prisma.tenantMessage.findMany({
        where,
        include: { tenant: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Number(req.query.limit) || 300, 1000),
    });
    // 依批次合併：同一次群發顯示成一筆；租客回覆各自一筆
    const batches = new Map();
    for (const r of rows) {
        let b = batches.get(r.batchId);
        if (!b) {
            b = { batchId: r.batchId, direction: r.direction, createdAt: r.createdAt, text: r.text, attachments: r.attachments ?? [], unread: r.direction === 'IN' && !r.readAt, recipients: [] };
            batches.set(r.batchId, b);
        }
        b.recipients.push({ tenantId: r.tenantId, name: r.tenant.name, sent: r.sent, text: r.text });
    }
    res.json([...batches.values()]);
}
/** 未讀的租客回覆數（側邊欄紅點） */
async function unreadCount(req, res) {
    const count = await app_1.prisma.tenantMessage.count({ where: { userId: req.userId, direction: 'IN', readAt: null } });
    res.json({ count });
}
/** 標記租客回覆為已讀（不帶 tenantId = 全部） */
async function markRead(req, res) {
    const where = { userId: req.userId, direction: 'IN', readAt: null };
    if (req.body?.tenantId)
        where.tenantId = String(req.body.tenantId);
    const r = await app_1.prisma.tenantMessage.updateMany({ where, data: { readAt: new Date() } });
    res.json({ updated: r.count });
}
