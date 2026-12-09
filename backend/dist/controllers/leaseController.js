"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.terminateContract = terminateContract;
exports.toOpenEnded = toOpenEnded;
exports.bulkOpenEnded = bulkOpenEnded;
exports.getCredit = getCredit;
exports.changeCredit = changeCredit;
exports.backfillPaid = backfillPaid;
exports.addContractNote = addContractNote;
exports.deleteContractNote = deleteContractNote;
const app_1 = require("../app");
const rentService_1 = require("../services/rentService");
const renewalService_1 = require("../services/renewalService");
const service_1 = require("../services/einvoice/service");
const dates_1 = require("../utils/dates");
const NT = (n) => `NT$${Math.round(n).toLocaleString()}`;
const dayOf = (v) => {
    const s = String(v ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return null;
    const d = new Date(`${s}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
};
async function ownContract(id, userId) {
    return app_1.prisma.contract.findFirst({
        where: { id, unit: { property: { userId } } },
        include: { renewal: { select: { id: true, status: true } }, tenant: true, unit: { include: { property: true } } },
    });
}
/** 算出解約後每張帳單要怎麼調；不寫資料庫 */
async function terminationPlan(contractId, moveOut, lastBill, penalty) {
    const c = await app_1.prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
    const records = await app_1.prisma.rentRecord.findMany({
        where: { contractId },
        include: { _count: { select: { invoiceLinks: true, payments: true, transferReports: true } } },
        orderBy: [{ year: 'asc' }, { month: 'asc' }],
    });
    const meter = await app_1.prisma.meterReading.findMany({ where: { rentRecordId: { in: records.map((r) => r.id) } }, select: { rentRecordId: true } });
    const hasMeter = new Set(meter.map((m) => m.rentRecordId));
    const mo = (0, rentService_1.ymOf)(moveOut);
    const moveIdx = (0, rentService_1.monthIndex)(mo.y, mo.m);
    const dim = new Date(Date.UTC(mo.y, mo.m, 0)).getUTCDate();
    const day = moveOut.getUTCDate();
    const lastFraction = lastBill === 'FULL' || day === dim ? 1 : lastBill === 'PRORATE' ? day / dim : 0;
    const rows = [];
    const errors = [];
    let lastRecordId = null;
    for (const r of records) {
        const s = (0, rentService_1.monthIndex)(r.year, r.month);
        const e = s + (r.months || 1) - 1;
        if (e < moveIdx) {
            lastRecordId = r.id;
            continue;
        }
        const amount = Number(r.amount);
        const paid = Number(r.paidAmount ?? 0);
        const base = (0, rentService_1.baseAmountOf)(r, c);
        const extra = Math.max(0, amount - base); // 電費等另外併進來的
        let newBase;
        let reason;
        if (s > moveIdx) {
            newBase = 0;
            reason = '退租後的帳期，取消';
        }
        else {
            lastRecordId = r.id;
            const used = (moveIdx - s) + lastFraction;
            newBase = Math.round(base * used / (r.months || 1));
            reason = lastFraction === 1 ? '退租當期照收' : lastBill === 'PRORATE' ? `按日計算（${day}/${dim} 天）` : '退租當月不收';
        }
        const newAmount = newBase + extra;
        if (newAmount === amount) {
            rows.push({ recordId: r.id, label: (0, rentService_1.periodLabel)(r), action: 'keep', oldAmount: amount, newAmount, paid, toCredit: 0, reason });
            continue;
        }
        const invoiced = await (0, service_1.legallyInvoiced)(r.id);
        if (invoiced > newAmount) {
            errors.push(`${(0, rentService_1.periodLabel)(r)} 已開發票 ${NT(invoiced)}，請先到「發票管理」作廢或開折讓`);
            continue;
        }
        const untouched = newAmount === 0 && paid === 0 && !hasMeter.has(r.id) && r._count.invoiceLinks === 0 && r._count.payments === 0 && r._count.transferReports === 0;
        rows.push({
            recordId: r.id, label: (0, rentService_1.periodLabel)(r), action: untouched ? 'delete' : 'update',
            oldAmount: amount, newAmount, paid, toCredit: Math.max(0, paid - newAmount), reason,
        });
    }
    if (penalty > 0 && !lastRecordId)
        errors.push('找不到可以加違約金的帳單');
    return { rows, errors, lastRecordId, penalty };
}
async function terminateContract(req, res) {
    const c = await ownContract(req.params.id, req.userId);
    if (!c) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    if (c.status === 'TERMINATED') {
        res.status(400).json({ error: '這份合約已經終止了' });
        return;
    }
    if (c.status === 'PENDING') {
        res.status(400).json({ error: '續約還沒生效，請直接刪除這份續約' });
        return;
    }
    if (c.renewal) {
        res.status(400).json({ error: '這份合約已經續約，要解約請處理續約後的那一份' });
        return;
    }
    const moveOut = dayOf(req.body.moveOutDate);
    if (!moveOut) {
        res.status(400).json({ error: '請選退租日' });
        return;
    }
    if (moveOut < c.startDate) {
        res.status(400).json({ error: '退租日不能早於起租日' });
        return;
    }
    if (!c.openEnded && moveOut > c.endDate) {
        res.status(400).json({ error: '退租日晚於到期日，不是提前解約' });
        return;
    }
    const lastBill = ['FULL', 'PRORATE', 'NONE'].includes(req.body.lastBill) ? req.body.lastBill : 'FULL';
    const penalty = req.body.penalty === '' || req.body.penalty == null ? 0 : Math.round(Number(req.body.penalty));
    if (!Number.isFinite(penalty) || penalty < 0 || penalty > 10000000) {
        res.status(400).json({ error: '違約金金額不正確' });
        return;
    }
    const note = String(req.body.note ?? '').trim().slice(0, 300);
    const plan = await terminationPlan(c.id, moveOut, lastBill, penalty);
    const credit = plan.rows.reduce((s, r) => s + r.toCredit, 0);
    if (req.body.preview) {
        res.json({ ...plan, credit });
        return;
    }
    if (plan.errors.length) {
        res.status(409).json({ error: plan.errors.join('\n') });
        return;
    }
    const today = (0, dates_1.startOfTodayTaipei)();
    await app_1.prisma.$transaction(async (tx) => {
        await tx.$queryRaw `SELECT id FROM "Contract" WHERE id = ${c.id} FOR UPDATE`;
        for (const row of plan.rows) {
            if (row.action === 'keep')
                continue;
            if (row.action === 'delete') {
                await tx.reminderLog.deleteMany({ where: { rentRecordId: row.recordId } });
                await tx.rentRecord.delete({ where: { id: row.recordId } });
                continue;
            }
            const r = await tx.rentRecord.findUniqueOrThrow({ where: { id: row.recordId } });
            const ratio = row.oldAmount > 0 ? row.newAmount / row.oldAmount : 0;
            const items = Array.isArray(r.items) ? r.items.map((i) => ({ ...i, amount: Math.round(Number(i.amount) * ratio) })) : r.items;
            const paid = Math.min(row.paid, row.newAmount);
            await tx.rentRecord.update({
                where: { id: r.id },
                data: {
                    amount: row.newAmount, items: items, paidAmount: row.paid > 0 ? paid : r.paidAmount,
                    status: row.newAmount === 0 || paid >= row.newAmount ? 'PAID' : paid > 0 ? 'PARTIAL' : r.dueDate < today ? 'OVERDUE' : 'PENDING',
                    notes: [r.notes, `提前解約：${row.reason}（${NT(row.oldAmount)} → ${NT(row.newAmount)}）`].filter(Boolean).join('\n'),
                },
            });
            if (row.toCredit > 0)
                await (0, rentService_1.addCredit)(tx, c.id, row.toCredit, 'TERMINATE', `提前解約，${row.label} 已收多出的部分`, r.id);
        }
        if (penalty > 0 && plan.lastRecordId) {
            const r = await tx.rentRecord.findUnique({ where: { id: plan.lastRecordId } });
            if (r) {
                const amount = Number(r.amount) + penalty;
                const items = [...(Array.isArray(r.items) ? r.items : []), { name: '違約金', amount: penalty, kind: 'INCOME' }];
                const paid = Number(r.paidAmount ?? 0);
                await tx.rentRecord.update({
                    where: { id: r.id },
                    data: { amount, items, status: paid >= amount ? 'PAID' : paid > 0 ? 'PARTIAL' : r.dueDate < today ? 'OVERDUE' : 'PENDING', notes: [r.notes, `提前解約違約金 ${NT(penalty)}`].filter(Boolean).join('\n') },
                });
            }
        }
        await tx.contract.update({
            where: { id: c.id },
            data: {
                endDate: moveOut, originalEndDate: c.originalEndDate ?? (c.openEnded ? null : c.endDate), openEnded: false,
                terminatedAt: moveOut, terminationNote: note || null, renewalStatus: 'DECLINED',
                status: moveOut < today ? 'TERMINATED' : 'ACTIVE',
            },
        });
    });
    await (0, rentService_1.applyCredit)(c.id);
    await (0, renewalService_1.syncUnitStatus)(c.unitId);
    // 行事曆排退租點交（退租日 10:00，前一天提醒）
    const ymdStr = moveOut.toISOString().slice(0, 10);
    if (new Date(`${ymdStr}T10:00:00+08:00`) > new Date()) {
        await app_1.prisma.calendarEvent.create({
            data: {
                userId: req.userId, createdBy: req.authUserId ?? req.userId, title: `退租點交：${c.unit.property.name} ${c.unit.unitNumber} ${c.tenant.name}`, type: 'MOVE',
                startAt: new Date(`${ymdStr}T10:00:00+08:00`), propertyId: c.unit.propertyId, unitId: c.unitId, tenantId: c.tenantId, remindMinutes: 1440, notifyTenant: false,
                notes: `提前解約${note ? `（${note}）` : ''}。點交時確認屋況、鑰匙、水電度數，結清後退還押金。`,
            },
        }).catch((e) => console.error('[terminate] calendar', e));
    }
    const after = await (0, rentService_1.chainCredit)(c.id);
    res.json({ ok: true, credit: after.balance, moveOut });
}
// ── 不定期租約 ─────────────────────────────────────────────
async function convertOne(id, userId) {
    const c = await ownContract(id, userId);
    if (!c)
        return '找不到合約';
    if (c.openEnded)
        return null;
    if (c.renewal)
        return `${c.unit.unitNumber} 已經續約了`;
    if (c.terminatedAt || c.status === 'TERMINATED')
        return `${c.unit.unitNumber} 已終止，不能轉不定期`;
    if (c.status === 'PENDING')
        return `${c.unit.unitNumber} 還沒生效`;
    const other = await app_1.prisma.contract.count({ where: { unitId: c.unitId, id: { not: c.id }, status: { in: ['ACTIVE', 'PENDING'] } } });
    if (other)
        return `${c.unit.unitNumber} 已經有新的租約`;
    const oldEnd = c.endDate;
    await app_1.prisma.contract.update({
        where: { id: c.id },
        data: { openEnded: true, originalEndDate: oldEnd, endDate: rentService_1.OPEN_END, status: 'ACTIVE', renewalStatus: null },
    });
    // 只補原到期日之後的帳期，之前的帳單維持原樣
    const e = (0, rentService_1.ymOf)(oldEnd);
    await (0, rentService_1.generateMonthlyRentRecords)(c.id, new Date(), { fromIdx: (0, rentService_1.monthIndex)(e.y, e.m) + 1 });
    await (0, renewalService_1.syncUnitStatus)(c.unitId);
    return null;
}
async function toOpenEnded(req, res) {
    const err = await convertOne(req.params.id, req.userId);
    if (err) {
        res.status(400).json({ error: err });
        return;
    }
    res.json({ ok: true });
}
/** 一次把勾選的已到期合約轉不定期 */
async function bulkOpenEnded(req, res) {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String).slice(0, 200) : [];
    if (!ids.length) {
        res.status(400).json({ error: '請勾選要轉換的合約' });
        return;
    }
    const errors = [];
    let converted = 0;
    for (const id of ids) {
        const e = await convertOne(id, req.userId);
        if (e)
            errors.push(e);
        else
            converted++;
    }
    res.json({ converted, errors });
}
// ── 預繳餘額 ─────────────────────────────────────────────
async function getCredit(req, res) {
    const c = await ownContract(req.params.id, req.userId);
    if (!c) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const { ids, balance } = await (0, rentService_1.chainCredit)(c.id);
    const entries = await app_1.prisma.rentCredit.findMany({ where: { contractId: { in: ids } }, orderBy: { createdAt: 'desc' }, take: 100 });
    res.json({ balance, entries: entries.map((e) => ({ ...e, amount: Number(e.amount) })) });
}
async function changeCredit(req, res) {
    const c = await ownContract(req.params.id, req.userId);
    if (!c) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const action = String(req.body.action ?? '');
    const note = String(req.body.note ?? '').trim().slice(0, 200) || null;
    if (action === 'apply') {
        res.json({ applied: await (0, rentService_1.applyCredit)(c.id), ...(await (0, rentService_1.chainCredit)(c.id)) });
        return;
    }
    const amount = Math.round(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 10000000) {
        res.status(400).json({ error: '金額不正確' });
        return;
    }
    const { ids, balance } = await (0, rentService_1.chainCredit)(c.id);
    if (action === 'refund' || (action === 'adjust' && amount < 0)) {
        const take = Math.abs(amount);
        if (take > balance) {
            res.status(400).json({ error: `預繳餘額只有 ${NT(balance)}` });
            return;
        }
        await app_1.prisma.$transaction(async (tx) => {
            const rows = await tx.contract.findMany({ where: { id: { in: ids } }, select: { id: true, creditBalance: true } });
            let left = take;
            for (const r of rows) {
                const bal = Number(r.creditBalance);
                if (left <= 0 || bal <= 0)
                    continue;
                const t = Math.min(bal, left);
                await (0, rentService_1.addCredit)(tx, r.id, -t, action === 'refund' ? 'REFUND' : 'ADJUST', note ?? (action === 'refund' ? '退還房客' : '手動調整'));
                left -= t;
            }
        });
    }
    else if (action === 'adjust') {
        await app_1.prisma.$transaction((tx) => (0, rentService_1.addCredit)(tx, c.id, amount, 'ADJUST', note ?? '手動調整'));
        await (0, rentService_1.applyCredit)(c.id);
    }
    else {
        res.status(400).json({ error: '不支援的動作' });
        return;
    }
    res.json(await (0, rentService_1.chainCredit)(c.id));
}
// ── 批次補登已繳 ─────────────────────────────────────────
/** 把「到期日 ≤ 截止日」的未繳帳單一次記成已收（接手前的舊帳）。不傳收據、不發通知 */
async function backfillPaid(req, res) {
    const through = dayOf(req.body.through);
    if (!through) {
        res.status(400).json({ error: '請選截止日期' });
        return;
    }
    const sameDay = req.body.paidDate ? dayOf(req.body.paidDate) : null;
    if (req.body.paidDate && !sameDay) {
        res.status(400).json({ error: '收款日期格式不正確' });
        return;
    }
    const contractId = req.body.contractId ? String(req.body.contractId) : null;
    if (contractId && !(await ownContract(contractId, req.userId))) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const records = await app_1.prisma.rentRecord.findMany({
        where: {
            status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] },
            dueDate: { lte: through },
            contract: { unit: { property: { userId: req.userId } }, ...(contractId ? { id: contractId } : {}) },
        },
        include: { contract: { include: { tenant: true, unit: true } } },
        orderBy: [{ year: 'asc' }, { month: 'asc' }],
    });
    const rows = records.map((r) => ({
        id: r.id, label: (0, rentService_1.periodLabel)(r), tenant: r.contract.tenant.name, unit: r.contract.unit.unitNumber,
        amount: Number(r.amount), paid: Number(r.paidAmount ?? 0), add: Number(r.amount) - Number(r.paidAmount ?? 0),
    }));
    const total = rows.reduce((s, r) => s + r.add, 0);
    if (req.body.preview) {
        res.json({ count: rows.length, total, rows: rows.slice(0, 200) });
        return;
    }
    const note = String(req.body.note ?? '').trim().slice(0, 100) || '批次補登已繳';
    for (const r of records) {
        await app_1.prisma.rentRecord.update({
            where: { id: r.id },
            data: {
                status: 'PAID', paidAmount: r.amount, paidDate: sameDay ?? r.dueDate, paymentMethod: r.paymentMethod ?? 'OTHER',
                notes: [r.notes, note].filter(Boolean).join('\n'),
            },
        });
    }
    res.json({ count: rows.length, total });
}
// ── 租約備註紀錄 ─────────────────────────────────────────
async function addContractNote(req, res) {
    const c = await ownContract(req.params.id, req.userId);
    if (!c) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const text = String(req.body.text ?? '').trim().slice(0, 500);
    if (!text) {
        res.status(400).json({ error: '請輸入備註內容' });
        return;
    }
    const me = await app_1.prisma.user.findUnique({ where: { id: req.authUserId ?? req.userId }, select: { name: true } }).catch(() => null);
    const log = Array.isArray(c.noteLog) ? c.noteLog : [];
    const next = [{ id: Math.random().toString(36).slice(2, 10), at: new Date().toISOString(), by: me?.name ?? '', text }, ...log].slice(0, 200);
    await app_1.prisma.contract.update({ where: { id: c.id }, data: { noteLog: next } });
    res.json(next);
}
async function deleteContractNote(req, res) {
    const c = await ownContract(req.params.id, req.userId);
    if (!c) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const log = (Array.isArray(c.noteLog) ? c.noteLog : []).filter((n) => n?.id !== req.params.noteId);
    await app_1.prisma.contract.update({ where: { id: c.id }, data: { noteLog: log } });
    res.json(log);
}
