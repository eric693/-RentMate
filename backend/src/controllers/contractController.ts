import { Response, Request } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { generateMonthlyRentRecords, rebuildSchedule, cleanFees, OPEN_END, isOpenEnd } from '../services/rentService';
import { cleanCoTenants, cleanSubsidy } from '../services/leaseFields';
import { sendTenantMessage, sendTenantMessages, sendLandlordMessage } from '../services/lineService';
import { signInviteFlex } from '../services/lineFlex';
import { renderDocument } from '../services/contractDocumentService';
import { checkContractCompliance } from '../services/aiService';
import crypto from 'crypto';

// 合約合規檢查：依內政部應記載/不得記載事項，產生報告並存入 complianceResult
export async function checkCompliance(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const contract = await prisma.contract.findFirst({
    where: { id, unit: { property: { userId: req.userId! } } },
  });
  if (!contract) {
    res.status(404).json({ error: '找不到合約' });
    return;
  }
  const result = await checkContractCompliance({
    monthlyRent: Number(contract.monthlyRent),
    depositAmount: Number(contract.depositAmount),
    startDate: contract.startDate,
    endDate: contract.endDate,
    rentDueDay: contract.rentDueDay,
    notes: contract.notes,
  });
  await prisma.contract.update({
    where: { id },
    data: { complianceResult: result as any, complianceCheckedAt: new Date() },
  });
  res.json(result);
}

export async function getContracts(req: AuthRequest, res: Response) {
  const userId = req.userId!;
  const { status } = req.query;

  const properties = await prisma.property.findMany({ where: { userId } });
  const propertyIds = properties.map((p) => p.id);
  const units = await prisma.unit.findMany({ where: { propertyId: { in: propertyIds } } });
  const unitIds = units.map((u) => u.id);

  const contracts = await prisma.contract.findMany({
    where: {
      unitId: { in: unitIds },
      ...(status ? { status: status as any } : {}),
    },
    include: {
      virtualAccount: true,
      unit: { include: { property: true } },
      tenant: true,
      rentRecords: { orderBy: { dueDate: 'desc' }, take: 1 },
      depositRefund: { include: { deductions: true } },
      renewal: { select: { id: true, startDate: true, endDate: true, monthlyRent: true, status: true, signedAt: true, signToken: true } },
      coSigners: { select: { name: true, phone: true, signedAt: true } },
    },
    orderBy: { endDate: 'asc' },
  });
  res.json(contracts);
}

/** 合約的附加欄位（新增、編輯共用）。回傳錯誤字串或要寫入的資料 */
export function leaseExtras(body: any): string | Record<string, any> {
  const out: Record<string, any> = {};
  if (body.billingCycle !== undefined) {
    const n = Number(body.billingCycle);
    if (![1, 2, 3, 6, 12].includes(n)) return '繳費週期不正確';
    out.billingCycle = n;
  }
  if (body.fees !== undefined) {
    const f = cleanFees(body.fees);
    if (typeof f === 'string') return f;
    out.fees = f;
  }
  if (body.coTenants !== undefined) {
    const t = cleanCoTenants(body.coTenants);
    if (typeof t === 'string') return t;
    out.coTenants = t;
  }
  if (body.subsidy !== undefined) {
    const v = cleanSubsidy(body.subsidy);
    if (typeof v === 'string') return v;
    out.subsidy = v ?? null;
  }
  return out;
}

