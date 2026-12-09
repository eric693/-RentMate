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
exports.periodLabel = exports.ymOf = exports.monthIndex = exports.cycleOf = exports.CYCLES = exports.isOpenEnd = exports.OPEN_END = void 0;
exports.feesOf = feesOf;
exports.cleanFees = cleanFees;
exports.periodsOf = periodsOf;
exports.periodContaining = periodContaining;
exports.subsidyMonths = subsidyMonths;
exports.billFor = billFor;
exports.subsidyOf = subsidyOf;
exports.baseAmountOf = baseAmountOf;
exports.passThroughOf = passThroughOf;
exports.generateMonthlyRentRecords = generateMonthlyRentRecords;
exports.generateCurrentPeriod = generateCurrentPeriod;
exports.rebuildSchedule = rebuildSchedule;
exports.addCredit = addCredit;
exports.chainCredit = chainCredit;
exports.applyCredit = applyCredit;
exports.settleOverpayment = settleOverpayment;
const client_1 = require("@prisma/client");
const app_1 = require("../app");
const dates_1 = require("../utils/dates");
// ── 帳單排程 ─────────────────────────────────────────────────
// 一份合約從起租月開始，每 billingCycle 個月開一張帳單（月繳＝1、季繳＝3…），
// 帳單掛在該期的第一個月（year/month），months 記這張涵蓋幾個月，最後一期到租約結束為止。
// 金額＝（月租＋每月固定費用）× 月數，明細存在 items，獲利分析靠它分出代收代付。
/** 不定期租約沒有到期日，endDate 存這個日期，既有的到期判斷都不會碰到它 */
exports.OPEN_END = new Date(Date.UTC(2099, 11, 31));
const isOpenEnd = (d) => !!d && new Date(d).getTime() >= exports.OPEN_END.getTime();
exports.isOpenEnd = isOpenEnd;
exports.CYCLES = { 1: '月繳', 2: '雙月繳', 3: '季繳', 6: '半年繳', 12: '年繳' };
/** 合約的每月固定費用，壞資料一律略過 */
function feesOf(c) {
    if (!Array.isArray(c.fees))
        return [];
    return c.fees
        .map((f) => ({ name: String(f?.name ?? '').trim().slice(0, 20), amount: Math.round(Number(f?.amount)), kind: (f?.kind === 'PASS' ? 'PASS' : 'INCOME') }))
        .filter((f) => f.name && Number.isFinite(f.amount) && f.amount > 0);
}
/** 前端送來的費用清單 → 乾淨的陣列；格式錯回傳字串錯誤 */
function cleanFees(input) {
    if (input == null || input === '')
        return [];
    if (!Array.isArray(input))
        return '費用格式不正確';
    if (input.length > 20)
        return '固定費用最多 20 項';
    const out = [];
    for (const f of input) {
        const name = String(f?.name ?? '').trim();
        if (!name && (f?.amount === '' || f?.amount == null))
            continue;
        if (!name)
            return '費用要填名稱';
        if (name.length > 20)
            return `費用名稱「${name}」太長`;
        const amount = Number(f?.amount);
        if (!Number.isFinite(amount) || amount < 0 || amount > 1000000)
            return `「${name}」金額不正確`;
        if (amount === 0)
            continue;
        out.push({ name, amount: Math.round(amount), kind: f?.kind === 'PASS' ? 'PASS' : 'INCOME' });
    }
    return out;
}
const cycleOf = (c) => (c.billingCycle && [1, 2, 3, 6, 12].includes(c.billingCycle) ? c.billingCycle : 1);
exports.cycleOf = cycleOf;
const monthIndex = (y, m) => y * 12 + (m - 1);
exports.monthIndex = monthIndex;
const fromIndex = (i) => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });
const ymOf = (d) => ({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 });
exports.ymOf = ymOf;
/** 合約所有帳期（到 untilIdx 為止） */
function periodsOf(c, untilIdx) {
    const s = (0, exports.ymOf)(c.startDate);
    const e = (0, exports.ymOf)(c.endDate);
    const first = (0, exports.monthIndex)(s.y, s.m);
    const last = Math.min((0, exports.monthIndex)(e.y, e.m), untilIdx ?? Infinity);
    const cycle = (0, exports.cycleOf)(c);
    const out = [];
    for (let i = first; i <= last && out.length < 2000; i += cycle) {
        const months = Math.min(cycle, (0, exports.monthIndex)(e.y, e.m) - i + 1);
        out.push({ ...fromIndex(i), months });
    }
    return out;
}
/** 某個月落在哪一期 */
function periodContaining(c, year, month) {
    const s = (0, exports.ymOf)(c.startDate);
    const e = (0, exports.ymOf)(c.endDate);
    const idx = (0, exports.monthIndex)(year, month);
    const first = (0, exports.monthIndex)(s.y, s.m);
    const last = (0, exports.monthIndex)(e.y, e.m);
    if (idx < first || idx > last)
        return null;
    const cycle = (0, exports.cycleOf)(c);
    const start = first + Math.floor((idx - first) / cycle) * cycle;
    return { ...fromIndex(start), months: Math.min(cycle, last - start + 1) };
}
/**
 * 租金補貼由政府直接撥給房東（已核定）時，每月補貼額從房客的帳單扣掉。
 * 補貼起訖日以月為單位比對；撥給房客的補貼跟房東帳單無關，不扣。
 */
