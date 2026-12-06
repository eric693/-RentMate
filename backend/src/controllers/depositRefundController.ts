import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../app';
import { sendTenantMessage, sendTenantMessages } from '../services/lineService';
import { card, flex, row, txt, sep } from '../services/lineFlex';

async function verifyContractOwner(contractId: string, userId: string) {
  return prisma.contract.findFirst({
    where: { id: contractId, unit: { property: { userId } } },
    include: {
      unit: { include: { property: true } },
      tenant: true,
    },
  });
}

export async function getDepositRefund(req: AuthRequest, res: Response) {
  const { contractId } = req.params;
  const contract = await verifyContractOwner(contractId, req.userId!);
  if (!contract) { res.status(404).json({ error: '找不到合約' }); return; }

  const refund = await prisma.depositRefund.findUnique({
    where: { contractId },
    include: { deductions: { orderBy: { id: 'asc' } } },
  });
  res.json(refund ?? null);
}

export async function upsertDepositRefund(req: AuthRequest, res: Response) {
  const { contractId } = req.params;
  const contract = await verifyContractOwner(contractId, req.userId!);
  if (!contract) { res.status(404).json({ error: '找不到合約' }); return; }

  const { deductions = [], notes, status } = req.body;

  const totalDeductions = (deductions as { amount: number }[]).reduce(
    (s, d) => s + Number(d.amount), 0
  );
  const depositAmount = Number(contract.depositAmount);
  const refundAmount = Math.max(0, depositAmount - totalDeductions);

  const existing = await prisma.depositRefund.findUnique({ where: { contractId } });

  let refund;
  if (existing) {
    // Replace deductions
    await prisma.depositDeduction.deleteMany({ where: { depositRefundId: existing.id } });
    refund = await prisma.depositRefund.update({
      where: { contractId },
      data: {
        totalDeductions,
        refundAmount,
        notes: notes ?? existing.notes,
        status: status ?? existing.status,
        deductions: {
          create: (deductions as { description: string; amount: number; category?: string }[]).map((d) => ({
            description: d.description,
            amount: d.amount,
            category: d.category ?? 'OTHER',
          })),
        },
      },
      include: { deductions: true },
    });
  } else {
    refund = await prisma.depositRefund.create({
      data: {
        contractId,
        depositAmount,
        totalDeductions,
        refundAmount,
        notes,
        status: status ?? 'PENDING',
        deductions: {
          create: (deductions as { description: string; amount: number; category?: string }[]).map((d) => ({
            description: d.description,
            amount: d.amount,
            category: d.category ?? 'OTHER',
          })),
        },
      },
      include: { deductions: true },
    });
  }

  res.json(refund);
}

export async function confirmRefund(req: AuthRequest, res: Response) {
  const { contractId } = req.params;
  const contract = await verifyContractOwner(contractId, req.userId!);
  if (!contract) { res.status(404).json({ error: '找不到合約' }); return; }

  const refund = await prisma.depositRefund.findUnique({ where: { contractId } });
  if (!refund) { res.status(404).json({ error: '尚未建立退押紀錄' }); return; }

  const updated = await prisma.depositRefund.update({
    where: { contractId },
    data: { status: 'COMPLETED', refundDate: new Date() },
    include: { deductions: true },
  });
  // 退款完成 → 自動 LINE 通知租客明細（設定可關閉）
  let lineSent = false;
  if (refund.status !== 'COMPLETED') {
    const { isOn } = await import('../services/automation');
    if (await isOn(req.userId!, 'depositNotice')) {
      lineSent = await sendDepositNotice(contract, updated);
      if (lineSent) await prisma.depositRefund.update({ where: { contractId }, data: { notifiedAt: new Date() } });
    }
  }
  res.json({ ...updated, lineSent });
}

export async function notifyTenantRefund(req: AuthRequest, res: Response) {
  const { contractId } = req.params;
  const contract = await verifyContractOwner(contractId, req.userId!);
  if (!contract) { res.status(404).json({ error: '找不到合約' }); return; }

  const refund = await prisma.depositRefund.findUnique({
    where: { contractId },
    include: { deductions: { orderBy: { id: 'asc' } } },
  });
  if (!refund) { res.status(404).json({ error: '尚未建立退押紀錄' }); return; }

  const tenant = contract.tenant;
  const unitNum = contract.unit.unitNumber;
  const propName = contract.unit.property.name;

  const deductionLines = refund.deductions.length > 0
    ? refund.deductions.map((d) => `  • ${d.description}：-NT$${Number(d.amount).toLocaleString()}`).join('\n')
    : '  （無扣款項目）';

  const text = [
    `📋 押金退還明細`,
    ``,
    `您好 ${tenant.name}，`,
    `${propName} ${unitNum} 押金結算如下：`,
    ``,
    `💰 原始押金：NT$${Number(refund.depositAmount).toLocaleString()}`,
    ``,
    `📝 扣款明細：`,
    deductionLines,
    ``,
    `━━━━━━━━━━━━━━`,
    `🔴 扣款合計：NT$${Number(refund.totalDeductions).toLocaleString()}`,
    `🟢 應退金額：NT$${Number(refund.refundAmount).toLocaleString()}`,
    refund.status === 'COMPLETED' ? `\n✅ 已於 ${new Date(refund.refundDate!).toLocaleDateString('zh-TW')} 完成退款` : `\n⏳ 退款處理中，請稍候`,
    refund.notes ? `\n備註：${refund.notes}` : '',
  ].filter((l) => l !== undefined).join('\n');

  const sent = await sendTenantMessage(tenant.id, text);

  await prisma.depositRefund.update({
    where: { contractId },
    data: { notifiedAt: new Date() },
  });

  res.json({ sent, message: sent ? '已透過 LINE 發送明細給租客' : '租客尚未綁定 LINE，請手動告知' });
}

async function sendDepositNotice(
  contract: { tenant: { id: string; name: string }; unit: { unitNumber: string; property: { name: string } } },
  r: { depositAmount: unknown; totalDeductions: unknown; refundAmount: unknown; refundDate: Date | null; notes: string | null; deductions: { description: string; amount: unknown }[] },
) {
  const NT = (n: unknown) => `NT$${Math.round(Number(n)).toLocaleString()}`;
  const room = `${contract.unit.property.name} ${contract.unit.unitNumber}`;
  const d = r.refundDate ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(r.refundDate) : '';
  const text = `✅ 押金已退還\n\n${contract.tenant.name} 您好，${room} 押金已於 ${d} 退還。\n原始押金：${NT(r.depositAmount)}\n扣款合計：${NT(r.totalDeductions)}\n退還金額：${NT(r.refundAmount)}${r.notes ? `\n備註：${r.notes}` : ''}`;
  return sendTenantMessages(contract.tenant.id, [flex(`✅ 押金已退還 ${NT(r.refundAmount)}`, card({
    title: '✅ 押金已退還',
    subtitle: room,
    tone: 'success',
    body: [
      row('原始押金', NT(r.depositAmount)),
      ...r.deductions.slice(0, 8).map((x) => row(`－${x.description}`.slice(0, 16), `-${NT(x.amount)}`, { color: '#B91C1C' })),
      sep(),
      row('退還金額', NT(r.refundAmount), { bold: true, big: true, color: '#15803D' }),
      row('退款日期', d),
      ...(r.notes ? [txt(r.notes, { size: 'xs', color: '#6B7280', margin: 'md' })] : []),
      txt('謝謝您的承租，祝一切順利！', { size: 'xs', color: '#6B7280', margin: 'md' }),
    ],
  }))], text);
}