export async function createContract(req: AuthRequest, res: Response) {
  const { unitId, tenantId, startDate, monthlyRent, depositAmount, depositPaid, rentDueDay, notes } = req.body;
  const openEnded = req.body.openEnded === true || req.body.openEnded === 'true';
  const endDate = openEnded ? OPEN_END.toISOString().slice(0, 10) : req.body.endDate;
  if (!unitId || !tenantId || !startDate || !endDate || !monthlyRent) {
    res.status(400).json({ error: '請填寫所有必填欄位' });
    return;
  }

  const unit = await prisma.unit.findFirst({ where: { id: unitId }, include: { property: true } });
  if (!unit || unit.property.userId !== req.userId!) {
    res.status(404).json({ error: '找不到房間' }); return;
  }
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, userId: req.userId! } });
  if (!tenant) { res.status(404).json({ error: '找不到租客' }); return; }

  // 表單送來的數字是字串，空字串代表沒填
  const rent = Number(monthlyRent);
  const deposit = depositAmount === undefined || depositAmount === '' ? rent * 2 : Number(depositAmount);
  const dueDay = rentDueDay === undefined || rentDueDay === '' ? 5 : Number(rentDueDay);
  if (!(rent > 0) || !(deposit >= 0)) { res.status(400).json({ error: '租金或押金金額不正確' }); return; }
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) { res.status(400).json({ error: '每月繳租日需為 1～31' }); return; }
  if (new Date(endDate) <= new Date(startDate)) { res.status(400).json({ error: '結束日期需晚於開始日期' }); return; }
  const extras = leaseExtras(req.body);
  if (typeof extras === 'string') { res.status(400).json({ error: extras }); return; }

  const contract = await prisma.contract.create({
    data: {
      unitId,
      tenantId,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      monthlyRent: rent,
      depositAmount: deposit,
      depositPaid: depositPaid ?? false,
      rentDueDay: dueDay,
      notes: notes || null,
      openEnded,
      ...extras,
    },
  });

  await prisma.unit.update({ where: { id: unitId }, data: { status: 'OCCUPIED' } });
  await generateMonthlyRentRecords(contract.id);

  res.status(201).json(contract);
}

export async function updateContract(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const contract = await prisma.contract.findFirst({
    where: { id },
    include: { unit: { include: { property: true } } },
  });
  if (!contract || contract.unit.property.userId !== req.userId!) {
    res.status(404).json({ error: '找不到合約' }); return;
  }
  const { startDate, status, notes, depositPaid, monthlyRent, depositAmount, rentDueDay } = req.body;
  const dueDay = rentDueDay !== undefined && rentDueDay !== '' ? Number(rentDueDay) : undefined;
  if (dueDay !== undefined && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) {
    res.status(400).json({ error: '每月繳租日需為 1～31' }); return;
  }
  if (status !== undefined && !['ACTIVE', 'EXPIRED', 'TERMINATED', 'PENDING'].includes(status)) { res.status(400).json({ error: '合約狀態不正確' }); return; }
  const rent = monthlyRent !== undefined && monthlyRent !== '' ? Number(monthlyRent) : undefined;
  if (rent !== undefined && !(rent > 0)) { res.status(400).json({ error: '月租金不正確' }); return; }
  const deposit = depositAmount !== undefined && depositAmount !== '' ? Number(depositAmount) : undefined;
  if (deposit !== undefined && !(deposit >= 0)) { res.status(400).json({ error: '押金不正確' }); return; }
  // 不定期：到期日改存 2099-12-31；取消不定期要給到期日
  const openEnded = req.body.openEnded === undefined ? undefined : req.body.openEnded === true || req.body.openEnded === 'true';
  let endDate: Date | undefined = req.body.endDate ? new Date(req.body.endDate) : undefined;
  if (openEnded === true) endDate = OPEN_END;
  if (openEnded === false && contract.openEnded && !req.body.endDate) { res.status(400).json({ error: '取消不定期請填到期日' }); return; }
  const start = startDate ? new Date(startDate) : contract.startDate;
  if (endDate && Number.isNaN(endDate.getTime())) { res.status(400).json({ error: '到期日格式不正確' }); return; }
  if (Number.isNaN(start.getTime())) { res.status(400).json({ error: '起租日格式不正確' }); return; }
  if ((endDate ?? contract.endDate) <= start) { res.status(400).json({ error: '結束日期需晚於開始日期' }); return; }
  const extras = leaseExtras(req.body);
  if (typeof extras === 'string') { res.status(400).json({ error: extras }); return; }

  const updated = await prisma.contract.update({
    where: { id },
    data: {
      startDate: startDate ? start : undefined,
      endDate,
      ...(openEnded !== undefined ? { openEnded } : {}),
      ...(openEnded === true && !contract.openEnded ? { originalEndDate: contract.endDate } : {}),
      status, notes, depositPaid,
      monthlyRent: rent,
      depositAmount: deposit,
      rentDueDay: dueDay,
      ...extras,
    },
  });
  // 影響帳單的欄位改了 → 重排還沒收過錢的帳單（rebill=false 可跳過）
  const changed = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  const billingChanged = updated.startDate.getTime() !== contract.startDate.getTime()
    || updated.endDate.getTime() !== contract.endDate.getTime()
    || updated.rentDueDay !== contract.rentDueDay
    || Number(updated.monthlyRent) !== Number(contract.monthlyRent)
    || updated.billingCycle !== contract.billingCycle
    || changed(updated.fees, contract.fees)
    || changed(updated.subsidy, contract.subsidy);
  let rebuilt: { removed: number; created: number; kept: number } | null = null;
  if (billingChanged && req.body.rebill !== false && updated.status !== 'PENDING') {
    rebuilt = await rebuildSchedule(id, new Date(), { oldStart: contract.startDate });
  }
  if (status) await (await import('../services/renewalService')).syncUnitStatus(contract.unitId);
  res.json({ ...updated, rebuilt });
}