function subsidyMonths(c, start, months) {
    const s = c.subsidy;
    if (!s || s.status !== 'APPROVED' || s.payout !== 'LANDLORD' || !(Number(s.amount) > 0))
        return { perMonth: 0, n: 0 };
    const idx = (d) => { const [y, m] = d.split('-').map(Number); return (0, exports.monthIndex)(y, m); };
    const from = s.start ? idx(s.start) : -Infinity;
    const to = s.end ? idx(s.end) : Infinity;
    const first = (0, exports.monthIndex)(start.year, start.month);
    let n = 0;
    for (let i = first; i < first + months; i++)
        if (i >= from && i <= to)
            n++;
    return { perMonth: Math.round(Number(s.amount)), n };
}
/** 一期帳單的金額與明細（start＝這期第一個月，用來比對補貼期間） */
function billFor(c, months, start) {
    const rent = Math.round(Number(c.monthlyRent));
    const items = [{ name: '租金', amount: rent * months, kind: 'RENT' }];
    for (const f of feesOf(c))
        items.push({ name: f.name, amount: f.amount * months, kind: f.kind });
    if (start) {
        const sub = subsidyMonths(c, start, months);
        if (sub.n)
            items.push({ name: '租金補貼（政府撥付房東）', amount: -Math.min(sub.perMonth, rent) * sub.n, kind: 'SUBSIDY' });
    }
    return { amount: Math.max(0, items.reduce((s, i) => s + i.amount, 0)), items };
}
/** 帳單裡由政府直接撥給房東的補貼（收入要加回來） */
function subsidyOf(r) {
    if (!Array.isArray(r.items))
        return 0;
    return -r.items.filter((i) => i?.kind === 'SUBSIDY').reduce((s, i) => s + Number(i?.amount ?? 0), 0);
}
/** 帳單的「排程金額」：items 加總；舊帳單沒有 items 就是月租 × 月數 */
function baseAmountOf(r, c) {
    if (Array.isArray(r.items) && r.items.length)
        return r.items.reduce((s, i) => s + Number(i?.amount ?? 0), 0);
    return Math.round(Number(c.monthlyRent)) * (r.months || 1);
}
/** 帳單裡代收代付（不算收入）的部分，按已收比例攤 */
function passThroughOf(r) {
    if (!Array.isArray(r.items))
        return { billed: 0, collected: 0 };
    const billed = r.items.filter((i) => i?.kind === 'PASS').reduce((s, i) => s + Number(i?.amount ?? 0), 0);
    if (!billed)
        return { billed: 0, collected: 0 };
    const amount = Number(r.amount);
    const paid = r.status === 'PAID' ? Number(r.paidAmount ?? r.amount) : r.status === 'PARTIAL' ? Number(r.paidAmount ?? 0) : 0;
    const collected = amount > 0 ? Math.round(Math.min(paid, amount) * billed / amount) : 0;
    return { billed, collected };
}
const periodLabel = (r) => {
    const n = r.months ?? 1;
    if (n <= 1)
        return `${r.year}/${String(r.month).padStart(2, '0')}`;
    const end = fromIndex((0, exports.monthIndex)(r.year, r.month) + n - 1);
    return `${r.year}/${String(r.month).padStart(2, '0')}～${end.year !== r.year ? `${end.year}/` : ''}${String(end.month).padStart(2, '0')}`;
};
exports.periodLabel = periodLabel;
/** 建一期帳單（已存在就不動）。回傳是否新建 */
async function upsertPeriod(c, p, today) {
    const dueDate = (0, dates_1.rentDueDate)(p.year, p.month, c.rentDueDay);
    const { amount, items } = billFor(c, p.months, p);
    const exists = await app_1.prisma.rentRecord.findUnique({ where: { contractId_year_month: { contractId: c.id, year: p.year, month: p.month } }, select: { id: true } });
    if (exists)
        return false;
    await app_1.prisma.rentRecord.create({
        data: {
            contractId: c.id, year: p.year, month: p.month, months: p.months, dueDate, amount, items: items,
            status: dueDate < today ? 'OVERDUE' : 'PENDING',
        },
    }).catch((e) => { if (e?.code !== 'P2002')
        throw e; });
    return true;
}
/**
 * 產生帳單：新合約／續約生效時用，開到「本月起算 2 個月後」為止（與原本一致），
 * 之後每月排程再補當期。建完會用預繳餘額自動抵扣。
 */
