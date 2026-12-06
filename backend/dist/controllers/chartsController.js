"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCharts = getCharts;
const app_1 = require("../app");
// 總覽頁的經營圖表資料（圓餅圖、長條圖）
const TZ = 'Asia/Taipei';
const EXPENSE_LABEL = {
    WATER: '水費', ELECTRICITY: '電費', GAS: '瓦斯', MANAGEMENT: '管理費', REPAIR: '修繕', INSURANCE: '保險', INTERNET: '網路', OTHER: '其他',
};
const MAINT_LABEL = { PENDING: '待處理', IN_PROGRESS: '處理中', COMPLETED: '已完成', CANCELLED: '已取消' };
function taipeiYM(d) {
    const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).format(d).split('-').map(Number);
    return { y, m };
}
const key = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
async function getCharts(req, res) {
    const userId = req.userId;
    const now = new Date();
    const { y, m } = taipeiYM(now);
    // 最近 12 個月（含本月）
    const months = [];
    for (let i = 11; i >= 0; i--) {
        const mm = ((m - 1 - i) % 12 + 12) % 12 + 1;
        const yy = y + Math.floor((m - 1 - i) / 12);
        months.push({ y: yy, m: mm, k: key(yy, mm), label: `${yy % 100}/${mm}` });
    }
    const first = months[0];
    const rangeStart = new Date(`${first.k}-01T00:00:00+08:00`);
    const [properties, records, expenses, maint, tenants, contracts] = await Promise.all([
        app_1.prisma.property.findMany({ where: { userId }, include: { units: { select: { id: true, status: true } } } }),
        app_1.prisma.rentRecord.findMany({
            where: { contract: { unit: { property: { userId } } }, OR: [{ year: { gt: first.y } }, { year: first.y, month: { gte: first.m } }] },
            select: { year: true, month: true, amount: true, paidAmount: true, status: true, contract: { select: { unit: { select: { propertyId: true } } } } },
        }),
        app_1.prisma.expense.findMany({
            where: { date: { gte: rangeStart }, OR: [{ property: { userId } }, { unit: { property: { userId } } }] },
            select: { category: true, amount: true, date: true },
        }),
        app_1.prisma.maintenanceRequest.groupBy({ by: ['status'], where: { unit: { property: { userId } }, reportedAt: { gte: rangeStart } }, _count: true }),
        app_1.prisma.tenant.findMany({ where: { userId, contracts: { some: { status: 'ACTIVE' } } }, select: { lineUserId: true } }),
        app_1.prisma.contract.findMany({ where: { status: 'ACTIVE', unit: { property: { userId } } }, select: { endDate: true } }),
    ]);
    const paidOf = (r) => r.status === 'PAID' ? Number(r.paidAmount ?? r.amount) : Number(r.paidAmount ?? 0);
    // 1. 房間出租狀況
    const allUnits = properties.flatMap((p) => p.units);
    const occupancy = [
        { name: '已出租', value: allUnits.filter((u) => u.status === 'OCCUPIED').length },
        { name: '空房', value: allUnits.filter((u) => u.status === 'VACANT').length },
    ];
    // 2. 本月租金收款狀況（金額）
    const thisMonth = records.filter((r) => r.year === y && r.month === m);
    let collected = 0, pending = 0, overdue = 0;
    for (const r of thisMonth) {
        const paid = paidOf(r);
        collected += paid;
        const left = Math.max(0, Number(r.amount) - paid);
        if (r.status === 'OVERDUE')
            overdue += left;
        else
            pending += left;
    }
    const rentStatus = [
        { name: '已收', value: Math.round(collected) },
        { name: '待收', value: Math.round(pending) },
        { name: '逾期', value: Math.round(overdue) },
    ];
    // 3. 各物件本月應收 vs 已收
    const byProperty = properties.map((p) => {
        const rs = thisMonth.filter((r) => r.contract.unit.propertyId === p.id);
        return {
            name: p.name,
            應收: Math.round(rs.reduce((s, r) => s + Number(r.amount), 0)),
            已收: Math.round(rs.reduce((s, r) => s + paidOf(r), 0)),
        };
    }).filter((p) => p.應收 > 0);
    // 4. 近 12 個月租金收入 vs 支出
    const inc = new Map();
    for (const r of records)
        inc.set(key(r.year, r.month), (inc.get(key(r.year, r.month)) ?? 0) + paidOf(r));
    const exp = new Map();
    for (const e of expenses) {
        const t = taipeiYM(e.date);
        exp.set(key(t.y, t.m), (exp.get(key(t.y, t.m)) ?? 0) + Number(e.amount));
    }
    const incomeExpense = months.map((mo) => ({ month: mo.label, 收入: Math.round(inc.get(mo.k) ?? 0), 支出: Math.round(exp.get(mo.k) ?? 0) }));
    // 5. 近 12 個月支出類別
    const cat = new Map();
    for (const e of expenses)
        cat.set(e.category, (cat.get(e.category) ?? 0) + Number(e.amount));
    const expenseByCategory = [...cat.entries()]
        .map(([k, v]) => ({ name: EXPENSE_LABEL[k] ?? k, value: Math.round(v) }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value);
    // 6. 近 12 個月報修狀態
    const maintenance = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']
        .map((s) => ({ name: MAINT_LABEL[s], value: maint.find((x) => x.status === s)?._count ?? 0 }))
        .filter((x) => x.value > 0);
    // 7. 在租租客 LINE 綁定
    const lineBinding = [
        { name: '已綁定', value: tenants.filter((t) => t.lineUserId).length },
        { name: '未綁定', value: tenants.filter((t) => !t.lineUserId).length },
    ];
    // 8. 未來 12 個月合約到期數
    const future = months.map((_, i) => {
        const mm = ((m - 1 + i) % 12) + 1;
        const yy = y + Math.floor((m - 1 + i) / 12);
        return { k: key(yy, mm), month: `${yy % 100}/${mm}`, 到期: 0 };
    });
    for (const c of contracts) {
        const t = taipeiYM(c.endDate);
        const f = future.find((x) => x.k === key(t.y, t.m));
        if (f)
            f.到期++;
    }
    res.json({
        occupancy,
        rentStatus,
        byProperty,
        incomeExpense,
        expenseByCategory,
        maintenance,
        lineBinding,
        contractExpiry: future.map(({ month, 到期 }) => ({ month, 到期 })),
    });
}