export async function generateSignInvite(req: AuthRequest, res: Response) {
  const { id } = req.params;
  const contract = await prisma.contract.findFirst({
    where: { id },
    include: {
      unit: { include: { property: true } },
      tenant: true,
    },
  });
  if (!contract || contract.unit.property.userId !== req.userId!) {
    res.status(404).json({ error: '找不到合約' }); return;
  }
  if (contract.signedAt) {
    res.status(400).json({ error: '合約已完成簽署' }); return;
  }

  res.json(await issueSignInvite(id));
}

/** 產生簽署連結並用 LINE 傳給租客（續約也共用）。reuseToken：沿用既有連結（提醒用） */
export async function issueSignInvite(id: string, opts: { renewal?: boolean; reuseToken?: boolean; reminder?: boolean } = {}) {
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id }, include: { unit: { include: { property: true } }, tenant: true } });
  const token = opts.reuseToken && contract.signToken ? contract.signToken : crypto.randomBytes(24).toString('hex');
  if (token !== contract.signToken) await prisma.contract.update({ where: { id }, data: { signToken: token } });

  const baseUrl = process.env.APP_URL ?? 'http://localhost:6000';
  const signUrl = `${baseUrl}/sign/${token}`;

  const tenant = contract.tenant;
  const unitNum = contract.unit.unitNumber;
  const propName = contract.unit.property.name;

  let sent = false;
  if (tenant.lineUserId) {
    const text = `📄 ${opts.renewal ? '續約' : '合約'}簽署邀請\n\n您好 ${tenant.name}，\n房東邀請您簽署 ${propName} ${unitNum} 的${opts.renewal ? '續約' : '租賃'}合約。\n\n📋 合約期間：${new Date(contract.startDate).toLocaleDateString('zh-TW')} ～ ${isOpenEnd(contract.endDate) ? '不定期' : new Date(contract.endDate).toLocaleDateString('zh-TW')}\n💰 月租金：NT$${Number(contract.monthlyRent).toLocaleString()}\n\n請點擊以下連結完成電子簽署：\n${signUrl}\n\n⚠️ 連結僅供本次簽署使用，請勿轉發。`;
    sent = await sendTenantMessages(tenant.id, [signInviteFlex({
      tenantName: tenant.name, room: `${propName} ${unitNum}`, address: contract.unit.property.address,
      start: contract.startDate, end: contract.endDate, rent: Number(contract.monthlyRent), deposit: Number(contract.depositAmount), url: signUrl,
      renewal: opts.renewal, reminder: opts.reminder,
    })], text);
  }
  // 重新產生連結 = 重新發送，「已開啟」要從頭算
  if (!opts.reuseToken) await prisma.contract.update({ where: { id }, data: { documentSentAt: new Date(), signViewedAt: null } });
  return { token, signUrl, sent };
}

// ── 共同承租人簽署 ─────────────────────────────────────────
// 合約 coTenants 裡勾「需簽署」的人，各自有一條 /sign/:token 連結（ContractCoSigner），
// 簽名、IP、裝置、簽署當下的租約全文分開存證；主承租人的簽署（Contract.signedAt）不受影響。