async function generateMonthlyRentRecords(contractId, now = new Date(), opts = {}) {
    const c = await app_1.prisma.contract.findUnique({ where: { id: contractId } });
    if (!c)
        return;
    const until = (0, exports.monthIndex)(now.getUTCFullYear(), now.getUTCMonth() + 1) + 2;
    const today = (0, dates_1.startOfTodayTaipei)(now);
    let created = 0;
    for (const p of periodsOf(c, until)) {
        if (opts.fromIdx != null && (0, exports.monthIndex)(p.year, p.month) + p.months - 1 < opts.fromIdx)
            continue;
        if (await upsertPeriod(c, p, today))
            created++;
    }
    if (created)
        await applyCredit(contractId);
}
/** 每月排程：替生效中的合約開「本月所在那一期」的帳單（季繳只有每季第一個月會真的開） */
async function generateCurrentPeriod(c, now = new Date()) {
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const p = periodContaining(c, y, m);
    if (!p)
        return false;
    const created = await upsertPeriod(c, p, (0, dates_1.startOfTodayTaipei)(now));
    if (created)
        await applyCredit(c.id);
    return created;
}
/**
 * 合約起租日、繳租日、租金、費用或繳費週期改了 → 重排帳單。
 * 只動「還沒收過錢、沒有電費、沒開發票」的帳單：刪掉後照新條件重開；收過錢的帳單保留不動。
 */
