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
exports.STATUS_LABEL = exports.MODE_LABEL = void 0;
exports.getOwners = getOwners;
exports.createOwner = createOwner;
exports.updateOwner = updateOwner;
exports.deleteOwner = deleteOwner;
exports.computeStatement = computeStatement;
exports.getStatements = getStatements;
exports.statementTrend = statementTrend;
exports.generateStatements = generateStatements;
exports.updateStatement = updateStatement;
exports.deleteStatement = deleteStatement;
exports.exportPayouts = exportPayouts;
exports.exportOwnerReport = exportOwnerReport;
exports.exportOwnerLedger = exportOwnerLedger;
const XLSX = __importStar(require("xlsx"));
const app_1 = require("../app");
const rentService_1 = require("../services/rentService");
const num = (v) => (v === '' || v == null ? null : Number(v));
const day = (v) => {
    if (!v)
        return null;
    const d = new Date(String(v));
    return isNaN(d.getTime()) ? undefined : d;
};
const r2 = (v) => Math.round(v * 100) / 100;
exports.MODE_LABEL = { MANAGED: '代管', SUBLEASE: '包租' };
exports.STATUS_LABEL = { NOT_SAVED: '未存檔', DRAFT: '試算', CONFIRMED: '已確認', PAID: '已撥款' };
const CATEGORY = { WATER: '水費', ELECTRICITY: '電費', GAS: '瓦斯', MANAGEMENT: '管理費', REPAIR: '修繕', INSURANCE: '保險', INTERNET: '網路', OTHER: '其他' };
function ownerData(body) {
    const payDay = Number(body.payDay ?? 10);
    return {
        name: String(body.name ?? '').trim().slice(0, 60),
        phone: String(body.phone ?? '').trim().slice(0, 30),
        email: String(body.email ?? '').trim() || null,
        idNumber: String(body.idNumber ?? '').trim().toUpperCase() || null,
        address: String(body.address ?? '').trim() || null,
        bankName: String(body.bankName ?? '').trim() || null,
        bankCode: String(body.bankCode ?? '').replace(/\D/g, '').slice(0, 7) || null,
        bankAccount: String(body.bankAccount ?? '').replace(/[^\d-]/g, '').slice(0, 20) || null,
        accountName: String(body.accountName ?? '').trim() || null,
        mode: body.mode === 'SUBLEASE' ? 'SUBLEASE' : 'MANAGED',
        feeType: body.feeType === 'FIXED' ? 'FIXED' : 'PERCENT',
        feeRate: num(body.feeRate),
        fixedFee: num(body.fixedFee),
        masterRent: num(body.masterRent),
        payDay: Number.isInteger(payDay) && payDay >= 1 && payDay <= 31 ? payDay : 10,
        contractStart: day(body.contractStart),
        contractEnd: day(body.contractEnd),
        notes: String(body.notes ?? '').trim() || null,
    };
}
function validate(d) {
    if (!d.name)
        return '請填寫屋主姓名';
    if (d.contractStart === undefined || d.contractEnd === undefined)
        return '委託日期格式不正確';
    if (d.contractStart && d.contractEnd && d.contractEnd < d.contractStart)
        return '委託迄日要在起日之後';
    if (d.mode === 'MANAGED') {
        if (d.feeType === 'PERCENT' && !(d.feeRate != null && d.feeRate >= 0 && d.feeRate <= 100))
            return '抽成比例要是 0～100%';
        if (d.feeType === 'FIXED' && !(d.fixedFee != null && d.fixedFee >= 0))
            return '請填寫每月固定管理費';
    }
    else if (!(Number(d.masterRent) > 0))
        return '包租請填寫每月付給屋主的租金';
    return null;
}
/** 屋主清單，附管理物業、房間數、出租數 */
async function getOwners(req, res) {
    const owners = await app_1.prisma.owner.findMany({
        where: { userId: req.userId },
        include: { properties: { include: { units: { select: { id: true, status: true } } } } },
        orderBy: { createdAt: 'asc' },
    });
    res.json(owners.map(({ properties, ...o }) => {
        const units = properties.flatMap((p) => p.units);
        return {
            ...o,
            properties: properties.map((p) => ({ id: p.id, name: p.name, address: p.address, unitCount: p.units.length })),
            unitCount: units.length,
            occupiedCount: units.filter((u) => u.status === 'OCCUPIED').length,
        };
    }));
}
async function createOwner(req, res) {
    const data = ownerData(req.body ?? {});
    const err = validate(data);
    if (err) {
        res.status(400).json({ error: err });
        return;
    }
    const owner = await app_1.prisma.owner.create({ data: { ...data, userId: req.userId } });
    await assignProperties(req.userId, owner.id, req.body?.propertyIds);
    res.status(201).json(owner);
}
async function updateOwner(req, res) {
    const owner = await app_1.prisma.owner.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!owner) {
        res.status(404).json({ error: '找不到屋主' });
        return;
    }
    const data = ownerData({ ...owner, ...req.body });
    const err = validate(data);
    if (err) {
        res.status(400).json({ error: err });
        return;
    }
    const updated = await app_1.prisma.owner.update({ where: { id: owner.id }, data: data });
    await assignProperties(req.userId, owner.id, req.body?.propertyIds);
    res.json(updated);
}
/** 指定屋主管理哪些物業（傳完整清單；沒傳不動） */
async function assignProperties(userId, ownerId, propertyIds) {
    if (!Array.isArray(propertyIds))
        return;
    const ids = propertyIds.filter((x) => typeof x === 'string');
    await app_1.prisma.$transaction([
        app_1.prisma.property.updateMany({ where: { userId, ownerId, id: { notIn: ids } }, data: { ownerId: null } }),
        app_1.prisma.property.updateMany({ where: { userId, id: { in: ids } }, data: { ownerId } }),
    ]);
}
/** 刪除屋主：物業保留（改為未指定），已撥款的結算還在就不能刪 */
async function deleteOwner(req, res) {
    const owner = await app_1.prisma.owner.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!owner) {
        res.status(404).json({ error: '找不到屋主' });
        return;
    }
    const paid = await app_1.prisma.ownerStatement.count({ where: { ownerId: owner.id, status: 'PAID' } });
    if (paid && req.query.force !== '1') {
        res.status(400).json({ error: `這位屋主有 ${paid} 筆已撥款的結算，刪除會一併刪掉撥款紀錄。確定要刪請再按一次「強制刪除」`, needForce: true });
        return;
    }
    await app_1.prisma.$transaction([
        app_1.prisma.property.updateMany({ where: { ownerId: owner.id }, data: { ownerId: null } }),
        app_1.prisma.owner.delete({ where: { id: owner.id } }),
    ]);
    res.json({ ok: true });
}
const monthRange = (year, month) => ({
    from: new Date(Date.UTC(year, month - 1, 1) - 8 * 3600e3),
    to: new Date(Date.UTC(year, month, 1) - 8 * 3600e3),
});
/** 某屋主某月的結算（不寫入）。adjustment：手動調整（正數加給屋主） */
async function computeStatement(owner, year, month, adjustment = 0) {
    const properties = await app_1.prisma.property.findMany({ where: { ownerId: owner.id }, include: { units: { select: { id: true, unitNumber: true } } } });
    const unitIds = properties.flatMap((p) => p.units.map((u) => u.id));
    const unitInfo = new Map(properties.flatMap((p) => p.units.map((u) => [u.id, { property: p.name, unit: u.unitNumber }])));
    const records = await app_1.prisma.rentRecord.findMany({
        where: { year, month, contract: { unitId: { in: unitIds } } },
        include: { contract: { include: { tenant: { select: { name: true } } } } },
    });
    const { from, to } = monthRange(year, month);
    const expenses = await app_1.prisma.expense.findMany({
        where: { chargeTo: 'OWNER', date: { gte: from, lt: to }, OR: [{ propertyId: { in: properties.map((p) => p.id) } }, { unitId: { in: unitIds } }] },
        include: { property: { select: { name: true } }, unit: { select: { unitNumber: true } } },
        orderBy: { date: 'asc' },
    });
    const rents = records.map((r) => {
        const pt = (0, rentService_1.passThroughOf)(r);
        const info = unitInfo.get(r.contract.unitId);
        return {
            property: info?.property ?? '', unit: info?.unit ?? '', tenant: r.contract.tenant.name, period: (0, rentService_1.periodLabel)(r),
            due: r2(Number(r.amount) - pt.billed), paid: r2(Number(r.paidAmount ?? 0) - pt.collected), pass: r2(pt.collected), subsidy: (0, rentService_1.subsidyOf)(r),
            status: r.status, dueDate: r.dueDate.toISOString().slice(0, 10),
        };
    }).sort((a, b) => (a.property + a.unit).localeCompare(b.property + b.unit, 'zh-Hant', { numeric: true }));
    const rentDue = rents.reduce((s, r) => s + r.due, 0);
    const rentCollected = rents.reduce((s, r) => s + r.paid, 0);
    const ownerExpenses = expenses.reduce((s, e) => s + Number(e.amount), 0);
    // 固定金額（包租租金、固定管理費）只在委託期間內計算；沒填委託起日時，這個月要有帳單才算（避免委託前的月份也算進去）
    const inTerm = (!owner.contractStart || to > owner.contractStart) && (!owner.contractEnd || from <= owner.contractEnd);
    const active = inTerm && (!!owner.contractStart || records.length > 0);
    let managementFee = 0;
    let masterRent = 0;
    let payable;
    let companyIncome;
    if (owner.mode === 'MANAGED') {
        managementFee = owner.feeType === 'FIXED' ? (active ? Number(owner.fixedFee ?? 0) : 0) : Math.round(rentCollected * Number(owner.feeRate ?? 0)) / 100;
        payable = rentCollected - managementFee - ownerExpenses + adjustment;
        companyIncome = managementFee;
    }
    else {
        masterRent = active ? Number(owner.masterRent ?? 0) : 0;
        payable = masterRent - ownerExpenses + adjustment;
        companyIncome = rentCollected - masterRent;
    }
    return {
        mode: owner.mode,
        rentDue: r2(rentDue), rentCollected: r2(rentCollected), managementFee: r2(managementFee), masterRent: r2(masterRent),
        ownerExpenses: r2(ownerExpenses), adjustment: r2(adjustment), payable: r2(payable), companyIncome: r2(companyIncome),
        details: {
            rents,
            expenses: expenses.map((e) => ({
                date: e.date.toISOString().slice(0, 10), property: e.property?.name ?? null, unit: e.unit?.unitNumber ?? null,
                category: CATEGORY[e.category] ?? e.category, description: e.description, amount: Number(e.amount),
            })),
            unpaid: rents.filter((r) => r.due - r.paid > 0.5).length,
            subsidy: r2(rents.reduce((s, r) => s + r.subsidy, 0)),
        },
    };
}
const ownerBrief = (o) => ({
    id: o.id, name: o.name, phone: o.phone, bankName: o.bankName, bankCode: o.bankCode, bankAccount: o.bankAccount, accountName: o.accountName,
    payDay: o.payDay, mode: o.mode, feeType: o.feeType, feeRate: o.feeRate, fixedFee: o.fixedFee, masterRent: o.masterRent,
});
/** 某月所有屋主的結算：已確認／已撥款的用存檔（數字不再變），其餘即時試算 */
async function monthRows(userId, year, month, ownerId) {
    const owners = await app_1.prisma.owner.findMany({ where: { userId, ...(ownerId ? { id: ownerId } : {}) }, orderBy: { name: 'asc' } });
    const saved = await app_1.prisma.ownerStatement.findMany({ where: { year, month, ownerId: { in: owners.map((o) => o.id) } } });
    const savedBy = new Map(saved.map((s) => [s.ownerId, s]));
    const rows = [];
    for (const owner of owners) {
        const s = savedBy.get(owner.id);
        const live = s && s.status !== 'DRAFT' ? null : await computeStatement(owner, year, month, Number(s?.adjustment ?? 0));
        rows.push({
            owner: ownerBrief(owner),
            statementId: s?.id ?? null, status: s?.status ?? 'NOT_SAVED', paidAt: s?.paidAt ?? null, note: s?.note ?? null,
            ...(live ?? {
                mode: s.mode, rentDue: Number(s.rentDue), rentCollected: Number(s.rentCollected), managementFee: Number(s.managementFee),
                masterRent: Number(s.masterRent), ownerExpenses: Number(s.ownerExpenses), adjustment: Number(s.adjustment), payable: Number(s.payable),
                companyIncome: Number(s.companyIncome), details: s.details,
            }),
        });
    }
    return rows;
}
function ym(req) {
    const t = new Date(Date.now() + 8 * 3600e3);
    const year = Number(req.query.year ?? req.body?.year) || t.getUTCFullYear();
    const month = Number(req.query.month ?? req.body?.month) || t.getUTCMonth() + 1;
    return month >= 1 && month <= 12 && year >= 2000 && year <= 2100 ? { year, month } : null;
}
async function getStatements(req, res) {
    const p = ym(req);
    if (!p) {
        res.status(400).json({ error: '年月不正確' });
        return;
    }
    const rows = await monthRows(req.userId, p.year, p.month);
    const sum = (k) => r2(rows.reduce((t, r) => t + Number(r[k]), 0));
    res.json({
        ...p, rows,
        summary: {
            owners: rows.length, rentDue: sum('rentDue'), rentCollected: sum('rentCollected'), payable: sum('payable'), companyIncome: sum('companyIncome'),
            ownerExpenses: sum('ownerExpenses'), unpaidPayouts: rows.filter((r) => r.status !== 'PAID').length,
            paidAmount: r2(rows.filter((r) => r.status === 'PAID').reduce((t, r) => t + r.payable, 0)),
        },
    });
}
/** 近 N 個月趨勢（所有屋主合計，或單一屋主） */
async function statementTrend(req, res) {
    const months = Math.min(12, Math.max(3, Number(req.query.months) || 6));
    const t = new Date(Date.now() + 8 * 3600e3);
    const out = [];
    for (let i = months - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - i, 1));
        const year = d.getUTCFullYear();
        const month = d.getUTCMonth() + 1;
        const rows = await monthRows(req.userId, year, month, req.query.ownerId ? String(req.query.ownerId) : undefined);
        out.push({
            month: `${month}月`, year, m: month,
            實收租金: r2(rows.reduce((s, r) => s + r.rentCollected, 0)),
            撥給屋主: r2(rows.reduce((s, r) => s + r.payable, 0)),
            我方收入: r2(rows.reduce((s, r) => s + r.companyIncome, 0)),
        });
    }
    res.json(out);
}
/** 產生／重算結算並存檔（已確認或已撥款的不會被覆蓋） */
async function generateStatements(req, res) {
    const p = ym(req);
    if (!p) {
        res.status(400).json({ error: '請指定年月' });
        return;
    }
    const owners = await app_1.prisma.owner.findMany({ where: { userId: req.userId, ...(req.body?.ownerId ? { id: String(req.body.ownerId) } : {}) } });
    let saved = 0;
    let skipped = 0;
    for (const owner of owners) {
        const existing = await app_1.prisma.ownerStatement.findUnique({ where: { ownerId_year_month: { ownerId: owner.id, ...p } } });
        if (existing && existing.status !== 'DRAFT') {
            skipped++;
            continue;
        }
        const c = await computeStatement(owner, p.year, p.month, Number(existing?.adjustment ?? 0));
        await app_1.prisma.ownerStatement.upsert({
            where: { ownerId_year_month: { ownerId: owner.id, ...p } },
            create: { ownerId: owner.id, ...p, ...c, details: c.details },
            update: { ...c, details: c.details },
        });
        saved++;
    }
    res.json({ saved, skipped });
}
/** 更新結算：狀態（確認、撥款、退回試算）、備註、手動調整（只有試算中可調） */
async function updateStatement(req, res) {
    const s = await app_1.prisma.ownerStatement.findFirst({ where: { id: req.params.id, owner: { userId: req.userId } }, include: { owner: true } });
    if (!s) {
        res.status(404).json({ error: '找不到結算' });
        return;
    }
    const { status, note, paidAt, adjustment } = req.body ?? {};
    if (status && !['DRAFT', 'CONFIRMED', 'PAID'].includes(status)) {
        res.status(400).json({ error: '狀態不正確' });
        return;
    }
    if (status === 'PAID' && s.status === 'DRAFT') {
        res.status(400).json({ error: '請先確認金額，再標記已撥款' });
        return;
    }
    const data = {};
    if (adjustment !== undefined) {
        if (s.status !== 'DRAFT') {
            res.status(400).json({ error: '已確認的結算不能再調整，請先退回試算' });
            return;
        }
        const a = Number(adjustment);
        if (!Number.isFinite(a) || Math.abs(a) > 10000000) {
            res.status(400).json({ error: '調整金額不正確' });
            return;
        }
        const c = await computeStatement(s.owner, s.year, s.month, a);
        Object.assign(data, c, { details: c.details });
    }
    if (note !== undefined)
        data.note = String(note ?? '').slice(0, 500) || null;
    if (status) {
        data.status = status;
        if (status === 'PAID') {
            const d = paidAt ? new Date(String(paidAt)) : new Date();
            if (isNaN(d.getTime())) {
                res.status(400).json({ error: '撥款日期不正確' });
                return;
            }
            data.paidAt = d;
        }
        else
            data.paidAt = null;
        // 確認時用最新數字（試算期間可能又收了款）
        if (status === 'CONFIRMED' && s.status === 'DRAFT' && adjustment === undefined) {
            const c = await computeStatement(s.owner, s.year, s.month, Number(s.adjustment));
            Object.assign(data, c, { details: c.details });
        }
    }
    const updated = await app_1.prisma.ownerStatement.update({ where: { id: s.id }, data });
    res.json(updated);
}
async function deleteStatement(req, res) {
    const s = await app_1.prisma.ownerStatement.findFirst({ where: { id: req.params.id, owner: { userId: req.userId } } });
    if (!s) {
        res.status(404).json({ error: '找不到結算' });
        return;
    }
    if (s.status === 'PAID') {
        res.status(400).json({ error: '已撥款的結算不能刪除，請先改回「已確認」' });
        return;
    }
    await app_1.prisma.ownerStatement.delete({ where: { id: s.id } });
    res.json({ ok: true });
}
// ── 匯出 ──────────────────────────────────────────────────────────
function sendXlsx(res, wb, filename) {
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buf);
}
function sheet(rows, widths) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map((wch) => ({ wch }));
    return ws;
}
/** 撥款清冊：某月每位屋主該撥多少、撥到哪個帳戶 */
async function exportPayouts(req, res) {
    const p = ym(req);
    if (!p) {
        res.status(400).json({ error: '年月不正確' });
        return;
    }
    const rows = await monthRows(req.userId, p.year, p.month);
    const data = [['屋主', '模式', '銀行', '銀行代碼', '帳號', '戶名', '實收租金', '抽成／管理費', '包租租金', '屋主負擔費用', '調整', '應撥金額', '撥款日', '狀態', '備註']];
    for (const r of rows) {
        data.push([r.owner.name, exports.MODE_LABEL[r.mode], r.owner.bankName, r.owner.bankCode, r.owner.bankAccount, r.owner.accountName ?? r.owner.name,
            r.rentCollected, r.managementFee, r.masterRent, r.ownerExpenses, r.adjustment, r.payable,
            r.paidAt ? new Date(r.paidAt).toISOString().slice(0, 10) : `每月 ${r.owner.payDay} 號`, exports.STATUS_LABEL[r.status], r.note]);
    }
    data.push(['合計', '', '', '', '', '', r2(rows.reduce((s, r) => s + r.rentCollected, 0)), r2(rows.reduce((s, r) => s + r.managementFee, 0)), r2(rows.reduce((s, r) => s + r.masterRent, 0)), r2(rows.reduce((s, r) => s + r.ownerExpenses, 0)), r2(rows.reduce((s, r) => s + r.adjustment, 0)), r2(rows.reduce((s, r) => s + r.payable, 0)), '', '', '']);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet(data, [14, 6, 12, 8, 18, 12, 11, 12, 10, 12, 8, 12, 12, 8, 20]), '撥款清冊');
    sendXlsx(res, wb, `撥款清冊_${p.year}-${String(p.month).padStart(2, '0')}.xlsx`);
}
/** 業主報表：單一屋主某月的對帳單（摘要、租金明細、屋主負擔費用） */
async function exportOwnerReport(req, res) {
    const p = ym(req);
    if (!p) {
        res.status(400).json({ error: '年月不正確' });
        return;
    }
    const [r] = await monthRows(req.userId, p.year, p.month, req.params.id);
    if (!r) {
        res.status(404).json({ error: '找不到屋主' });
        return;
    }
    const d = r.details;
    const summary = [
        [`業主報表　${p.year} 年 ${p.month} 月`], [],
        ['屋主', r.owner.name], ['合作模式', exports.MODE_LABEL[r.mode]],
        ['撥款帳戶', [r.owner.bankName, r.owner.bankCode, r.owner.bankAccount, r.owner.accountName].filter(Boolean).join(' ')], [],
        ['這期應收租金', r.rentDue], ['這期實收租金', r.rentCollected],
        ...(r.mode === 'MANAGED' ? [[r.owner.feeType === 'FIXED' ? '管理費（固定）' : `抽成（${Number(r.owner.feeRate ?? 0)}%）`, -r.managementFee]] : [['包租租金', r.masterRent]]),
        ['屋主負擔費用', -r.ownerExpenses],
        ...(r.adjustment ? [['調整', r.adjustment]] : []),
        ['應撥給屋主', r.payable], [],
        ['狀態', exports.STATUS_LABEL[r.status]], ...(r.paidAt ? [['撥款日', new Date(r.paidAt).toISOString().slice(0, 10)]] : []), ...(r.note ? [['備註', r.note]] : []),
        ...(d.subsidy ? [[], ['註：本期有政府租金補貼直接撥給出租人', d.subsidy]] : []),
    ];
    const rents = [['物業', '房號', '房客', '帳期', '應繳日', '應收', '實收', '未收', '狀態', '代收代付（不計）']];
    for (const x of d.rents)
        rents.push([x.property, x.unit, x.tenant, x.period, x.dueDate, x.due, x.paid, r2(Math.max(0, x.due - x.paid)), { PAID: '已繳', PARTIAL: '部分繳', PENDING: '待繳', OVERDUE: '逾期' }[x.status] ?? x.status, x.pass || null]);
    const ex = [['日期', '物業', '房號', '類別', '說明', '金額']];
    for (const x of d.expenses)
        ex.push([x.date, x.property, x.unit, x.category, x.description, x.amount]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet(summary, [22, 40]), '摘要');
    XLSX.utils.book_append_sheet(wb, sheet(rents, [14, 8, 12, 14, 12, 10, 10, 10, 8, 14]), '屋主明細');
    XLSX.utils.book_append_sheet(wb, sheet(ex, [12, 14, 8, 10, 28, 10]), '屋主負擔費用');
    sendXlsx(res, wb, `業主報表_${r.owner.name}_${p.year}-${String(p.month).padStart(2, '0')}.xlsx`);
}
/** 屋主明細：單一屋主一段期間每間房、每期的應收實收（from/to：YYYY-MM） */
async function exportOwnerLedger(req, res) {
    const owner = await app_1.prisma.owner.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!owner) {
        res.status(404).json({ error: '找不到屋主' });
        return;
    }
    const parse = (s) => { const m = String(s ?? '').match(/^(\d{4})-(\d{1,2})$/); return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null; };
    const from = parse(req.query.from);
    const to = parse(req.query.to);
    if (from == null || to == null || to < from || to - from > 35) {
        res.status(400).json({ error: '期間不正確（最多 36 個月）' });
        return;
    }
    const rows = [['月份', '物業', '房號', '房客', '帳期', '應收', '實收', '未收', '狀態']];
    const monthly = [['月份', '應收', '實收', '抽成／包租', '屋主負擔費用', '應撥給屋主']];
    for (let i = from; i <= to; i++) {
        const year = Math.floor(i / 12);
        const month = (i % 12) + 1;
        const c = await computeStatement(owner, year, month);
        for (const x of c.details.rents)
            rows.push([`${year}/${String(month).padStart(2, '0')}`, x.property, x.unit, x.tenant, x.period, x.due, x.paid, r2(Math.max(0, x.due - x.paid)), x.status]);
        monthly.push([`${year}/${String(month).padStart(2, '0')}`, c.rentDue, c.rentCollected, c.mode === 'MANAGED' ? c.managementFee : c.masterRent, c.ownerExpenses, c.payable]);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet(monthly, [10, 12, 12, 12, 14, 14]), '每月彙總');
    XLSX.utils.book_append_sheet(wb, sheet(rows, [10, 14, 8, 12, 14, 10, 10, 10, 8]), '屋主明細');
    sendXlsx(res, wb, `屋主明細_${owner.name}_${req.query.from}_${req.query.to}.xlsx`);
}
