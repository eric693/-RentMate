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
exports.batchCreateContracts = batchCreateContracts;
exports.tenantOverview = tenantOverview;
exports.exportTenantReport = exportTenantReport;
const XLSX = __importStar(require("xlsx"));
const app_1 = require("../app");
const contractController_1 = require("./contractController");
const rentService_1 = require("../services/rentService");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const YM = /^(\d{4})-(\d{2})$/;
const STATUS_LABEL = { PAID: '已繳', PARTIAL: '部分繳', PENDING: '待繳', OVERDUE: '逾期' };
const CONTRACT_LABEL = { ACTIVE: '生效中', PENDING: '待生效', EXPIRED: '已到期', TERMINATED: '已終止' };
const ymLabel = (y, m) => `${y}/${String(m).padStart(2, '0')}`;
const paidOf = (r) => r.status === 'PAID' ? Number(r.paidAmount ?? r.amount) : r.status === 'PARTIAL' ? Number(r.paidAmount ?? 0) : 0;
const fmtDay = (d) => (d ? new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10) : '');
/** POST /contracts/batch：同一位房客一次簽多間 */
async function batchCreateContracts(req, res) {
    const { tenantId, startDate, rentDueDay, depositPaid, notes } = req.body ?? {};
    const openEnded = req.body?.openEnded === true || req.body?.openEnded === 'true';
    const endDate = openEnded ? rentService_1.OPEN_END.toISOString().slice(0, 10) : req.body?.endDate;
    const units = Array.isArray(req.body?.units) ? req.body.units : [];
    if (!tenantId || !DAY.test(String(startDate ?? '')) || !DAY.test(String(endDate ?? ''))) {
        res.status(400).json({ error: '請選房客並填寫起租日與到期日' });
        return;
    }
    if (units.length < 1) {
        res.status(400).json({ error: '請至少選一間房' });
        return;
    }
    if (units.length > 100) {
        res.status(400).json({ error: '一次最多 100 間' });
        return;
    }
    if (new Date(endDate) <= new Date(startDate)) {
        res.status(400).json({ error: '結束日期需晚於開始日期' });
        return;
    }
    const dueDay = rentDueDay === undefined || rentDueDay === '' ? 5 : Number(rentDueDay);
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
        res.status(400).json({ error: '每月繳租日需為 1～31' });
        return;
    }
    const ids = units.map((u) => String(u?.unitId ?? ''));
    if (new Set(ids).size !== ids.length) {
        res.status(400).json({ error: '同一間房選了兩次' });
        return;
    }
    const tenant = await app_1.prisma.tenant.findFirst({ where: { id: tenantId, userId: req.userId } });
    if (!tenant) {
        res.status(404).json({ error: '找不到房客' });
        return;
    }
    const found = await app_1.prisma.unit.findMany({ where: { id: { in: ids }, property: { userId: req.userId } }, include: { property: { select: { name: true } } } });
    if (found.length !== ids.length) {
        res.status(404).json({ error: '有房間找不到，請重新整理再選' });
        return;
    }
    const byId = new Map(found.map((u) => [u.id, u]));
    const label = (id) => { const u = byId.get(id); return `${u.property.name} ${u.unitNumber}`; };
    const rows = [];
    for (const u of units) {
        const rent = Number(u.monthlyRent);
        const deposit = u.depositAmount === undefined || u.depositAmount === '' || u.depositAmount === null ? rent * 2 : Number(u.depositAmount);
        if (!(rent > 0) || rent > 10000000) {
            res.status(400).json({ error: `${label(u.unitId)} 的月租金不正確` });
            return;
        }
        if (!(deposit >= 0) || deposit > 100000000) {
            res.status(400).json({ error: `${label(u.unitId)} 的押金不正確` });
            return;
        }
        rows.push({ unitId: u.unitId, rent, deposit });
    }
    // 租期重疊：同一間房已經有生效中或待生效、還沒結束的合約
    const busy = await app_1.prisma.contract.findMany({
        where: { unitId: { in: ids }, status: { in: ['ACTIVE', 'PENDING'] }, endDate: { gte: new Date(startDate) }, startDate: { lte: new Date(endDate) } },
        select: { unitId: true },
    });
    if (busy.length) {
        res.status(409).json({ error: `這些房間在這段期間已經有合約：${[...new Set(busy.map((b) => label(b.unitId)))].join('、')}`, busyUnitIds: busy.map((b) => b.unitId) });
        return;
    }
    const extras = (0, contractController_1.leaseExtras)(req.body);
    if (typeof extras === 'string') {
        res.status(400).json({ error: extras });
        return;
    }
    const created = await app_1.prisma.$transaction(rows.map((r) => app_1.prisma.contract.create({
        data: {
            unitId: r.unitId, tenantId, startDate: new Date(startDate), endDate: new Date(endDate),
            monthlyRent: r.rent, depositAmount: r.deposit, depositPaid: depositPaid === true, rentDueDay: dueDay,
            notes: notes || null, openEnded, ...extras,
        },
    })));
    await app_1.prisma.unit.updateMany({ where: { id: { in: ids } }, data: { status: 'OCCUPIED' } });
    for (const c of created)
        await (0, rentService_1.generateMonthlyRentRecords)(c.id);
    res.status(201).json({ created: created.length, contracts: created.map((c) => ({ id: c.id, unitId: c.unitId, room: label(c.unitId) })) });
}
async function loadTenant(req) {
    return app_1.prisma.tenant.findFirst({ where: { id: req.params.id, userId: req.userId } });
}
/** GET /tenants/:id/overview?year&month：這位房客所有房間的合約與收租 */
async function tenantOverview(req, res) {
    const tenant = await loadTenant(req);
    if (!tenant) {
        res.status(404).json({ error: '找不到房客' });
        return;
    }
    const now = new Date(Date.now() + 8 * 3600000);
    const year = Number(req.query.year) || now.getUTCFullYear();
    const month = Number(req.query.month) || now.getUTCMonth() + 1;
    if (month < 1 || month > 12 || year < 2000 || year > 2100) {
        res.status(400).json({ error: '年月不正確' });
        return;
    }
    const contracts = await app_1.prisma.contract.findMany({
        where: { tenantId: tenant.id },
        include: { unit: { include: { property: { select: { id: true, name: true } } } } },
        orderBy: [{ status: 'asc' }, { unit: { property: { name: 'asc' } } }, { unit: { unitNumber: 'asc' } }],
    });
    const ids = contracts.map((c) => c.id);
    // 近 12 個月（含選定月份）
    const startIdx = year * 12 + month - 1 - 11;
    const months = Array.from({ length: 12 }, (_, i) => ({ y: Math.floor((startIdx + i) / 12), m: ((startIdx + i) % 12) + 1 }));
    const records = ids.length ? await app_1.prisma.rentRecord.findMany({
        where: { contractId: { in: ids }, OR: [{ status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } }, { year: { gte: months[0].y } }] },
        select: { id: true, contractId: true, year: true, month: true, months: true, amount: true, paidAmount: true, status: true, dueDate: true },
    }) : [];
    const roomOf = new Map(contracts.map((c) => [c.id, `${c.unit.property.name} ${c.unit.unitNumber}`]));
    const rows = contracts.map((c) => {
        const mine = records.filter((r) => r.contractId === c.id);
        const open = mine.filter((r) => ['PENDING', 'OVERDUE', 'PARTIAL'].includes(r.status));
        const cur = mine.filter((r) => r.year === year && r.month === month);
        return {
            id: c.id, unitId: c.unitId, room: roomOf.get(c.id), propertyName: c.unit.property.name, unitNumber: c.unit.unitNumber,
            startDate: c.startDate, endDate: c.endDate, openEnded: (0, rentService_1.isOpenEnd)(c.endDate), status: c.status,
            monthlyRent: Number(c.monthlyRent), deposit: Number(c.depositAmount), depositPaid: c.depositPaid, billingCycle: c.billingCycle ?? 1,
            signed: !!c.signedAt,
            outstanding: open.reduce((s, r) => s + Number(r.amount) - Number(r.paidAmount ?? 0), 0),
            overdue: open.filter((r) => r.status === 'OVERDUE').length,
            monthDue: cur.reduce((s, r) => s + Number(r.amount), 0),
            monthPaid: cur.reduce((s, r) => s + paidOf(r), 0),
            monthStatus: cur[0]?.status ?? null,
        };
    });
    const live = rows.filter((r) => r.status === 'ACTIVE' || r.status === 'PENDING');
    const trend = months.map(({ y, m }) => {
        const rs = records.filter((r) => r.year === y && r.month === m);
        return { month: ymLabel(y, m), 應收: rs.reduce((s, r) => s + Number(r.amount), 0), 實收: rs.reduce((s, r) => s + paidOf(r), 0) };
    });
    const monthRecs = records.filter((r) => r.year === year && r.month === month);
    const statusCounts = { PAID: 0, PARTIAL: 0, PENDING: 0, OVERDUE: 0 };
    for (const r of monthRecs)
        statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
    const ends = live.filter((r) => !r.openEnded).map((r) => r.endDate.getTime());
    res.json({
        tenant: { id: tenant.id, name: tenant.name, phone: tenant.phone, email: tenant.email, tenantType: tenant.tenantType, companyName: tenant.companyName, companyTaxId: tenant.companyTaxId, lineBound: !!tenant.lineUserId },
        year, month, contracts: rows, trend, statusCounts,
        summary: {
            units: live.length,
            monthlyRent: live.reduce((s, r) => s + r.monthlyRent, 0),
            deposit: live.reduce((s, r) => s + r.deposit, 0),
            depositUnpaid: live.filter((r) => !r.depositPaid).reduce((s, r) => s + r.deposit, 0),
            outstanding: rows.reduce((s, r) => s + r.outstanding, 0),
            overdue: rows.reduce((s, r) => s + r.overdue, 0),
            monthDue: monthRecs.reduce((s, r) => s + Number(r.amount), 0),
            monthPaid: monthRecs.reduce((s, r) => s + paidOf(r), 0),
            nextEnd: ends.length ? new Date(Math.min(...ends)) : null,
        },
    });
}
/** GET /tenants/:id/report?from=YYYY-MM&to=YYYY-MM：合併報表（摘要、帳單明細、收款紀錄） */
async function exportTenantReport(req, res) {
    const tenant = await loadTenant(req);
    if (!tenant) {
        res.status(404).json({ error: '找不到房客' });
        return;
    }
    const f = YM.exec(String(req.query.from ?? '')), t = YM.exec(String(req.query.to ?? ''));
    if (!f || !t) {
        res.status(400).json({ error: '請選擇期間' });
        return;
    }
    const fi = Number(f[1]) * 12 + Number(f[2]) - 1, ti = Number(t[1]) * 12 + Number(t[2]) - 1;
    if (Number(f[2]) < 1 || Number(f[2]) > 12 || Number(t[2]) < 1 || Number(t[2]) > 12 || ti < fi || ti - fi > 35) {
        res.status(400).json({ error: '期間不正確（最多 36 個月）' });
        return;
    }
    const contracts = await app_1.prisma.contract.findMany({
        where: { tenantId: tenant.id },
        include: { unit: { include: { property: { select: { name: true } } } } },
        orderBy: [{ unit: { property: { name: 'asc' } } }, { unit: { unitNumber: 'asc' } }],
    });
    const ids = contracts.map((c) => c.id);
    const roomOf = new Map(contracts.map((c) => [c.id, `${c.unit.property.name} ${c.unit.unitNumber}`]));
    const all = ids.length ? await app_1.prisma.rentRecord.findMany({
        where: { contractId: { in: ids }, year: { gte: Math.floor(fi / 12), lte: Math.floor(ti / 12) } },
        orderBy: [{ year: 'asc' }, { month: 'asc' }],
    }) : [];
    const recs = all.filter((r) => { const i = r.year * 12 + r.month - 1; return i >= fi && i <= ti; })
        .sort((a, b) => (a.year * 12 + a.month) - (b.year * 12 + b.month) || roomOf.get(a.contractId).localeCompare(roomOf.get(b.contractId), 'zh-Hant'));
    const payments = recs.length ? await app_1.prisma.payment.findMany({
        where: { rentRecordId: { in: recs.map((r) => r.id) }, status: { in: ['MATCHED', 'MANUAL'] } },
        orderBy: { paidAt: 'asc' },
    }) : [];
    const who = tenant.tenantType === 'COMPANY' && tenant.companyName ? tenant.companyName : tenant.name;
    const period = `${f[1]}/${f[2]}～${t[1]}/${t[2]}`;
    const summaryRows = [
        [`${who} 租賃合併報表`], [`期間 ${period}`, '', `統編 ${tenant.companyTaxId ?? '—'}`, `聯絡人 ${tenant.name} ${tenant.phone}`], [],
        ['房間', '合約狀態', '租期', '月租金', '押金', '應收', '實收', '未收'],
    ];
    let tDue = 0, tPaid = 0;
    for (const c of contracts) {
        const mine = recs.filter((r) => r.contractId === c.id);
        if (!mine.length && c.status !== 'ACTIVE')
            continue;
        const due = mine.reduce((s, r) => s + Number(r.amount), 0), paid = mine.reduce((s, r) => s + paidOf(r), 0);
        tDue += due;
        tPaid += paid;
        summaryRows.push([roomOf.get(c.id), CONTRACT_LABEL[c.status] ?? c.status, `${fmtDay(c.startDate)} ～ ${(0, rentService_1.isOpenEnd)(c.endDate) ? '不定期' : fmtDay(c.endDate)}`, Number(c.monthlyRent), Number(c.depositAmount), due, paid, due - paid]);
    }
    summaryRows.push([], ['合計', '', '', '', '', tDue, tPaid, tDue - tPaid]);
    const detail = [['帳期', '房間', '到期日', '應收', '實收', '未收', '狀態']];
    for (const r of recs) {
        const due = Number(r.amount), paid = paidOf(r);
        detail.push([(0, rentService_1.periodLabel)(r), roomOf.get(r.contractId), fmtDay(r.dueDate), due, paid, due - paid, STATUS_LABEL[r.status] ?? r.status]);
    }
    const recRoom = new Map(recs.map((r) => [r.id, roomOf.get(r.contractId)]));
    const recPeriod = new Map(recs.map((r) => [r.id, (0, rentService_1.periodLabel)(r)]));
    const pays = [['收款日', '房間', '帳期', '金額', '付款人', '備註']];
    for (const p of payments)
        pays.push([fmtDay(p.paidAt), recRoom.get(p.rentRecordId) ?? '', recPeriod.get(p.rentRecordId) ?? '', Number(p.amount), p.payerName ?? '', p.note ?? '']);
    // 每月 × 房間 的樞紐表，公司會計最常要的
    const rooms = contracts.filter((c) => recs.some((r) => r.contractId === c.id));
    const pivot = [['月份', ...rooms.map((c) => roomOf.get(c.id)), '合計']];
    for (let i = fi; i <= ti; i++) {
        const y = Math.floor(i / 12), m = (i % 12) + 1;
        const vals = rooms.map((c) => recs.filter((r) => r.contractId === c.id && r.year === y && r.month === m).reduce((s, r) => s + Number(r.amount), 0));
        pivot.push([ymLabel(y, m), ...vals, vals.reduce((s, v) => s + v, 0)]);
    }
    const wb = XLSX.utils.book_new();
    const add = (rows, name, widths) => {
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!cols'] = widths.map((wch) => ({ wch }));
        XLSX.utils.book_append_sheet(wb, ws, name);
    };
    add(summaryRows, '摘要', [22, 10, 26, 10, 10, 12, 12, 12]);
    add(detail, '帳單明細', [16, 22, 12, 10, 10, 10, 8]);
    add(pivot, '每月各房應收', [10, ...rooms.map(() => 16), 12]);
    add(pays, '收款紀錄', [12, 22, 16, 10, 14, 24]);
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`合併報表_${who}_${req.query.from}_${req.query.to}.xlsx`)}`);
    res.send(buf);
}