async function rebuildSchedule(contractId, now = new Date(), opts = {}) {
    const c = await app_1.prisma.contract.findUnique({ where: { id: contractId } });
    if (!c)
        return { removed: 0, created: 0, kept: 0 };
    const records = await app_1.prisma.rentRecord.findMany({
        where: { contractId },
        include: { _count: { select: { invoiceLinks: true, payments: true, transferReports: true } } },
    });
    const meterIds = new Set((await app_1.prisma.meterReading.findMany({ where: { rentRecordId: { in: records.map((r) => r.id) } }, select: { rentRecordId: true } })).map((m) => m.rentRecordId));
    const untouched = (r) => !(Number(r.paidAmount ?? 0) > 0) && r.status !== 'PAID' && !meterIds.has(r.id)
        && r._count.invoiceLinks === 0 && r._count.payments === 0 && r._count.transferReports === 0;
    const removable = records.filter(untouched);
    if (removable.length) {
        await app_1.prisma.reminderLog.deleteMany({ where: { rentRecordId: { in: removable.map((r) => r.id) } } });
        await app_1.prisma.rentRecord.deleteMany({ where: { id: { in: removable.map((r) => r.id) } } });
    }
    // 有電費但還沒收錢的帳單：只把排程那段（租金＋固定費用）換成新的，電費保留
    const fresh = await app_1.prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
    for (const r of records.filter((r) => !untouched(r) && meterIds.has(r.id) && !(Number(r.paidAmount ?? 0) > 0) && r._count.invoiceLinks === 0)) {
        const p = periodContaining(fresh, r.year, r.month);
        const extra = Number(r.amount) - baseAmountOf(r, c);
        const next = p && p.year === r.year && p.month === r.month ? billFor(fresh, p.months, p) : { amount: 0, items: [] };
        await app_1.prisma.rentRecord.update({
            where: { id: r.id },
            data: { amount: Math.max(0, next.amount + extra), items: next.items, months: p?.months ?? r.months, dueDate: (0, dates_1.rentDueDate)(r.year, r.month, fresh.rentDueDay) },
        });
    }
    // 從哪個月開始補開：被刪掉的那幾期起；起租日往前移就從新起租月起；原本完全沒帳單就全部開。
    // 不從頭補，避免把匯入時刻意略過（接手前已結清）的舊月份重新開出來。
    let fromIdx = (0, exports.monthIndex)(now.getUTCFullYear(), now.getUTCMonth() + 1);
    for (const r of removable)
        fromIdx = Math.min(fromIdx, (0, exports.monthIndex)(r.year, r.month));
    if (opts.oldStart && fresh.startDate < opts.oldStart) {
        const s0 = (0, exports.ymOf)(fresh.startDate);
        fromIdx = Math.min(fromIdx, (0, exports.monthIndex)(s0.y, s0.m));
    }
    if (!records.length)
        fromIdx = -Infinity;
    const before = await app_1.prisma.rentRecord.count({ where: { contractId } });
    if (['ACTIVE', 'EXPIRED', 'TERMINATED'].includes(fresh.status))
        await generateMonthlyRentRecords(contractId, now, { fromIdx });
    const after = await app_1.prisma.rentRecord.count({ where: { contractId } });
    return { removed: removable.length, created: after - before, kept: records.length - removable.length };
}
async function chainOf(contractId, db = app_1.prisma) {
    // 往後找到最新的一份，再往前收整條續約鏈
    let cur = contractId;
    for (let i = 0; i < 20; i++) {
        const next = await db.contract.findUnique({ where: { renewedFromId: cur }, select: { id: true } });
        if (!next)
            break;
        cur = next.id;
    }
    const ids = [cur];
    for (let i = 0; i < 20; i++) {
        const c = await db.contract.findUnique({ where: { id: ids[ids.length - 1] }, select: { renewedFromId: true } });
        if (!c?.renewedFromId || ids.includes(c.renewedFromId))
            break;
        ids.push(c.renewedFromId);
    }
    return ids; // [最新, …, 最舊]
}
async function addCredit(tx, contractId, amount, kind, note, rentRecordId) {
    const amt = Math.round(amount);
    if (!amt)
        return;
    await tx.rentCredit.create({ data: { contractId, amount: amt, kind, note: note ?? null, rentRecordId: rentRecordId ?? null } });
    await tx.contract.update({ where: { id: contractId }, data: { creditBalance: { increment: amt } } });
}
/** 整條續約鏈的預繳餘額 */
async function chainCredit(contractId) {
    const ids = await chainOf(contractId);
    const rows = await app_1.prisma.contract.findMany({ where: { id: { in: ids } }, select: { id: true, creditBalance: true } });
    return { ids, balance: rows.reduce((s, r) => s + Number(r.creditBalance), 0) };
}
/** 用預繳餘額抵沒繳清的帳單（最舊的先抵）。回傳抵了多少 */
async function applyCredit(contractId) {
    const ids = await chainOf(contractId);
    return app_1.prisma.$transaction(async (tx) => {
        await tx.$queryRaw `SELECT id FROM "Contract" WHERE id IN (${client_1.Prisma.join(ids)}) FOR UPDATE`;
        const sources = (await tx.contract.findMany({ where: { id: { in: ids } }, select: { id: true, creditBalance: true } }))
            .filter((c) => Number(c.creditBalance) > 0);
        let avail = sources.reduce((s, c) => s + Number(c.creditBalance), 0);
        if (avail <= 0)
            return 0;
        const open = await tx.rentRecord.findMany({
            where: { contractId: { in: ids }, status: { in: ['PENDING', 'OVERDUE', 'PARTIAL'] } },
            orderBy: [{ year: 'asc' }, { month: 'asc' }],
        });
        let used = 0;
        for (const r of open) {
            if (avail <= 0)
                break;
            const need = Number(r.amount) - Number(r.paidAmount ?? 0);
            if (need <= 0)
                continue;
            const use = Math.min(need, avail);
            const paid = Number(r.paidAmount ?? 0) + use;
            await tx.rentRecord.update({
                where: { id: r.id },
                data: {
                    paidAmount: paid, status: paid >= Number(r.amount) ? 'PAID' : 'PARTIAL',
                    paidDate: r.paidDate ?? new Date(), paymentMethod: r.paymentMethod ?? 'CREDIT',
                    notes: [r.notes, `預繳餘額抵扣 NT$${use.toLocaleString()}`].filter(Boolean).join('\n'),
                },
            });
            // 從有餘額的合約依序扣
            let left = use;
            for (const s of sources) {
                const bal = Number(s.creditBalance);
                if (left <= 0 || bal <= 0)
                    continue;
                const take = Math.min(bal, left);
                await addCredit(tx, s.id, -take, 'APPLY', `抵扣 ${(0, exports.periodLabel)(r)} 帳單`, r.id);
                s.creditBalance = new client_1.Prisma.Decimal(bal - take);
                left -= take;
            }
            avail -= use;
            used += use;
        }
        return used;
    });
}
/**
 * 收款後呼叫：這張帳單收超過應收 → 多的轉進預繳餘額，再拿去抵其他沒繳清的帳單。
 * 已開發票的部分不動（發票開多少，帳上的已收就至少留多少）。
 */
