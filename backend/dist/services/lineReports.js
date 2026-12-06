"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TONE = exports.BRAND = void 0;
exports.monthlyReportFor = monthlyReportFor;
exports.monthlyReportFlex = monthlyReportFlex;
exports.weeklyAgendaFor = weeklyAgendaFor;
exports.weeklyAgendaFlex = weeklyAgendaFlex;
exports.sendMonthlyReports = sendMonthlyReports;
exports.sendWeeklyAgendas = sendWeeklyAgendas;
exports.sendUnboundReminders = sendUnboundReminders;
exports.moveInGuideMessages = moveInGuideMessages;
exports.replyMoveInGuide = replyMoveInGuide;
exports.sendMoveOutNotices = sendMoveOutNotices;
exports.bookMoveOut = bookMoveOut;
const crypto_1 = __importDefault(require("crypto"));
const app_1 = require("../app");
const lineService_1 = require("./lineService");
const lineFlex_1 = require("./lineFlex");
Object.defineProperty(exports, "BRAND", { enumerable: true, get: function () { return lineFlex_1.BRAND; } });
Object.defineProperty(exports, "TONE", { enumerable: true, get: function () { return lineFlex_1.TONE; } });
const automation_1 = require("./automation");
const APP = () => process.env.APP_URL ?? '';
const TZ = 'Asia/Taipei';
const NT = (n) => `NT$${Math.round(n).toLocaleString()}`;
const taipei = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const md = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric', weekday: 'short' }).format(d);
const hm = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const ymd = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
const pickerTime = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(' ', 'T');
const CAT = { WATER: '水費', ELECTRICITY: '電費', GAS: '瓦斯', MANAGEMENT: '管理費', REPAIR: '修繕', INSURANCE: '保險', INTERNET: '網路', OTHER: '其他' };
const CAT_COLOR = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2'];
/** Flex 長條：標籤、比例條、數值 */
function bar(label, value, max, color, valueText) {
    const pct = max > 0 ? Math.max(2, Math.min(100, Math.round((value / max) * 100))) : 0;
    return {
        type: 'box', layout: 'horizontal', alignItems: 'center', margin: 'sm', spacing: 'sm',
        contents: [
            (0, lineFlex_1.txt)(label, { size: 'xs', color: '#6B7280', flex: 3 }),
            { type: 'box', layout: 'vertical', flex: 5, backgroundColor: '#F1F1EC', cornerRadius: '4px', height: '10px',
                contents: [{ type: 'box', layout: 'vertical', width: `${pct}%`, height: '10px', backgroundColor: color, cornerRadius: '4px', contents: [] }] },
            (0, lineFlex_1.txt)(valueText ?? NT(value), { size: 'xs', flex: 3, align: 'end', color: '#1F2937' }),
        ],
    };
}
// ── 月結報表 ─────────────────────────────────────────────────
async function monthlyReportFor(ownerId, now = new Date()) {
    const t = taipei(now);
    let y = Number(t.slice(0, 4));
    let m = Number(t.slice(5, 7)) - 1;
    if (m === 0) {
        m = 12;
        y--;
    }
    const start = new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00+08:00`);
    const end = new Date(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00+08:00`);
    const records = await app_1.prisma.rentRecord.findMany({
        where: { year: y, month: m, contract: { unit: { property: { userId: ownerId } } } },
        include: { contract: { include: { tenant: true, unit: { include: { property: true } } } } },
    });
    const due = records.reduce((s, r) => s + Number(r.amount), 0);
    const collected = records.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);
    const unpaid = records
        .filter((r) => r.status !== 'PAID')
        .map((r) => ({ name: r.contract.tenant.name, room: `${r.contract.unit.property.name} ${r.contract.unit.unitNumber}`, remaining: Number(r.amount) - Number(r.paidAmount ?? 0) }))
        .filter((x) => x.remaining > 0)
        .sort((a, b) => b.remaining - a.remaining);
    const expenses = await app_1.prisma.expense.findMany({
        where: { date: { gte: start, lt: end }, OR: [{ property: { userId: ownerId } }, { unit: { property: { userId: ownerId } } }] },
    });
    const byCat = new Map();
    for (const e of expenses)
        byCat.set(e.category, (byCat.get(e.category) ?? 0) + Number(e.amount));
    const expenseTotal = [...byCat.values()].reduce((a, b) => a + b, 0);
    const units = await app_1.prisma.unit.findMany({ where: { property: { userId: ownerId } }, select: { status: true } });
    const occupied = units.filter((u) => u.status === 'OCCUPIED').length;
    return { y, m, due, collected, unpaid, byCat, expenseTotal, net: collected - expenseTotal, rate: due > 0 ? collected / due : null, units: units.length, occupied, count: records.length };
}
function monthlyReportFlex(r) {
    const rateTxt = r.rate == null ? '—' : `${Math.round(r.rate * 100)}%`;
    const rateColor = r.rate == null ? '#6B7280' : r.rate >= 0.95 ? '#0aac23' : r.rate >= 0.8 ? '#f18a59' : '#dc3c3d';
    const max = Math.max(r.collected, r.expenseTotal, 1);
    const cats = [...r.byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const body = [
        { type: 'box', layout: 'horizontal', alignItems: 'flex-end', contents: [
                { type: 'box', layout: 'vertical', flex: 5, contents: [(0, lineFlex_1.txt)('收租率', { size: 'xs', color: '#6B7280' }), (0, lineFlex_1.txt)(rateTxt, { size: '3xl', weight: 'bold', color: rateColor })] },
                { type: 'box', layout: 'vertical', flex: 5, contents: [(0, lineFlex_1.txt)('出租率', { size: 'xs', color: '#6B7280', align: 'end' }), (0, lineFlex_1.txt)(r.units ? `${r.occupied}/${r.units} 間` : '—', { size: 'lg', weight: 'bold', align: 'end' })] },
            ] },
        { type: 'box', layout: 'vertical', margin: 'md', backgroundColor: '#F1F1EC', cornerRadius: '6px', height: '12px',
            contents: [{ type: 'box', layout: 'vertical', width: `${Math.max(2, Math.min(100, Math.round((r.rate ?? 0) * 100)))}%`, height: '12px', backgroundColor: rateColor, cornerRadius: '6px', contents: [] }] },
        (0, lineFlex_1.row)('應收租金', NT(r.due)),
        (0, lineFlex_1.row)('實收', NT(r.collected), { bold: true, color: '#15803D' }),
        (0, lineFlex_1.row)('未收', NT(Math.max(0, r.due - r.collected)), { color: r.due - r.collected > 0 ? '#B91C1C' : undefined }),
        (0, lineFlex_1.sep)(),
        (0, lineFlex_1.txt)('收支', { size: 'sm', weight: 'bold', margin: 'md' }),
        bar('收入', r.collected, max, '#0aac23'),
        bar('支出', r.expenseTotal, max, '#dc3c3d'),
        (0, lineFlex_1.row)('淨收入', NT(r.net), { bold: true, color: r.net >= 0 ? '#15803D' : '#B91C1C' }),
        ...(cats.length ? [(0, lineFlex_1.txt)('支出分類', { size: 'xs', color: '#6B7280', margin: 'md' }), ...cats.map(([k, v], i) => bar(CAT[k] ?? k, v, cats[0][1], CAT_COLOR[i % CAT_COLOR.length]))] : []),
        ...(r.unpaid.length ? [(0, lineFlex_1.sep)(), (0, lineFlex_1.txt)(`未繳名單（${r.unpaid.length}）`, { size: 'sm', weight: 'bold', margin: 'md', color: '#B91C1C' }),
            ...r.unpaid.slice(0, 6).map((u) => (0, lineFlex_1.row)(`${u.room} ${u.name}`.slice(0, 18), NT(u.remaining), { color: '#B91C1C' })),
            ...(r.unpaid.length > 6 ? [(0, lineFlex_1.txt)(`還有 ${r.unpaid.length - 6} 位`, { size: 'xs', color: '#9CA3AF' })] : [])] : []),
    ];
    const text = `📊 ${r.y}/${r.m} 月結報表\n\n收租率：${rateTxt}\n應收：${NT(r.due)}\n實收：${NT(r.collected)}\n支出：${NT(r.expenseTotal)}\n淨收入：${NT(r.net)}${r.unpaid.length ? `\n\n未繳：\n${r.unpaid.slice(0, 10).map((u) => `${u.room} ${u.name} ${NT(u.remaining)}`).join('\n')}` : ''}\n\n${APP()}/`;
    return { text, message: (0, lineFlex_1.flex)(`📊 ${r.y}/${r.m} 月結：收租率 ${rateTxt}，淨收入 ${NT(r.net)}`, (0, lineFlex_1.card)({
            title: `📊 ${r.y} 年 ${r.m} 月月結`,
            subtitle: `${r.count} 筆租金・${r.unpaid.length ? `${r.unpaid.length} 筆未繳` : '全部繳清'}`,
            tone: 'brand',
            body,
            buttons: [(0, lineFlex_1.uriButton)('看經營圖表', `${APP()}/`), ...(r.unpaid.length ? [(0, lineFlex_1.uriButton)('催繳工作台', `${APP()}/finance/workbench`, false)] : [])],
        })) };
}
// ── 每週行程 ─────────────────────────────────────────────────
async function weeklyAgendaFor(ownerId, now = new Date()) {
    const start = new Date(`${taipei(now)}T00:00:00+08:00`);
    const end = new Date(start.getTime() + 7 * 864e5);
    const [events, rents, ending, repairs, transfers, meters] = await Promise.all([
        app_1.prisma.calendarEvent.findMany({ where: { userId: ownerId, done: false, startAt: { gte: start, lt: end } }, orderBy: { startAt: 'asc' }, take: 12 }),
        app_1.prisma.rentRecord.findMany({ where: { status: { in: ['PENDING', 'PARTIAL'] }, dueDate: { gte: start, lt: end }, contract: { status: 'ACTIVE', unit: { property: { userId: ownerId } } } }, include: { contract: { include: { tenant: true, unit: true } } }, orderBy: { dueDate: 'asc' } }),
        app_1.prisma.contract.findMany({ where: { status: 'ACTIVE', renewal: null, endDate: { gte: start, lt: new Date(start.getTime() + 30 * 864e5) }, unit: { property: { userId: ownerId } } }, include: { tenant: true, unit: true }, orderBy: { endDate: 'asc' } }),
        app_1.prisma.maintenanceRequest.count({ where: { status: { in: ['PENDING', 'IN_PROGRESS'] }, unit: { property: { userId: ownerId } } } }),
        app_1.prisma.transferReport.count({ where: { userId: ownerId, status: 'PENDING' } }),
        app_1.prisma.meterReading.count({ where: { userId: ownerId, status: 'PENDING' } }),
    ]);
    const overdue = await app_1.prisma.rentRecord.count({ where: { status: 'OVERDUE', contract: { unit: { property: { userId: ownerId } } } } });
    return { start, events, rents, ending, repairs, transfers, meters, overdue };
}
function weeklyAgendaFlex(a) {
    const empty = !a.events.length && !a.rents.length && !a.ending.length && !a.repairs && !a.transfers && !a.meters && !a.overdue;
    if (empty)
        return null;
    const body = [];
    if (a.events.length) {
        body.push((0, lineFlex_1.txt)('📅 行程', { size: 'sm', weight: 'bold' }));
        for (const e of a.events)
            body.push((0, lineFlex_1.row)(`${md(e.startAt)} ${e.allDay ? '' : hm(e.startAt)}`.trim(), e.title.slice(0, 20)));
    }
    if (a.rents.length) {
        body.push((0, lineFlex_1.sep)(), (0, lineFlex_1.txt)(`💰 收租日（${a.rents.length}）`, { size: 'sm', weight: 'bold', margin: 'md' }));
        for (const r of a.rents.slice(0, 8))
            body.push((0, lineFlex_1.row)(`${md(r.dueDate)} ${r.contract.unit.unitNumber}`, `${r.contract.tenant.name} ${NT(Number(r.amount) - Number(r.paidAmount ?? 0))}`));
    }
    if (a.ending.length) {
        body.push((0, lineFlex_1.sep)(), (0, lineFlex_1.txt)(`📄 30 天內到期（${a.ending.length}）`, { size: 'sm', weight: 'bold', margin: 'md' }));
        for (const c of a.ending.slice(0, 5))
            body.push((0, lineFlex_1.row)(`${ymd(c.endDate)}`, `${c.unit.unitNumber} ${c.tenant.name}${c.renewalStatus === 'DECLINED' ? '（不續約）' : ''}`));
    }
    const todo = [['逾期未繳', a.overdue, '#B91C1C'], ['待確認轉帳', a.transfers, '#B45309'], ['處理中報修', a.repairs, '#1D4ED8'], ['待確認抄表', a.meters, '#1D4ED8']];
    const todos = todo.filter(([, n]) => n > 0);
    if (todos.length) {
        body.push((0, lineFlex_1.sep)(), (0, lineFlex_1.txt)('📌 待處理', { size: 'sm', weight: 'bold', margin: 'md' }));
        for (const [l, n, c] of todos)
            body.push((0, lineFlex_1.row)(l, `${n} 筆`, { bold: true, color: c }));
    }
    const text = `🗓️ 本週摘要（${md(a.start)} 起）\n\n行程 ${a.events.length} 個、收租 ${a.rents.length} 筆、30 天內到期 ${a.ending.length} 份\n逾期 ${a.overdue}・待確認轉帳 ${a.transfers}・報修 ${a.repairs}\n\n${APP()}/calendar`;
    return { text, message: (0, lineFlex_1.flex)(`🗓️ 本週：行程 ${a.events.length}、收租 ${a.rents.length}、待處理 ${todos.reduce((s, [, n]) => s + n, 0)}`, (0, lineFlex_1.card)({
            title: '🗓️ 本週摘要',
            subtitle: `${md(a.start)} 起 7 天`,
            tone: 'info',
            body,
            buttons: [(0, lineFlex_1.uriButton)('打開行事曆', `${APP()}/calendar`)],
        })) };
}
async function owners() {
    // 有綁 LINE 的管理員（員工共用管理員資料，不另外發）
    const bs = await app_1.prisma.lineBinding.findMany({ where: { NOT: { lineUserId: { startsWith: 'pending_' } }, user: { role: 'ADMIN', active: true } }, select: { userId: true } });
    return bs.map((b) => b.userId);
}
async function sendMonthlyReports(now = new Date()) {
    let sent = 0;
    for (const id of await owners()) {
        if (!(await (0, automation_1.isOn)(id, 'monthlyReport')))
            continue;
        const r = await monthlyReportFor(id, now);
        if (!r.count && !r.expenseTotal)
            continue;
        const f = monthlyReportFlex(r);
        if (await (0, lineService_1.sendLandlordMessages)(id, [f.message], f.text))
            sent++;
    }
    return { monthlyReports: sent };
}
async function sendWeeklyAgendas(now = new Date()) {
    let sent = 0;
    for (const id of await owners()) {
        if (!(await (0, automation_1.isOn)(id, 'weeklyAgenda')))
            continue;
        const f = weeklyAgendaFlex(await weeklyAgendaFor(id, now));
        if (f && (await (0, lineService_1.sendLandlordMessages)(id, [f.message], f.text)))
            sent++;
    }
    return { weeklyAgendas: sent };
}
// ── 未綁定 LINE 追蹤 ─────────────────────────────────────────
async function sendUnboundReminders(now = new Date()) {
    const tenants = await app_1.prisma.tenant.findMany({
        where: {
            lineUserId: null, lineInviteRemindedAt: null,
            contracts: { some: { status: 'ACTIVE', createdAt: { lte: new Date(now.getTime() - 3 * 864e5), gte: new Date(now.getTime() - 60 * 864e5) } } },
        },
        include: { contracts: { where: { status: 'ACTIVE' }, include: { unit: { include: { property: true } } }, take: 1 } },
    });
    let sent = 0;
    for (const t of tenants) {
        if (!(await (0, automation_1.isOn)(t.userId, 'unboundRemind')))
            continue;
        const bot = await (0, lineService_1.getBotInfo)(t.userId);
        if (!bot)
            continue;
        const code = t.lineBindingCode && t.lineBindingCodeExpiry && t.lineBindingCodeExpiry.getTime() > now.getTime() + 3 * 864e5
            ? t.lineBindingCode
            : crypto_1.default.randomBytes(4).toString('hex').toUpperCase();
        if (code !== t.lineBindingCode)
            await app_1.prisma.tenant.update({ where: { id: t.id }, data: { lineBindingCode: code, lineBindingCodeExpiry: new Date(now.getTime() + 14 * 864e5) } });
        const id = bot.basicId;
        const link = `https://line.me/R/oaMessage/${encodeURIComponent(id)}/?${encodeURIComponent(code)}`;
        const invite = `${t.name} 您好，請加入房東的 LINE 官方帳號「${bot.displayName}」（${id}），之後繳租提醒、帳單、報修都用 LINE 處理。\n\n👉 點這個連結會自動帶入邀請碼，按「傳送」就完成：\n${link}\n\n或加好友後傳送邀請碼：${code}`;
        const shortInvite = `${t.name} 您好，請點連結加入房東的 LINE 官方帳號並傳送邀請碼 ${code}：${link}`;
        const c = t.contracts[0];
        const room = c ? `${c.unit.property.name} ${c.unit.unitNumber}` : '';
        const ok = await (0, lineService_1.sendLandlordMessages)(t.userId, [(0, lineFlex_1.flex)(`🔗 ${t.name} 還沒綁定 LINE`, (0, lineFlex_1.card)({
                title: '🔗 租客還沒綁定 LINE',
                subtitle: `${room}・${t.name}`,
                tone: 'warning',
                body: [
                    (0, lineFlex_1.txt)('沒綁定就收不到帳單、繳租提醒與收據。把下面的邀請轉傳給租客，對方點一下就完成綁定。', { color: '#1F2937' }),
                    (0, lineFlex_1.row)('租客', t.name),
                    (0, lineFlex_1.row)('電話', t.phone),
                    (0, lineFlex_1.row)('邀請碼', code, { bold: true }),
                    (0, lineFlex_1.txt)('邀請碼 14 天內有效', { size: 'xs', color: '#9CA3AF', margin: 'md' }),
                ],
                buttons: [
                    (0, lineFlex_1.uriButton)('用 LINE 轉傳邀請', `https://line.me/R/share?text=${encodeURIComponent(shortInvite)}`.slice(0, 1000)),
                    { type: 'button', style: 'secondary', height: 'sm', action: { type: 'clipboard', label: '複製邀請訊息', clipboardText: invite.slice(0, 1000) } },
                ],
            }))], `🔗 ${t.name}（${room}）還沒綁定 LINE\n\n請把以下訊息傳給租客：\n\n${invite}`);
        if (ok) {
            await app_1.prisma.tenant.update({ where: { id: t.id }, data: { lineInviteRemindedAt: now } });
            sent++;
        }
    }
    return { unboundReminders: sent };
}
// ── 入住須知 ─────────────────────────────────────────────────
function guideCarousel(title, items, first) {
    const bubbles = items.slice(0, first ? 9 : 10).map((it) => (0, lineFlex_1.card)({ title: it.title, tone: 'brand', body: [(0, lineFlex_1.txt)(it.body, { color: '#1F2937' })] }));
    return { type: 'flex', altText: title, contents: { type: 'carousel', contents: [...(first ? [first] : []), ...bubbles] } };
}
/** 租客綁定時要一起回覆的入住須知（沒開或沒內容 → 空陣列） */
async function moveInGuideMessages(ownerId) {
    const cfg = await (0, automation_1.getAutomation)(ownerId);
    if (!cfg.flags.moveInGuide || !cfg.moveInGuide.length)
        return [];
    return [guideCarousel('🏠 入住須知（左右滑動查看）', cfg.moveInGuide)];
}
/** 租客傳「入住須知」 */
async function replyMoveInGuide(ch, token, ownerId) {
    const cfg = await (0, automation_1.getAutomation)(ownerId);
    if (!cfg.moveInGuide.length)
        return (0, lineService_1.replyText)(ch, token, '房東還沒有設定入住須知\n\n有問題可以直接在這裡留言給房東。');
    return (0, lineService_1.reply)(ch, token, [guideCarousel('🏠 入住須知（左右滑動查看）', cfg.moveInGuide)]);
}
// ── 退租須知＋預約點交 ─────────────────────────────────────────
async function moveEvent(ownerId, unitId, tenantId) {
    return app_1.prisma.calendarEvent.findFirst({ where: { userId: ownerId, unitId, tenantId, type: 'MOVE', done: false }, orderBy: { startAt: 'desc' } });
}
async function sendMoveOutNotices(now = new Date()) {
    const list = await app_1.prisma.contract.findMany({
        where: { renewalStatus: 'DECLINED', moveOutNoticeAt: null, status: { in: ['ACTIVE', 'EXPIRED'] }, endDate: { gte: new Date(now.getTime() - 864e5), lte: new Date(now.getTime() + 7 * 864e5) } },
        include: { tenant: true, unit: { include: { property: true } } },
    });
    let sent = 0;
    for (const c of list) {
        const ownerId = c.unit.property.userId;
        const cfg = await (0, automation_1.getAutomation)(ownerId);
        if (!cfg.flags.moveOut || !c.tenant.lineUserId)
            continue;
        const ev = await moveEvent(ownerId, c.unitId, c.tenantId);
        const at = ev?.startAt ?? new Date(`${taipei(c.endDate)}T10:00:00+08:00`);
        const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
        const first = (0, lineFlex_1.card)({
            title: '🚪 退租須知',
            subtitle: room,
            tone: 'info',
            body: [
                (0, lineFlex_1.txt)(`${c.tenant.name} 您好，您的租約將於 ${ymd(c.endDate)} 到期，以下是退租點交的安排。`, { color: '#1F2937' }),
                (0, lineFlex_1.row)('到期日', ymd(c.endDate), { bold: true }),
                (0, lineFlex_1.row)('預定點交', `${md(at)} ${hm(at)}`),
                (0, lineFlex_1.txt)(cfg.moveOutGuide.length ? '左右滑動查看退租須知。時間不方便請按下方按鈕改約。' : '時間不方便請按下方按鈕改約。', { size: 'xs', color: '#6B7280', margin: 'md' }),
            ],
            buttons: [(0, lineFlex_1.dateTimeButton)('預約／改點交時間', `act=mo_book&id=${c.id}`, pickerTime(at), pickerTime(now))],
        });
        const text = `🚪 退租須知\n\n${room}\n到期日：${ymd(c.endDate)}\n預定點交：${md(at)} ${hm(at)}\n\n${cfg.moveOutGuide.map((g) => `${g.title}\n${g.body}`).join('\n\n')}`;
        if (await (0, lineService_1.sendTenantMessages)(c.tenantId, [guideCarousel('🚪 退租須知與點交時間', cfg.moveOutGuide, first)], text)) {
            await app_1.prisma.contract.update({ where: { id: c.id }, data: { moveOutNoticeAt: now } });
            sent++;
        }
    }
    return { moveOutNotices: sent };
}
/** 租客選點交時間 */
async function bookMoveOut(ch, uid, contractId, datetime, token) {
    const c = await app_1.prisma.contract.findFirst({ where: { id: contractId, tenant: { lineUserId: uid } }, include: { tenant: true, unit: { include: { property: true } } } });
    if (!c)
        return;
    const at = datetime && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(datetime) ? new Date(`${datetime}:00+08:00`) : null;
    if (!at || isNaN(at.getTime()) || at.getTime() < Date.now() - 3600000)
        return (0, lineService_1.replyText)(ch, token, '請選擇之後的時間');
    if (at.getTime() > c.endDate.getTime() + 14 * 864e5)
        return (0, lineService_1.replyText)(ch, token, '點交時間請選在租約到期後兩週內');
    const ownerId = c.unit.property.userId;
    const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
    const ev = await moveEvent(ownerId, c.unitId, c.tenantId);
    const data = { startAt: at, remindedAt: null, title: `退租點交：${room} ${c.tenant.name}` };
    if (ev)
        await app_1.prisma.calendarEvent.update({ where: { id: ev.id }, data });
    else
        await app_1.prisma.calendarEvent.create({ data: { ...data, userId: ownerId, createdBy: ownerId, type: 'MOVE', propertyId: c.unit.propertyId, unitId: c.unitId, tenantId: c.tenantId, remindMinutes: 1440, notifyTenant: true, notes: '租客在 LINE 預約的點交時間' } });
    await (0, lineService_1.replyText)(ch, token, `✅ 已預約點交\n\n時間：${md(at)} ${hm(at)}\n物件：${room}\n\n已通知房東，前一天會再提醒您。`);
    await (0, lineService_1.sendLandlordMessages)(ownerId, [(0, lineFlex_1.flex)(`🚪 ${c.tenant.name} 預約點交 ${md(at)} ${hm(at)}`, (0, lineFlex_1.card)({
            title: '🚪 租客預約點交',
            subtitle: `${room}・${c.tenant.name}`,
            tone: 'info',
            body: [(0, lineFlex_1.row)('點交時間', `${md(at)} ${hm(at)}`, { bold: true }), (0, lineFlex_1.row)('租約到期', ymd(c.endDate)), (0, lineFlex_1.txt)('已更新到行事曆，前一天會提醒您。', { size: 'xs', color: '#6B7280', margin: 'md' })],
            buttons: [(0, lineFlex_1.uriButton)('看行事曆', `${APP()}/calendar`)],
        }))], `🚪 ${c.tenant.name}（${room}）預約點交：${md(at)} ${hm(at)}`);
}
