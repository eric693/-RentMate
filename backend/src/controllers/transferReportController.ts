import crypto from 'crypto';
import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { config } from '../config';
import { saveBase64Image } from '../services/uploadService';
import { sendLandlordMessage, sendTenantMessage } from '../services/lineService';
import { payAccountText } from '../services/statementService';

// 租客回報「我已轉帳」：
//   1. 管理員在租客頁取得租客專屬付款連結 /pay/:token，傳給租客（免登入）
//   2. 租客在連結頁看到應繳金額與收款帳戶，轉帳後填金額／日期／末五碼／截圖回報
//   3. 系統 LINE 通知管理員，後台房租鈴跳窗響鈴
//   4. 管理員對過存摺按「確認入帳」→ 寫入租金單並 LINE 通知租客；查無款項則退回

const MAX_PENDING_PER_TENANT = 5;

const fmt = (n: number) => `NT$${n.toLocaleString()}`;
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);

async function activeContract(tenantId: string) {
  return prisma.contract.findFirst({
    where: { tenantId, status: 'ACTIVE' },
    include: { unit: { include: { property: true } } },
    orderBy: { createdAt: 'desc' },
  });
}

function outstandingOf(contractId: string) {
  return prisma.rentRecord.findMany({
    where: { contractId, status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });
}

// ── 管理員：取得（或產生）租客付款連結 ──────────────────────────
export async function getTenantPayLink(req: AuthRequest, res: Response) {
  const tenant = await prisma.tenant.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!tenant) {
    res.status(404).json({ error: '找不到租客' });
    return;
  }
  let token = tenant.payToken;
  if (!token || req.query.regenerate === '1') {
    token = crypto.randomBytes(18).toString('base64url');
    await prisma.tenant.update({ where: { id: tenant.id }, data: { payToken: token } });
  }
  res.json({ url: `${config.appUrl}/pay/${token}`, token });
}

// ── 管理員：收款帳戶（顯示在付款連結頁）──────────────────────────
export async function getBankInfo(req: AuthRequest, res: Response) {
  const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { bankInfo: true } });
  res.json({ bankInfo: user?.bankInfo ?? '' });
}

export async function updateBankInfo(req: AuthRequest, res: Response) {
  const bankInfo = String(req.body.bankInfo ?? '').trim().slice(0, 500);
  await prisma.user.update({ where: { id: req.userId! }, data: { bankInfo: bankInfo || null } });
  res.json({ bankInfo });
}

// ── 租客（公開，憑 token）：付款頁資料 ──────────────────────────
export async function getPayPage(req: Request, res: Response) {
  const tenant = await prisma.tenant.findUnique({
    where: { payToken: req.params.token },
    include: { user: { select: { name: true, bankInfo: true } } },
  });
  if (!tenant) {
    res.status(404).json({ error: '連結無效，請向管理員索取新的付款連結' });
    return;
  }
  const contract = await activeContract(tenant.id);
  const outstanding = contract ? await outstandingOf(contract.id) : [];
  const reports = await prisma.transferReport.findMany({
    where: { tenantId: tenant.id },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  res.json({
    tenantName: tenant.name,
    landlordName: tenant.user.name,
    // 合約有銀行虛擬帳號就顯示虛擬帳號，否則顯示房東的收款帳戶
    bankInfo: contract ? (await payAccountText(contract.id, tenant.userId)) ?? '' : tenant.user.bankInfo ?? '',
    room: contract ? `${contract.unit.property.name} ${contract.unit.unitNumber}` : null,
    monthlyRent: contract ? Number(contract.monthlyRent) : null,
    outstanding: outstanding.map((r) => ({
      id: r.id,
      year: r.year,
      month: r.month,
      dueDate: r.dueDate,
      remaining: Number(r.amount) - Number(r.paidAmount ?? 0),
      status: r.status,
    })),
    reports: reports.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      transferDate: r.transferDate,
      last5: r.last5,
      status: r.status,
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
    })),
  });
}

// ── 建立轉帳回報（付款連結頁與 LINE 官方帳號共用）──────────────
export type CreateReportResult =
  | { ok: true; id: string; amount: number; room: string; period: string | null; dateStr: string }
  | { ok: false; status: number; error: string };