async function settleOverpayment(recordId) {
    const r = await app_1.prisma.rentRecord.findUnique({ where: { id: recordId } });
    if (!r)
        return 0;
    const { legallyInvoiced } = await Promise.resolve().then(() => __importStar(require('./einvoice/service')));
    const floor = Math.max(Number(r.amount), await legallyInvoiced(r.id));
    const excess = Math.round(Number(r.paidAmount ?? 0) - floor);
    if (excess <= 0)
        return 0;
    await app_1.prisma.$transaction(async (tx) => {
        await tx.$queryRaw `SELECT id FROM "Contract" WHERE id = ${r.contractId} FOR UPDATE`;
        const cur = await tx.rentRecord.findUniqueOrThrow({ where: { id: recordId } });
        const ex = Math.round(Number(cur.paidAmount ?? 0) - floor);
        if (ex <= 0)
            return;
        await tx.rentRecord.update({
            where: { id: recordId },
            data: { paidAmount: floor, status: floor >= Number(cur.amount) ? 'PAID' : cur.status, notes: [cur.notes, `多收 NT$${ex.toLocaleString()} 轉預繳餘額`].filter(Boolean).join('\n') },
        });
        await addCredit(tx, r.contractId, ex, 'OVERPAY', `${(0, exports.periodLabel)(cur)} 多收`, recordId);
    });
    await applyCredit(r.contractId);
    return excess;
}