const coKey = (name: string, phone: string) => `${name.trim()}|${String(phone ?? '').replace(/\D/g, '')}`;
const signUrlOf = (token: string) => `${process.env.APP_URL ?? ''}/sign/${token}`;

/** 依合約目前的共同承租人名單補齊／移除簽署連結（已簽的保留存證） */
export async function syncCoSigners(contractId: string) {
  const c = await prisma.contract.findUnique({ where: { id: contractId }, select: { coTenants: true } });
  if (!c) return [];
  const want = (Array.isArray(c.coTenants) ? (c.coTenants as any[]) : []).filter((t) => t?.name && t.signer !== false);
  const rows = await prisma.contractCoSigner.findMany({ where: { contractId }, orderBy: { createdAt: 'asc' } });
  const wantKeys = new Set(want.map((t) => coKey(t.name, t.phone)));
  const stale = rows.filter((r) => !r.signedAt && !wantKeys.has(coKey(r.name, r.phone)));
  if (stale.length) await prisma.contractCoSigner.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
  const have = new Set(rows.map((r) => coKey(r.name, r.phone)));
  for (const t of want) {
    if (have.has(coKey(t.name, t.phone))) continue;
    await prisma.contractCoSigner.create({ data: { contractId, name: String(t.name).trim(), phone: String(t.phone ?? '').replace(/\D/g, ''), token: crypto.randomBytes(24).toString('hex') } });
  }
  return prisma.contractCoSigner.findMany({ where: { contractId }, orderBy: { createdAt: 'asc' } });
}

function coSignerView(r: { id: string; name: string; phone: string; token: string; viewedAt: Date | null; signedAt: Date | null; signerName: string | null; image: string | null; document: string | null; ip: string | null; userAgent: string | null }, inList: boolean) {
  return {
    id: r.id, name: r.name, phone: r.phone, signUrl: signUrlOf(r.token),
    status: r.signedAt ? 'SIGNED' : r.viewedAt ? 'VIEWED' : 'SENT',
    removed: !inList, // 已從共同承租人名單移除，但簽過名的存證保留
    viewedAt: r.viewedAt, signedAt: r.signedAt, signerName: r.signerName,
    signature: r.signedAt ? { image: r.image, ip: r.ip, userAgent: r.userAgent, document: r.document, createdAt: r.signedAt } : null,
  };
}

async function coSignerList(contractId: string) {
  const c = await prisma.contract.findUnique({ where: { id: contractId }, select: { coTenants: true } });
  const keys = new Set((Array.isArray(c?.coTenants) ? (c!.coTenants as any[]) : []).filter((t) => t?.name && t.signer !== false).map((t) => coKey(t.name, t.phone)));
  return (await syncCoSigners(contractId)).map((r) => coSignerView(r, keys.has(coKey(r.name, r.phone))));
}

/** 後台：重新產生某位共同承租人的簽署連結（舊連結失效）；已簽署的不能重產 */
export async function resetCoSigner(req: AuthRequest, res: Response) {
  const row = await prisma.contractCoSigner.findFirst({ where: { id: req.params.signerId, contractId: req.params.id, contract: { unit: { property: { userId: req.userId! } } } } });
  if (!row) { res.status(404).json({ error: '找不到這位共同承租人' }); return; }
  if (row.signedAt) { res.status(400).json({ error: '已完成簽署，不能重新產生連結' }); return; }
  await prisma.contractCoSigner.update({ where: { id: row.id }, data: { token: crypto.randomBytes(24).toString('hex'), viewedAt: null } });
  res.json({ coSigners: await coSignerList(row.contractId) });
}

/** 簽署連結 token → 主承租人的合約，或某位共同承租人 */
export async function resolveSignToken(token: string) {
  const include = { unit: { include: { property: true } }, tenant: true } as const;
  const contract = await prisma.contract.findUnique({ where: { signToken: token }, include });
  if (contract) return { contract, coSigner: null };
  const coSigner = await prisma.contractCoSigner.findUnique({ where: { token } });
  if (!coSigner) return null;
  const c = await prisma.contract.findUnique({ where: { id: coSigner.contractId }, include });
  return c ? { contract: c, coSigner } : null;
}

