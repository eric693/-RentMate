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
exports.isSummer = exports.periodOf = void 0;
exports.priceFor = priceFor;
exports.parseReading = parseReading;
exports.startMeterSession = startMeterSession;
exports.meterImage = meterImage;
exports.meterText = meterText;
exports.submitReading = submitReading;
exports.notifyLandlordMeter = notifyLandlordMeter;
exports.confirmReading = confirmReading;
exports.rejectReading = rejectReading;
exports.fixReading = fixReading;
exports.meterPostback = meterPostback;
exports.landlordMeterText = landlordMeterText;
exports.sendMeterRequests = sendMeterRequests;
const app_1 = require("../app");
const lineService_1 = require("./lineService");
const lineFlex_1 = require("./lineFlex");
const lineAutomation_1 = require("./lineAutomation");
const automation_1 = require("./automation");
const dates_1 = require("../utils/dates");
const rentService_1 = require("./rentService");
const APP = () => process.env.APP_URL ?? '';
const NT = (n) => `NT$${Math.round(n).toLocaleString()}`;
const TZ = 'Asia/Taipei';
const taipei = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); // YYYY-MM-DD
const periodOf = (d = new Date()) => taipei(d).slice(0, 7);
exports.periodOf = periodOf;
const num = (v) => (v == null ? null : Number(v));
/** 夏月：6～9 月（台電夏月電價期間） */
const isSummer = (period) => { const m = Number(period.slice(5, 7)); return m >= 6 && m <= 9; };
exports.isSummer = isSummer;
/** 這間房這一期的每度電價：物業有設就用物業的（夏月／非夏月），否則用系統抄表電價 */
async function priceFor(unitId, period, fallback) {
    const u = await app_1.prisma.unit.findUnique({ where: { id: unitId }, select: { property: { select: { elecRate: true, elecSummerRate: true } } } });
    const base = num(u?.property.elecRate);
    const summer = num(u?.property.elecSummerRate);
    if ((0, exports.isSummer)(period) && summer != null)
        return summer;
    if (base != null)
        return base;
    return fallback;
}
const kwhStr = (n) => `${Math.round(n * 10) / 10} 度`;
/** 解析租客輸入的度數：「12345」「12,345.6 度」 */
function parseReading(text) {
    const m = /^\s*([\d,]+(?:\.\d)?)\s*(度|kwh)?\s*$/i.exec(text);
    if (!m)
        return null;
    const v = Number(m[1].replace(/,/g, ''));
    return Number.isFinite(v) && v >= 0 && v < 10000000 ? v : null;
}
// ── 租客端 ───────────────────────────────────────────────────
function askCard(room, last) {
    return {
        ...(0, lineFlex_1.flex)('⚡ 請回報電表度數', (0, lineFlex_1.card)({
            title: '⚡ 本月抄表',
            subtitle: room,
            tone: 'info',
            body: [
                (0, lineFlex_1.txt)('請拍一張電表照片，再輸入電表上的度數（只要數字）。房東確認後會把電費併入下期帳單。', { color: '#1F2937' }),
                ...(last != null ? [(0, lineFlex_1.row)('上次度數', kwhStr(last))] : []),
                (0, lineFlex_1.txt)('例：12345', { size: 'xs', color: '#9CA3AF', margin: 'md' }),
            ],
        })),
        quickReply: { items: [
                { type: 'action', action: { type: 'camera', label: '拍電表' } },
                { type: 'action', action: { type: 'cameraRoll', label: '選照片' } },
            ] },
    };
}
/** 開始抄表對話（排程或租客傳「抄表」） */
async function startMeterSession(ch, lineUserId, contractId) {
    const c = await app_1.prisma.contract.findUnique({ where: { id: contractId }, include: { unit: { include: { property: true } } } });
    if (!c || c.unit.prepaidEnabled)
        return null;
    await (0, lineAutomation_1.setSession)(ch, lineUserId, 'METER', { contractId, unitId: c.unitId, period: (0, exports.periodOf)(), photo: null }, 5 * 24 * 60);
    return askCard(`${c.unit.property.name} ${c.unit.unitNumber}`, num(c.unit.meterLastReading));
}
/** 租客在抄表對話中傳照片 */
async function meterImage(ch, uid, dataUrl, token) {
    const s = await (0, lineAutomation_1.getSession)(ch, uid);
    if (s?.state !== 'METER')
        return false;
    const { saveBase64Image } = await Promise.resolve().then(() => __importStar(require('./uploadService')));
    const saved = saveBase64Image(dataUrl, 'meters');
    await (0, lineAutomation_1.setSession)(ch, uid, 'METER', { ...s.data, photo: saved ?? s.data.photo }, 5 * 24 * 60);
    await (0, lineService_1.replyText)(ch, token, '📷 已收到電表照片\n\n請輸入電表上的度數（只要數字，例：12345）。');
    return true;
}
/** 租客在抄表對話中輸入度數 */
async function meterText(ch, uid, text, token) {
    const s = await (0, lineAutomation_1.getSession)(ch, uid);
    if (s?.state !== 'METER')
        return false;
    if (/^(取消|算了)$/.test(text)) {
        await (0, lineAutomation_1.clearSession)(ch, uid);
        await (0, lineService_1.replyText)(ch, token, '已取消抄表，之後可以傳「抄表」重新回報。');
        return true;
    }
    const v = parseReading(text);
    if (v == null) {
        // 不是數字：可能是在問別的事 → 不攔截，但提醒一次
        if (/^\d/.test(text)) {
            await (0, lineService_1.replyText)(ch, token, '請只輸入電表上的數字，例：12345');
            return true;
        }
        return false;
    }
    const c = await app_1.prisma.contract.findUnique({ where: { id: s.data.contractId }, include: { tenant: true, unit: { include: { property: true } } } });
    if (!c || c.tenant.lineUserId !== uid) {
        await (0, lineAutomation_1.clearSession)(ch, uid);
        return false;
    }
    const prev = num(c.unit.meterLastReading);
    if (prev != null && v < prev) {
        await (0, lineService_1.replyText)(ch, token, `⚠️ 這個度數比上次（${kwhStr(prev)}）還小\n\n請再確認一次電表上的數字。`);
        return true;
    }
    const r = await submitReading({ ownerId: c.unit.property.userId, contractId: c.id, reading: v, photo: s.data.photo ?? null, period: s.data.period ?? (0, exports.periodOf)() });
    await (0, lineAutomation_1.clearSession)(ch, uid);
    await (0, lineService_1.reply)(ch, token, [(0, lineFlex_1.flex)('✅ 已送出抄表', (0, lineFlex_1.card)({
            title: '✅ 已送出抄表',
            subtitle: `${c.unit.property.name} ${c.unit.unitNumber}`,
            tone: 'success',
            body: [
                (0, lineFlex_1.row)('本次度數', kwhStr(v), { bold: true }),
                ...(r.kwh != null ? [(0, lineFlex_1.row)('本期用電', kwhStr(r.kwh)), (0, lineFlex_1.row)('預估電費', NT(r.amount ?? 0))] : [(0, lineFlex_1.txt)('第一次回報，作為起始度數，本期不計費。', { size: 'xs', color: '#6B7280', margin: 'md' })]),
                (0, lineFlex_1.txt)('房東確認後會通知您，電費併入下期帳單。', { size: 'xs', color: '#6B7280', margin: 'md' }),
            ],
        }))], `✅ 已送出抄表：${v} 度`);
    return true;
}
/** 建立（或更新同期待確認的）抄表紀錄，並通知房東 */
async function submitReading(o) {
    const c = await app_1.prisma.contract.findUniqueOrThrow({ where: { id: o.contractId }, include: { unit: true } });
    const cfg = await (0, automation_1.getAutomation)(o.ownerId);
    const prev = num(c.unit.meterLastReading);
    const kwh = prev != null ? Math.round((o.reading - prev) * 10) / 10 : null;
    const price = await priceFor(c.unitId, o.period, cfg.meterPrice);
    const amount = kwh != null && price != null ? Math.round(kwh * price) : null;
    const pending = await app_1.prisma.meterReading.findFirst({ where: { unitId: c.unitId, period: o.period, status: 'PENDING' } });
    const data = { reading: o.reading, prevReading: prev, kwh, unitPrice: price, amount, photo: o.photo ?? pending?.photo ?? null };
    const r = pending
        ? await app_1.prisma.meterReading.update({ where: { id: pending.id }, data })
        : await app_1.prisma.meterReading.create({ data: { ...data, userId: o.ownerId, unitId: c.unitId, contractId: c.id, tenantId: c.tenantId, period: o.period } });
    if (o.notify !== false)
        await notifyLandlordMeter(r.id);
    return { id: r.id, kwh, amount };
}
// ── 房東端 ───────────────────────────────────────────────────
function meterCard(r) {
    const room = `${r.unit.property.name} ${r.unit.unitNumber}`;
    const kwh = num(r.kwh);
    return (0, lineFlex_1.flex)(`⚡ 抄表待確認：${room} ${num(r.reading)} 度`, (0, lineFlex_1.card)({
        title: '⚡ 抄表待確認',
        subtitle: `${room}・${r.tenantName}`,
        tone: 'warning',
        body: [
            (0, lineFlex_1.row)('期別', r.period),
            (0, lineFlex_1.row)('本次度數', kwhStr(num(r.reading)), { bold: true }),
            ...(r.prevReading != null ? [(0, lineFlex_1.row)('上次度數', kwhStr(num(r.prevReading)))] : []),
            ...(kwh != null
                ? [(0, lineFlex_1.row)('用電', kwhStr(kwh)), (0, lineFlex_1.row)('電價', r.unitPrice != null ? `${NT(num(r.unitPrice))}／度` : '未設定'), (0, lineFlex_1.row)('電費', NT(num(r.amount) ?? 0), { bold: true, big: true })]
                : [(0, lineFlex_1.txt)('第一次回報，確認後作為起始度數，不計費。', { size: 'xs', color: '#6B7280', margin: 'md' })]),
            ...(kwh != null ? [(0, lineFlex_1.txt)('確認後併入下個月租金單並通知租客。', { size: 'xs', color: '#6B7280', margin: 'md' })] : []),
        ],
        buttons: [
            (0, lineFlex_1.pbButton)('確認', `act=mtr_ok&id=${r.id}`, true, '確認抄表'),
            (0, lineFlex_1.pbButton)('度數不對，我來改', `act=mtr_fix&id=${r.id}`, false, '度數不對'),
            ...(r.photo ? [(0, lineFlex_1.uriButton)('看電表照片', `${APP()}/api${r.photo}`, false)] : []),
        ],
    }));
}
async function loadReading(id, ownerId) {
    const r = await app_1.prisma.meterReading.findFirst({ where: { id, ...(ownerId ? { userId: ownerId } : {}) }, include: { unit: { include: { property: true } } } });
    if (!r)
        return null;
    const t = await app_1.prisma.tenant.findUnique({ where: { id: r.tenantId }, select: { name: true } });
    return { ...r, tenantName: t?.name ?? '' };
}
async function notifyLandlordMeter(id) {
    const r = await loadReading(id);
    if (!r)
        return false;
    const text = `⚡ 抄表待確認\n\n${r.unit.property.name} ${r.unit.unitNumber} ${r.tenantName}\n本次度數：${num(r.reading)}\n用電：${r.kwh != null ? kwhStr(num(r.kwh)) : '（起始度數）'}\n電費：${r.amount != null ? NT(num(r.amount)) : '—'}\n\n${APP()}/finance/meters`;
    return (0, lineService_1.sendLandlordMessages)(r.userId, [meterCard(r)], text);
}
/** 確認抄表：更新起始度數；有用量時把電費併入下個月租金單 */
async function confirmReading(ownerId, id) {
    const r = await app_1.prisma.meterReading.findFirst({ where: { id, userId: ownerId }, include: { unit: true } });
    if (!r)
        return { ok: false, error: '找不到這筆抄表' };
    if (r.status !== 'PENDING')
        return { ok: false, error: '這筆抄表已經處理過了' };
    const c = await app_1.prisma.contract.findUnique({ where: { id: r.contractId }, include: { tenant: true, unit: { include: { property: true } } } });
    if (!c)
        return { ok: false, error: '找不到合約' };
    const amount = num(r.amount) ?? 0;
    let recordId = null;
    let month = null;
    if (r.kwh != null && amount > 0) {
        // 併入下個月的租金單
        const [y0, m0] = r.period.split('-').map(Number);
        const y = m0 === 12 ? y0 + 1 : y0;
        const m = m0 === 12 ? 1 : m0 + 1;
        month = `${y}/${String(m).padStart(2, '0')}`;
        const note = `電費 ${r.period}：${kwhStr(num(r.kwh))} × ${NT(num(r.unitPrice) ?? 0)} = ${NT(amount)}`;
        // 已續約 → 下個月的帳單在新約上；合約在那個月已經結束 → 只開電費，不多收一個月租金
        const renewal = await app_1.prisma.contract.findUnique({ where: { renewedFromId: c.id } });
        const covers = (k) => {
            const first = new Date(y, m - 1, 1);
            return first >= new Date(k.startDate.getFullYear(), k.startDate.getMonth(), 1) && first <= k.endDate;
        };
        const target = renewal && covers(renewal) ? renewal : c;
        const existing = await app_1.prisma.rentRecord.findUnique({ where: { contractId_year_month: { contractId: target.id, year: y, month: m } } });
        const per = (0, rentService_1.periodContaining)(target, y, m);
        const rentHere = covers(target) && (!per || (per.year === y && per.month === m));
        if (existing) {
            const newAmount = Number(existing.amount) + amount;
            const paid = Number(existing.paidAmount ?? 0);
            const rec = await app_1.prisma.rentRecord.update({
                where: { id: existing.id },
                data: {
                    amount: newAmount,
                    notes: [existing.notes, note].filter(Boolean).join('\n'),
                    ...(existing.status === 'PAID' && paid < newAmount ? { status: 'PARTIAL' } : {}),
                },
            });
            recordId = rec.id;
        }
        else {
            const rec = await app_1.prisma.rentRecord.create({
                data: {
                    contractId: target.id, year: y, month: m, dueDate: (0, dates_1.rentDueDate)(y, m, target.rentDueDay),
                    ...(rentHere && per
                        ? { amount: (0, rentService_1.billFor)(target, per.months, per).amount + amount, items: (0, rentService_1.billFor)(target, per.months, per).items, months: per.months }
                        : { amount, items: [] }),
                    status: 'PENDING', notes: rentHere ? note : `${note}（只收電費）`,
                },
            });
            recordId = rec.id;
        }
    }
    await app_1.prisma.$transaction([
        app_1.prisma.meterReading.update({ where: { id: r.id }, data: { status: 'CONFIRMED', confirmedAt: new Date(), rentRecordId: recordId } }),
        app_1.prisma.unit.update({ where: { id: r.unitId }, data: { meterLastReading: r.reading } }),
    ]);
    let tenantNotified = false;
    if (await (0, automation_1.isOn)(ownerId, 'meter')) {
        const room = `${c.unit.property.name} ${c.unit.unitNumber}`;
        const text = amount > 0
            ? `⚡ 本期電費\n\n${room}\n用電：${kwhStr(num(r.kwh))}\n電價：${NT(num(r.unitPrice) ?? 0)}／度\n電費：${NT(amount)}\n\n已併入 ${month} 帳單。`
            : `⚡ 抄表完成\n\n${room}\n度數：${kwhStr(num(r.reading))}（起始度數）\n\n下個月起依用量計算電費。`;
        tenantNotified = await (0, lineService_1.sendTenantMessages)(c.tenantId, [(0, lineFlex_1.flex)(amount > 0 ? `⚡ 本期電費 ${NT(amount)}` : '⚡ 抄表完成', (0, lineFlex_1.card)({
                title: amount > 0 ? '⚡ 本期電費' : '⚡ 抄表完成',
                subtitle: room,
                tone: 'info',
                body: amount > 0
                    ? [(0, lineFlex_1.row)('用電', `${kwhStr(num(r.prevReading))} → ${kwhStr(num(r.reading))}`), (0, lineFlex_1.row)('用量', kwhStr(num(r.kwh))), (0, lineFlex_1.row)('電價', `${NT(num(r.unitPrice) ?? 0)}／度`), (0, lineFlex_1.row)('電費', NT(amount), { bold: true, big: true }), (0, lineFlex_1.txt)(`已併入 ${month} 帳單，繳租時一起繳即可。`, { size: 'xs', color: '#6B7280', margin: 'md' })]
                    : [(0, lineFlex_1.row)('度數', kwhStr(num(r.reading))), (0, lineFlex_1.txt)('這次作為起始度數，下個月起依用量計算電費。', { size: 'xs', color: '#6B7280', margin: 'md' })],
                buttons: amount > 0 ? [(0, lineFlex_1.pbButton)('查詢帳單', 'act=menu&k=bill', false, '查帳單')] : [],
            }))], text);
    }
    return { ok: true, amount, month, tenantNotified };
}
async function rejectReading(ownerId, id) {
    const r = await app_1.prisma.meterReading.updateMany({ where: { id, userId: ownerId, status: 'PENDING' }, data: { status: 'REJECTED' } });
    return r.count > 0;
}
/** 修改待確認的度數（房東） */
async function fixReading(ownerId, id, reading) {
    const r = await app_1.prisma.meterReading.findFirst({ where: { id, userId: ownerId, status: 'PENDING' } });
    if (!r)
        return { ok: false, error: '找不到待確認的抄表' };
    const prev = num(r.prevReading);
    if (prev != null && reading < prev)
        return { ok: false, error: `度數不能小於上次（${prev}）` };
    const cfg = await (0, automation_1.getAutomation)(ownerId);
    const kwh = prev != null ? Math.round((reading - prev) * 10) / 10 : null;
    const price = (await priceFor(r.unitId, r.period, cfg.meterPrice)) ?? num(r.unitPrice);
    await app_1.prisma.meterReading.update({ where: { id }, data: { reading, kwh, unitPrice: price, amount: kwh != null && price != null ? Math.round(kwh * price) : null } });
    return { ok: true };
}
/** LINE：房東按「確認」「度數不對」，或改度數時輸入數字 */
async function meterPostback(ch, uid, act, id, token) {
    const ll = await (0, lineAutomation_1.landlordOf)(ch, uid, 'finance');
    if (!ll)
        return;
    if (ll.denied)
        return (0, lineService_1.replyText)(ch, token, '⚠️ 您沒有帳務權限');
    if (act === 'mtr_fix') {
        const r = await loadReading(id, ll.ownerId);
        if (!r || r.status !== 'PENDING')
            return (0, lineService_1.replyText)(ch, token, '這筆抄表已經處理過了');
        await (0, lineAutomation_1.setSession)(ch, uid, 'METER_FIX', { id }, 30);
        return (0, lineService_1.replyText)(ch, token, `請輸入 ${r.unit.property.name} ${r.unit.unitNumber} 正確的電表度數（只要數字）`);
    }
    const res = await confirmReading(ll.ownerId, id);
    if (!res.ok)
        return (0, lineService_1.replyText)(ch, token, res.error);
    await (0, lineService_1.replyText)(ch, token, res.amount > 0
        ? `✅ 已確認抄表\n\n電費 ${NT(res.amount)} 已併入 ${res.month} 租金單${res.tenantNotified ? '，並通知租客' : ''}。`
        : '✅ 已確認起始度數\n\n下個月起依用量計算電費。');
}
async function landlordMeterText(ch, uid, text, token) {
    const s = await (0, lineAutomation_1.getSession)(ch, uid);
    if (s?.state !== 'METER_FIX')
        return false;
    if (/^(取消|算了)$/.test(text)) {
        await (0, lineAutomation_1.clearSession)(ch, uid);
        await (0, lineService_1.replyText)(ch, token, '已取消修改');
        return true;
    }
    const v = parseReading(text);
    if (v == null) {
        await (0, lineService_1.replyText)(ch, token, '請只輸入數字，例：12345（傳「取消」放棄修改）');
        return true;
    }
    const ll = await (0, lineAutomation_1.landlordOf)(ch, uid, 'finance');
    if (!ll || ll.denied)
        return false;
    const res = await fixReading(ll.ownerId, s.data.id, v);
    if (!res.ok) {
        await (0, lineService_1.replyText)(ch, token, `⚠️ ${res.error}`);
        return true;
    }
    await (0, lineAutomation_1.clearSession)(ch, uid);
    const r = await loadReading(s.data.id, ll.ownerId);
    await (0, lineService_1.reply)(ch, token, [meterCard(r)], `已改為 ${v} 度，請按確認`);
    return true;
}
// ── 排程：每天檢查哪些房東今天要抄表 ─────────────────────────────
async function sendMeterRequests(now = new Date()) {
    const today = taipei(now);
    const day = Number(today.slice(8, 10));
    const lastDay = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
    const settings = await app_1.prisma.automationSetting.findMany({ select: { userId: true, meterPrice: true } });
    let sent = 0;
    for (const s of settings) {
        const cfg = await (0, automation_1.getAutomation)(s.userId);
        if (!cfg.flags.meter)
            continue;
        // 沒設系統電價、也沒有任何物業自己設電價 → 不抄
        if (cfg.meterPrice == null && !(await app_1.prisma.property.count({ where: { userId: s.userId, elecRate: { not: null } } })))
            continue;
        if (Math.min(cfg.meterDay, lastDay) !== day)
            continue;
        const ch = await (0, lineService_1.channelFor)(s.userId);
        if (!ch)
            continue;
        const contracts = await app_1.prisma.contract.findMany({
            where: { status: 'ACTIVE', unit: { property: { userId: s.userId }, prepaidEnabled: false }, tenant: { lineUserId: { not: null } } },
            include: { tenant: true },
        });
        const period = (0, exports.periodOf)(now);
        for (const c of contracts) {
            if (await app_1.prisma.meterReading.findFirst({ where: { unitId: c.unitId, period, status: { not: 'REJECTED' } } }))
                continue;
            const msg = await startMeterSession(ch, c.tenant.lineUserId, c.id);
            if (msg && (await (0, lineService_1.sendTenantMessages)(c.tenantId, [msg], '⚡ 本月抄表：請拍電表照片並輸入度數')))
                sent++;
        }
    }
    return { meterRequests: sent };
}