export async function createTransferReport(
  tenant: { id: string; userId: string; name: string },
  input: { amount: number; dateStr: string; last5?: string; note?: string | null; screenshot?: string | null; rentRecordId?: string; source: 'LINK' | 'LINE' },
): Promise<CreateReportResult> {
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return { ok: false, status: 400, error: '請填寫正確的轉帳金額' };
  const dateStr = input.dateStr;
  const transferDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T12:00:00+08:00`) : null;
  if (!transferDate || isNaN(transferDate.getTime()) || transferDate.getTime() > Date.now() + 86400000) {
    return { ok: false, status: 400, error: '請填寫正確的轉帳日期' };
  }
  const last5 = String(input.last5 ?? '').replace(/\D/g, '');
  if (last5 && last5.length !== 5) return { ok: false, status: 400, error: '帳號末五碼請填 5 位數字' };
  const note = String(input.note ?? '').trim().slice(0, 200) || null;

  const pendingCount = await prisma.transferReport.count({ where: { tenantId: tenant.id, status: 'PENDING' } });
  if (pendingCount >= MAX_PENDING_PER_TENANT) {
    return { ok: false, status: 429, error: '您已有多筆回報等待管理員確認，請稍候或直接聯絡管理員' };
  }

  // 對應的租金單：租客有選就用（須是自己現行合約的未結清帳單），否則取最早一筆未結清
  const contract = await activeContract(tenant.id);
  const outstanding = contract ? await outstandingOf(contract.id) : [];
  const chosen = input.rentRecordId ? outstanding.find((r) => r.id === input.rentRecordId) : outstanding[0];

  const report = await prisma.transferReport.create({
    data: {
      userId: tenant.userId,
      tenantId: tenant.id,
      rentRecordId: chosen?.id ?? null,
      amount,
      transferDate,
      last5: last5 || null,
      screenshot: input.screenshot ?? null,
      note,
    },
  });

  const room = contract ? `${contract.unit.property.name} ${contract.unit.unitNumber}` : '';
  const period = chosen ? `${chosen.year}/${String(chosen.month).padStart(2, '0')}` : null;
  await sendLandlordMessage(
    tenant.userId,
    `💰 租客回報已轉帳${input.source === 'LINE' ? '（LINE）' : ''}\n\n${room ? `${room} ` : ''}${tenant.name}\n金額：${fmt(amount)}\n轉帳日：${dateStr}${last5 ? `\n末五碼：${last5}` : ''}${period ? `\n期別：${period}` : ''}${note ? `\n備註：${note}` : ''}\n\n請對過存摺後到「轉帳回報」確認入帳：\n${config.appUrl}/finance/transfers`,
  );
  return { ok: true, id: report.id, amount, room, period, dateStr };
}

// ── 租客（公開，憑 token）：回報已轉帳 ──────────────────────────
export async function submitTransferReport(req: Request, res: Response) {
  const tenant = await prisma.tenant.findUnique({ where: { payToken: req.params.token } });
  if (!tenant) {
    res.status(404).json({ error: '連結無效，請向管理員索取新的付款連結' });
    return;
  }
  // 先驗證欄位再存截圖，避免無效回報留下孤兒檔案
  const amount = Math.round(Number(req.body.amount));
  const dateStr = String(req.body.transferDate ?? '');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    res.status(400).json({ error: '請填寫正確的轉帳金額' });
    return;
  }
  const screenshot = typeof req.body.screenshot === 'string' && req.body.screenshot
    ? saveBase64Image(req.body.screenshot, 'transfers')
    : null;
  const r = await createTransferReport(tenant, {
    amount,
    dateStr,
    last5: req.body.last5,
    note: req.body.note,
    screenshot,
    rentRecordId: req.body.rentRecordId,
    source: 'LINK',
  });
  if (!r.ok) {
    res.status(r.status).json({ error: r.error });
    return;
  }
  res.status(201).json({ id: r.id, status: 'PENDING' });
}

// ── 管理員：回報清單 ─────────────────────────────────────────
export async function listTransferReports(req: AuthRequest, res: Response) {
  const status = String(req.query.status ?? '');
  const reports = await prisma.transferReport.findMany({
    where: {
      userId: req.userId!,
      ...(['PENDING', 'CONFIRMED', 'REJECTED'].includes(status) ? { status: status as any } : {}),
    },
    include: {
      tenant: {
        include: {
          contracts: { where: { status: 'ACTIVE' }, include: { unit: { include: { property: true } } }, take: 1 },
        },
      },
      rentRecord: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json(reports.map((r) => {
    const c = r.tenant.contracts[0];
    return {
      id: r.id,
      tenantId: r.tenantId,
      tenantName: r.tenant.name,
      tenantPhone: r.tenant.phone,
      room: c ? `${c.unit.property.name} ${c.unit.unitNumber}` : '',
      amount: Number(r.amount),
      transferDate: r.transferDate,
      last5: r.last5,
      screenshot: r.screenshot,
      note: r.note,
      status: r.status,
      rejectReason: r.rejectReason,
      handledAt: r.handledAt,
      createdAt: r.createdAt,
      rentRecord: r.rentRecord
        ? {
            id: r.rentRecord.id,
            year: r.rentRecord.year,
            month: r.rentRecord.month,
            amount: Number(r.rentRecord.amount),
            paidAmount: Number(r.rentRecord.paidAmount ?? 0),
            status: r.rentRecord.status,
          }
        : null,
    };
  }));
}

async function findOwnPending(id: string, userId: string) {
  return prisma.transferReport.findFirst({ where: { id, userId, status: 'PENDING' }, include: { tenant: true } });
}

// ── 確認入帳（管理員按鈕、匯入對帳單自動比對共用）──────────────────
export type ApplyResult =
  | { ok: true; rentStatus: 'PAID' | 'PARTIAL'; lineSent: boolean; rentRecordId: string }
  | { ok: false; status: number; error: string };

export async function applyTransferReport(
  reportId: string,
  userId: string,
  opts: { amount?: number; rentRecordId?: string; payment?: { providerTxnId: string; provider: string; payerName?: string; raw?: unknown } } = {},
): Promise<ApplyResult> {
  const report = await findOwnPending(reportId, userId);
  if (!report) return { ok: false, status: 404, error: '找不到待確認的回報（可能已處理過）' };
  const amount = opts.amount != null ? Math.round(Number(opts.amount)) : Number(report.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, status: 400, error: '入帳金額不正確' };
  const rentRecordId = opts.rentRecordId ?? report.rentRecordId;
  const record = rentRecordId
    ? await prisma.rentRecord.findFirst({
        where: { id: rentRecordId, contract: { tenantId: report.tenantId, unit: { property: { userId } } } },
      })
    : null;
  if (!record) return { ok: false, status: 400, error: '請先選擇要入帳的租金單（這位租客目前沒有對應的未繳帳單）' };

  const totalPaid = Number(record.paidAmount ?? 0) + amount;
  const fullyPaid = totalPaid >= Number(record.amount);
  await prisma.$transaction([
    prisma.rentRecord.update({
      where: { id: record.id },
      data: {
        paidAmount: totalPaid,
        paidDate: report.transferDate,
        status: fullyPaid ? 'PAID' : 'PARTIAL',
        paymentMethod: 'TRANSFER',
      },
    }),
    prisma.transferReport.update({
      where: { id: report.id },
      data: { status: 'CONFIRMED', rentRecordId: record.id, amount, handledAt: new Date() },
    }),
    ...(opts.payment
      ? [prisma.payment.create({
          data: {
            userId,
            contractId: record.contractId,
            rentRecordId: record.id,
            amount,
            paidAt: report.transferDate,
            provider: opts.payment.provider,
            providerTxnId: opts.payment.providerTxnId,
            payerName: opts.payment.payerName,
            status: 'MANUAL',
            reconciledAt: new Date(),
            rawPayload: (opts.payment.raw ?? null) as any,
            note: '匯入對帳單，與租客轉帳回報（金額＋末五碼）相符，自動確認',
          },
        })]
      : []),
  ]);

  const period = `${record.year}/${String(record.month).padStart(2, '0')}`;
  const remaining = Number(record.amount) - totalPaid;
  const lineSent = await sendTenantMessage(
    report.tenantId,
    `✅ 已收到款項\n\n${report.tenant.name} 您好，您於 ${ymd(report.transferDate)} 的轉帳 ${fmt(amount)} 已確認入帳（${period} 租金）。${
      fullyPaid ? '\n本期已繳清，謝謝！' : `\n本期尚餘 ${fmt(remaining)} 未繳。`
    }`,
  );
  return { ok: true, rentStatus: fullyPaid ? 'PAID' : 'PARTIAL', lineSent, rentRecordId: record.id };
}

// ── 管理員：確認入帳 → 寫入租金單 + LINE 通知租客 ────────────────
export async function confirmTransferReport(req: AuthRequest, res: Response) {
  const r = await applyTransferReport(req.params.id, req.userId!, {
    amount: req.body.amount != null ? Number(req.body.amount) : undefined,
    rentRecordId: req.body.rentRecordId,
  });
  if (!r.ok) {
    res.status(r.status).json({ error: r.error });
    return;
  }
  res.json({ ok: true, rentStatus: r.rentStatus, lineSent: r.lineSent });
}

// ── 管理員：查無款項，退回 ───────────────────────────────────
export async function rejectTransferReport(req: AuthRequest, res: Response) {
  const report = await findOwnPending(req.params.id, req.userId!);
  if (!report) {
    res.status(404).json({ error: '找不到待確認的回報（可能已處理過）' });
    return;
  }
  const reason = String(req.body.reason ?? '').trim().slice(0, 200) || '查無此筆入帳';
  await prisma.transferReport.update({
    where: { id: report.id },
    data: { status: 'REJECTED', rejectReason: reason, handledAt: new Date() },
  });
  const lineSent = await sendTenantMessage(
    report.tenantId,
    `⚠️ 轉帳回報未通過\n\n${report.tenant.name} 您好，您回報 ${ymd(report.transferDate)} 轉帳 ${fmt(Number(report.amount))}，管理員目前${reason}。\n請確認轉帳是否成功，或直接聯絡管理員。`,
  );
  res.json({ ok: true, lineSent });
}