export async function getContractByToken(req: Request, res: Response) {
  const { token } = req.params;
  const found = await resolveSignToken(token);
  if (!found) { res.status(404).json({ error: '連結無效或已過期' }); return; }
  const { contract, coSigner } = found;
  if (coSigner) {
    if (!coSigner.viewedAt && !coSigner.signedAt) await prisma.contractCoSigner.update({ where: { id: coSigner.id }, data: { viewedAt: new Date() } });
    res.json({
      signature: coSigner.signedAt ? coSigner.image : null,
      id: contract.id,
      signedAt: coSigner.signedAt,
      signerName: coSigner.signerName,
      startDate: contract.startDate,
      endDate: contract.endDate,
      monthlyRent: contract.monthlyRent,
      depositAmount: contract.depositAmount,
      rentDueDay: contract.rentDueDay,
      notes: contract.notes,
      unit: { unitNumber: contract.unit.unitNumber },
      property: { name: contract.unit.property.name, address: contract.unit.property.address },
      tenant: { name: coSigner.name },
      coSigner: { name: coSigner.name, primaryTenant: contract.tenant.name },
    });
    return;
  }
  // 第一次開啟連結 → 記錄，後台顯示「租客已開啟」
  if (!contract.signViewedAt && !contract.signedAt) {
    await prisma.contract.update({ where: { id: contract.id }, data: { signViewedAt: new Date() } });
  }
  const sig = contract.signedAt ? await prisma.contractSignature.findUnique({ where: { contractId: contract.id }, select: { image: true } }) : null;
  res.json({
    signature: sig?.image ?? null,
    id: contract.id,
    signedAt: contract.signedAt,
    signerName: contract.signerName,
    startDate: contract.startDate,
    endDate: contract.endDate,
    monthlyRent: contract.monthlyRent,
    depositAmount: contract.depositAmount,
    rentDueDay: contract.rentDueDay,
    notes: contract.notes,
    unit: { unitNumber: contract.unit.unitNumber },
    property: { name: contract.unit.property.name, address: contract.unit.property.address },
    tenant: { name: contract.tenant.name },
  });
}

export async function signContractByToken(req: Request, res: Response) {
  const { token } = req.params;
  const signerName = String(req.body.signerName ?? '').trim().slice(0, 50);
  const signature = String(req.body.signature ?? '');
  if (!req.body.agreed || !signerName) {
    res.status(400).json({ error: '請填寫姓名並確認同意' }); return;
  }
  // 手寫簽名：前端 canvas 輸出的 PNG
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature) || signature.length < 1500 || signature.length > 600_000) {
    res.status(400).json({ error: '請在簽名欄簽名' }); return;
  }

  const found = await resolveSignToken(token);
  if (!found) { res.status(404).json({ error: '連結無效' }); return; }
  const { contract, coSigner } = found;
  if (coSigner ? coSigner.signedAt : contract.signedAt) { res.status(400).json({ error: '合約已完成簽署' }); return; }
  if (coSigner && ['TERMINATED', 'EXPIRED'].includes(contract.status)) { res.status(400).json({ error: '這份合約已結束，不能再簽署' }); return; }

  const document = await renderDocument(contract.id).catch(() => null);
  const signedAt = new Date();
  const ua = String(req.headers['user-agent'] ?? '').slice(0, 300) || null;

  if (coSigner) {
    // 條件式更新：同一條連結同時送出兩次，只有一次算數
    const done = await prisma.contractCoSigner.updateMany({
      where: { id: coSigner.id, signedAt: null },
      data: { signedAt, signerName, image: signature, document, ip: req.ip ?? null, userAgent: ua },
    });
    if (!done.count) { res.status(400).json({ error: '合約已完成簽署' }); return; }
    const rest = await prisma.contractCoSigner.count({ where: { contractId: contract.id, signedAt: null } });
    const room = `${contract.unit.property.name} ${contract.unit.unitNumber}`;
    const when = signedAt.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
    await sendLandlordMessage(
      contract.unit.property.userId,
      [
        '✅ 共同承租人已完成線上簽約',
        '',
        `物件：${room}`,
        `主承租人：${contract.tenant.name}`,
        `共同承租人：${coSigner.name}（簽署人：${signerName}）`,
        `簽署時間：${when}`,
        `主承租人${contract.signedAt ? '已簽署' : '尚未簽署'}・其他共同承租人${rest ? `還有 ${rest} 位未簽` : '都已簽署'}`,
        '',
        `到「合約」查看簽名：\n${process.env.APP_URL ?? ''}/contracts`,
      ].join('\n'),
    );
    res.json({ signedAt, message: '簽署完成，感謝您！' });
    return;
  }
  await prisma.$transaction([
    prisma.contract.update({ where: { id: contract.id }, data: { signedAt, signerName } }),
    prisma.contractSignature.upsert({
      where: { contractId: contract.id },
      create: { contractId: contract.id, signerName, image: signature, document, ip: req.ip ?? null, userAgent: ua },
      update: { signerName, image: signature, document, ip: req.ip ?? null, userAgent: ua, createdAt: signedAt },
    }),
  ]);

  const room = `${contract.unit.property.name} ${contract.unit.unitNumber}`;
  const when = signedAt.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
  const baseUrl = process.env.APP_URL ?? '';
  await sendLandlordMessage(
    contract.unit.property.userId,
    `✅ 租客已完成線上簽約\n\n物件：${room}\n租客：${contract.tenant.name}\n簽署人：${signerName}\n簽署時間：${when}\n\n到「合約」查看簽名與已簽署的租約：\n${baseUrl}/contracts`,
  );
  await sendTenantMessage(
    contract.tenantId,
    `✅ 租約簽署完成\n\n物件：${room}\n簽署人：${signerName}\n簽署時間：${when}\n\n可隨時從以下連結查看已簽署的租約：\n${baseUrl}/sign/${token}`,
  );
  res.json({ signedAt, message: '簽署完成，感謝您！' });
}

/** 後台：簽署狀態與存證（簽名、時間、IP、裝置、簽署當下的租約全文） */
export async function getSigning(req: AuthRequest, res: Response) {
  const contract = await prisma.contract.findFirst({
    where: { id: req.params.id, unit: { property: { userId: req.userId! } } },
    include: { signature: true, tenant: true, unit: { include: { property: true } } },
  });
  if (!contract) { res.status(404).json({ error: '找不到合約' }); return; }
  const status = contract.signedAt ? 'SIGNED' : contract.signViewedAt ? 'VIEWED' : contract.documentSentAt || contract.signToken ? 'SENT' : 'NOT_SENT';
  res.json({
    status,
    sentAt: contract.documentSentAt,
    viewedAt: contract.signViewedAt,
    signedAt: contract.signedAt,
    signerName: contract.signerName,
    signUrl: contract.signToken ? `${process.env.APP_URL ?? ''}/sign/${contract.signToken}` : null,
    tenantLineBound: Boolean(contract.tenant.lineUserId),
    coSigners: await coSignerList(contract.id),
    signature: contract.signature && {
      image: contract.signature.image,
      ip: contract.signature.ip,
      userAgent: contract.signature.userAgent,
      document: contract.signature.document,
      createdAt: contract.signature.createdAt,
    },
    room: `${contract.unit.property.name} ${contract.unit.unitNumber}`,
    tenantName: contract.tenant.name,
  });
}

// ── 續約（後台）──────────────────────────────────────────────
export async function renewContractApi(req: AuthRequest, res: Response) {
  const { renewContract } = await import('../services/renewalService');
  const b = req.body ?? {};
  const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
  const r = await renewContract(req.userId!, req.params.id, {
    monthlyRent: num(b.monthlyRent), months: num(b.months), rentDueDay: num(b.rentDueDay), depositAmount: num(b.depositAmount),
    sendInvite: b.sendInvite !== false,
  });
  if (!r.ok) { res.status(400).json({ error: r.error }); return; }
  res.status(201).json(r);
}

export async function declineRenewalApi(req: AuthRequest, res: Response) {
  const { declineRenewal } = await import('../services/renewalService');
  const r = await declineRenewal(req.userId!, req.params.id, !!req.body?.notifyTenant, req.authUserId);
  if (!r.ok) { res.status(400).json({ error: r.error }); return; }
  res.json(r);
}
