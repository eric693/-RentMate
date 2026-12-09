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
exports.raised = void 0;
exports.renewalPeriod = renewalPeriod;
exports.renewalAskFlex = renewalAskFlex;
exports.renewalConfirmFlex = renewalConfirmFlex;
exports.declineConfirmFlex = declineConfirmFlex;
exports.renewContract = renewContract;
exports.declineRenewal = declineRenewal;
exports.askRenewals = askRenewals;
exports.activateRenewals = activateRenewals;
exports.remindRenewalSign = remindRenewalSign;
exports.loadRenewalContract = loadContract;
exports.expireEndedContracts = expireEndedContracts;
exports.syncUnitStatus = syncUnitStatus;
const app_1 = require("../app");
const lineService_1 = require("./lineService");
const lineFlex_1 = require("./lineFlex");
const contractController_1 = require("../controllers/contractController");
const rentService_1 = require("./rentService");
const automation_1 = require("./automation");
// 續約自動化
// 1. 到期前 60 天：LINE 問房東要不要續約（原租金／調漲 3%／5%／自訂／不續約）
// 2. 續約：產生「待生效」新合約，傳簽署連結給租客；起租日當天自動生效、舊約到期、虛擬帳號移到新約
// 3. 不續約：排「退租點交」「刊登空房」行程，可同時通知租客
// 4. 新約起租前 14、3 天租客還沒簽：自動再提醒
const DAY = 864e5;
const APP = () => process.env.APP_URL ?? '';
const NT = (n) => `NT$${Math.round(n).toLocaleString()}`;
const ymd = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
const isoDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
/** 調漲後四捨五入到百元 */
const raised = (rent, pct) => Math.round((rent * (1 + pct / 100)) / 100) * 100;
exports.raised = raised;
function loadContract(id, ownerId) {
    return app_1.prisma.contract.findFirst({
        where: { id, unit: { property: { userId: ownerId } } },
        include: { tenant: true, unit: { include: { property: true } }, renewal: true },
    });
}
const roomOf = (c) => `${c.unit.property.name} ${c.unit.unitNumber}`;
/** 原合約幾個月（續約沿用） */
function monthsOf(start, end) {
    const m = Math.round((end.getTime() - start.getTime() + DAY) / (30.44 * DAY));
    return m >= 1 && m <= 60 ? m : 12;
}
/** 新租期：舊約到期隔天起算 */
function renewalPeriod(old, months) {
    const start = new Date(old.endDate.getTime() + DAY);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + (months ?? monthsOf(old.startDate, old.endDate)));
    end.setTime(end.getTime() - DAY);
    return { start, end };
}
// ── LINE 卡片 ────────────────────────────────────────────────
function renewalAskFlex(c) {
    const rent = Number(c.monthlyRent);
    const daysLeft = Math.ceil((c.endDate.getTime() - Date.now()) / DAY);
    const { start, end } = renewalPeriod(c);
    const text = `📄 租約即將到期，要續約嗎？\n\n租客：${c.tenant.name}\n物件：${roomOf(c)}\n到期日：${ymd(c.endDate)}（剩 ${daysLeft} 天）\n目前租金：${NT(rent)}\n\n到後台決定：\n${APP()}/contracts?renew=${c.id}`;
    return {
        text,
        message: (0, lineFlex_1.flex)(`📄 ${c.tenant.name} 的租約 ${daysLeft} 天後到期，要續約嗎？`, (0, lineFlex_1.card)({
            title: '📄 租約即將到期',
            subtitle: `要跟 ${c.tenant.name} 續約嗎？`,
            tone: 'warning',
            body: [
                (0, lineFlex_1.row)('租客', c.tenant.name),
                (0, lineFlex_1.row)('物件', roomOf(c)),
                (0, lineFlex_1.row)('到期日', `${ymd(c.endDate)}（剩 ${daysLeft} 天）`, { bold: true }),
                (0, lineFlex_1.row)('目前租金', NT(rent)),
                (0, lineFlex_1.row)('續約租期', `${ymd(start)}～${ymd(end)}`),
                (0, lineFlex_1.txt)('選擇後會再確認一次，確定才會傳簽署連結給租客。', { size: 'xs', color: '#6B7280', margin: 'md' }),
            ],
            buttons: [
                (0, lineFlex_1.pbButton)(`原租金續約 ${NT(rent)}`, `act=rn_pick&id=${c.id}&rent=${rent}`, true, '原租金續約'),
                (0, lineFlex_1.pbButton)(`調漲 3%（${NT((0, exports.raised)(rent, 3))}）`, `act=rn_pick&id=${c.id}&rent=${(0, exports.raised)(rent, 3)}`, false, '調漲 3% 續約'),
                (0, lineFlex_1.pbButton)(`調漲 5%（${NT((0, exports.raised)(rent, 5))}）`, `act=rn_pick&id=${c.id}&rent=${(0, exports.raised)(rent, 5)}`, false, '調漲 5% 續約'),
                (0, lineFlex_1.uriButton)('自訂條件續約', `${APP()}/contracts?renew=${c.id}`, false),
                (0, lineFlex_1.pbButton)('不續約', `act=rn_no&id=${c.id}`, false, '不續約'),
            ],
        })),
    };
}
function renewalConfirmFlex(c, rent) {
    const { start, end } = renewalPeriod(c);
    return (0, lineFlex_1.flex)('確認續約條件', (0, lineFlex_1.card)({
        title: '✍️ 確認續約',
        subtitle: `${c.tenant.name}・${roomOf(c)}`,
        tone: 'brand',
        body: [
            (0, lineFlex_1.row)('新租期', `${ymd(start)}～${ymd(end)}`),
            (0, lineFlex_1.row)('月租金', NT(rent), { bold: true, big: true }),
            ...(rent !== Number(c.monthlyRent) ? [(0, lineFlex_1.row)('原租金', NT(Number(c.monthlyRent)))] : []),
            (0, lineFlex_1.row)('押金', `${NT(Number(c.depositAmount))}（沿用）`),
            (0, lineFlex_1.row)('繳租日', `每月 ${c.rentDueDay} 日`),
            (0, lineFlex_1.txt)('按「確定續約」後，系統會建立新合約並用 LINE 傳簽署連結給租客；起租日當天自動生效。', { size: 'xs', color: '#6B7280', margin: 'md' }),
        ],
        buttons: [
            (0, lineFlex_1.pbButton)('確定續約', `act=rn_ok&id=${c.id}&rent=${rent}`, true, '確定續約'),
            (0, lineFlex_1.pbButton)('取消', 'act=rn_cancel', false, '取消'),
        ],
    }));
}
function declineConfirmFlex(c) {
    return (0, lineFlex_1.flex)('確認不續約', (0, lineFlex_1.card)({
        title: '🚪 確認不續約',
        subtitle: `${c.tenant.name}・${roomOf(c)}`,
        tone: 'danger',
        body: [
            (0, lineFlex_1.row)('租約到期日', ymd(c.endDate), { bold: true }),
            (0, lineFlex_1.txt)('系統會在行事曆排好「退租點交」（到期日 10:00）和「刊登空房」提醒。', { size: 'xs', color: '#6B7280', margin: 'md', wrap: true }),
        ],
        buttons: [
            (0, lineFlex_1.pbButton)('不續約，並通知租客', `act=rn_dec&id=${c.id}&n=1`, true, '不續約，通知租客'),
            (0, lineFlex_1.pbButton)('不續約，先不通知租客', `act=rn_dec&id=${c.id}&n=0`, false, '不續約，先不通知'),
            (0, lineFlex_1.pbButton)('取消', 'act=rn_cancel', false, '取消'),
        ],
    }));
}
async function renewContract(ownerId, contractId, o = {}) {
    const c = await loadContract(contractId, ownerId);
    if (!c)
        return { ok: false, error: '找不到合約' };
    if (c.renewal)
        return { ok: false, error: '這份合約已經續約過了' };
    if (c.status === 'TERMINATED' || c.status === 'PENDING')
        return { ok: false, error: '這份合約無法續約' };
    if (c.openEnded)
        return { ok: false, error: '不定期租約沒有到期日，不需要續約' };
    const rent = o.monthlyRent != null ? Math.round(Number(o.monthlyRent)) : Number(c.monthlyRent);
    if (!(rent > 0) || rent > 10000000)
        return { ok: false, error: '租金金額不正確' };
    const months = o.months != null ? Number(o.months) : undefined;
    if (months != null && (!Number.isInteger(months) || months < 1 || months > 60))
        return { ok: false, error: '租期需為 1～60 個月' };
    const dueDay = o.rentDueDay != null ? Number(o.rentDueDay) : c.rentDueDay;
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)
        return { ok: false, error: '每月繳租日需為 1～31' };
    const deposit = o.depositAmount != null ? Number(o.depositAmount) : Number(c.depositAmount);
    if (!(deposit >= 0))
        return { ok: false, error: '押金金額不正確' };
    const { start, end } = renewalPeriod(c, months);
    const startsNow = start.getTime() <= Date.now();
    const created = await app_1.prisma.$transaction(async (tx) => {
        // 同時按兩次：第二次在這裡擋下（renewedFromId 唯一）
        const again = await tx.contract.findUnique({ where: { renewedFromId: c.id } });
        if (again)
            return null;
        const n = await tx.contract.create({
            data: {
                unitId: c.unitId,
                tenantId: c.tenantId,
                startDate: start,
                endDate: end,
                monthlyRent: rent,
                depositAmount: deposit,
                depositPaid: c.depositPaid,
                rentDueDay: dueDay,
                status: startsNow ? 'ACTIVE' : 'PENDING',
                notes: `續約（原租約 ${isoDay(c.startDate)}～${isoDay(c.endDate)}，月租 ${NT(Number(c.monthlyRent))}）`,
                documentBody: c.documentBody,
                documentUpdatedAt: c.documentBody ? new Date() : null,
                renewedFromId: c.id,
                billingCycle: c.billingCycle,
                fees: (c.fees ?? undefined),
                coTenants: (c.coTenants ?? undefined),
                subsidy: (c.subsidy ?? undefined),
            },
        });
        await tx.contract.update({ where: { id: c.id }, data: { renewalStatus: 'RENEWED', ...(startsNow && c.status === 'ACTIVE' ? { status: 'EXPIRED' } : {}) } });
        return n;
    }).catch((e) => { if (e?.code === 'P2002')
        return null; throw e; });
    if (!created)
        return { ok: false, error: '這份合約已經續約過了' };
    if (startsNow)
        await activateOne(created.id, false);
    const inv = o.sendInvite === false ? { signUrl: '', sent: false } : await (0, contractController_1.issueSignInvite)(created.id, { renewal: true });
    return { ok: true, contractId: created.id, signUrl: inv.signUrl, sent: inv.sent, start, end, rent, tenantName: c.tenant.name, room: roomOf(c) };
}
async function declineRenewal(ownerId, contractId, notifyTenant, by) {
    const c = await loadContract(contractId, ownerId);
    if (!c)
        return { ok: false, error: '找不到合約' };
    if (c.renewal)
        return { ok: false, error: '這份合約已經續約了' };
    if (c.renewalStatus === 'DECLINED')
        return { ok: false, error: '已經設定不續約了' };
    const room = roomOf(c);
    const moveAt = new Date(`${isoDay(c.endDate)}T10:00:00+08:00`);
    const listAt = new Date(Math.max(Date.now() + DAY, c.endDate.getTime() - 30 * DAY));
    await app_1.prisma.$transaction([
        app_1.prisma.contract.update({ where: { id: c.id }, data: { renewalStatus: 'DECLINED' } }),
        app_1.prisma.calendarEvent.create({
            data: {
                userId: ownerId, createdBy: by ?? ownerId, title: `退租點交：${room} ${c.tenant.name}`, type: 'MOVE', startAt: moveAt,
                propertyId: c.unit.propertyId, unitId: c.unitId, tenantId: c.tenantId, remindMinutes: 1440, notifyTenant,
                notes: '租約到期不續約。點交時確認屋況、鑰匙、水電度數，結清後退還押金。',
            },
        }),
        app_1.prisma.calendarEvent.create({
            data: {
                userId: ownerId, createdBy: by ?? ownerId, title: `刊登空房：${room}`, type: 'OTHER', startAt: new Date(`${isoDay(listAt)}T10:00:00+08:00`),
                propertyId: c.unit.propertyId, unitId: c.unitId, remindMinutes: 0,
                notes: `${c.tenant.name} 將於 ${isoDay(c.endDate)} 退租，記得提早刊登招租：${APP()}/listings`,
            },
        }),
    ]);
    let tenantNotified = false;
    if (notifyTenant) {
        const text = `📄 租約到期通知\n\n${c.tenant.name} 您好，您的 ${room} 租約將於 ${ymd(c.endDate)} 到期，屆時不再續約。\n預定點交時間：${ymd(c.endDate)} 10:00\n\n到期前請結清租金與水電費，點交完成後退還押金。時間不方便請直接回覆這則訊息。`;
        tenantNotified = await (0, lineService_1.sendTenantMessages)(c.tenantId, [(0, lineFlex_1.flex)(`📄 租約將於 ${ymd(c.endDate)} 到期`, (0, lineFlex_1.card)({
                title: '📄 租約到期通知',
                subtitle: room,
                tone: 'info',
                body: [
                    (0, lineFlex_1.txt)(`${c.tenant.name} 您好，您的租約到期後將不再續約，謝謝您這段時間的承租。`, { color: '#6B7280' }),
                    (0, lineFlex_1.row)('到期日', ymd(c.endDate), { bold: true }),
                    (0, lineFlex_1.row)('預定點交', `${ymd(c.endDate)} 10:00`),
                    (0, lineFlex_1.txt)('到期前請結清租金與水電費，點交完成後退還押金。時間不方便請直接回覆這則訊息。', { size: 'xs', color: '#6B7280', margin: 'md' }),
                ],
            }))], text);
    }
    return { ok: true, tenantNotified, room, tenantName: c.tenant.name, endDate: c.endDate };
}
// ── 排程 ─────────────────────────────────────────────────────
/** 每天：到期前 60 天內、還沒決定的合約 → LINE 問房東 */
async function askRenewals(now = new Date()) {
    const list = await app_1.prisma.contract.findMany({
        where: { status: 'ACTIVE', renewalStatus: null, renewal: null, terminatedAt: null, endDate: { gte: now, lte: new Date(now.getTime() + 60 * DAY) } },
        include: { tenant: true, unit: { include: { property: true } }, renewal: true },
    });
    let sent = 0;
    for (const c of list) {
        if (!(await (0, automation_1.isOn)(c.unit.property.userId, 'renewalAsk')))
            continue;
        const { message, text } = renewalAskFlex(c);
        if (await (0, lineService_1.sendLandlordMessages)(c.unit.property.userId, [message], text)) {
            await app_1.prisma.contract.update({ where: { id: c.id }, data: { renewalStatus: 'ASKED', renewalAskedAt: now } });
            sent++;
        }
    }
    return { asked: sent };
}
/** 新約生效：舊約到期、虛擬帳號移過來、產生帳單、通知雙方 */
async function activateOne(id, notify = true) {
    const n = await app_1.prisma.contract.findUnique({ where: { id }, include: { renewedFrom: { include: { virtualAccount: true } }, virtualAccount: true, tenant: true, unit: { include: { property: true } } } });
    if (!n)
        return;
    const old = n.renewedFrom;
    await app_1.prisma.$transaction([
        app_1.prisma.contract.update({ where: { id }, data: { status: 'ACTIVE' } }),
        ...(old && old.status === 'ACTIVE' ? [app_1.prisma.contract.update({ where: { id: old.id }, data: { status: 'EXPIRED' } })] : []),
        ...(old?.virtualAccount && !n.virtualAccount ? [app_1.prisma.virtualAccount.update({ where: { id: old.virtualAccount.id }, data: { contractId: id } })] : []),
        app_1.prisma.unit.update({ where: { id: n.unitId }, data: { status: 'OCCUPIED' } }),
    ]);
    await (0, rentService_1.generateMonthlyRentRecords)(id);
    // 月中換約：起租當月舊約已經開過帳單 → 新約這個月不重複收
    if (old) {
        const y = Number(isoDay(n.startDate).slice(0, 4));
        const m = Number(isoDay(n.startDate).slice(5, 7));
        const oldBill = await app_1.prisma.rentRecord.findUnique({ where: { contractId_year_month: { contractId: old.id, year: y, month: m } } });
        const dup = oldBill && await app_1.prisma.rentRecord.findFirst({ where: { contractId: id, year: y, month: m, status: { in: ['PENDING', 'OVERDUE'] }, paidAmount: null } });
        if (oldBill && dup) {
            // 新約這張已經併了電費等額外費用 → 移到舊約那張，不要跟著刪掉
            const extra = Number(dup.amount) - (0, rentService_1.baseAmountOf)(dup, n);
            if (extra > 0) {
                await app_1.prisma.rentRecord.update({
                    where: { id: oldBill.id },
                    data: { amount: Number(oldBill.amount) + extra, notes: [oldBill.notes, dup.notes].filter(Boolean).join('\n'), ...(oldBill.status === 'PAID' ? { status: 'PARTIAL' } : {}) },
                });
                await app_1.prisma.meterReading.updateMany({ where: { rentRecordId: dup.id }, data: { rentRecordId: oldBill.id } });
            }
            await app_1.prisma.rentRecord.delete({ where: { id: dup.id } });
        }
    }
    if (!notify)
        return;
    const room = `${n.unit.property.name} ${n.unit.unitNumber}`;
    await (0, lineService_1.sendLandlordMessage)(n.unit.property.userId, `✅ 續約已生效\n\n租客：${n.tenant.name}\n物件：${room}\n租期：${ymd(n.startDate)}～${ymd(n.endDate)}\n月租金：${NT(Number(n.monthlyRent))}${n.signedAt ? '' : '\n\n⚠️ 租客還沒完成線上簽署，請提醒租客簽名。'}\n\n${APP()}/contracts`);
    await (0, lineService_1.sendTenantMessage)(n.tenantId, `📄 新租約今天開始生效\n\n租客：${n.tenant.name}\n物件：${room}\n租期：${ymd(n.startDate)}～${ymd(n.endDate)}\n月租金：${NT(Number(n.monthlyRent))}\n每月繳租日：${n.rentDueDay} 日\n\n謝謝您續租！`);
}
/** 每天凌晨：起租日已到的待生效合約 → 生效 */
async function activateRenewals(now = new Date()) {
    const list = await app_1.prisma.contract.findMany({ where: { status: 'PENDING', startDate: { lte: now } }, select: { id: true } });
    for (const c of list)
        await activateOne(c.id).catch((e) => console.error('[renewal] activate 失敗', c.id, e));
    return { activated: list.length };
}
/** 每天：續約還沒簽，起租前 14、3 天再提醒租客 */
async function remindRenewalSign(now = new Date()) {
    const list = await app_1.prisma.contract.findMany({ where: { status: 'PENDING', signedAt: null, renewedFromId: { not: null }, signToken: { not: null } } });
    let sent = 0;
    for (const c of list) {
        const days = Math.ceil((c.startDate.getTime() - now.getTime()) / DAY);
        if (days !== 14 && days !== 3)
            continue;
        const owner = await app_1.prisma.unit.findUnique({ where: { id: c.unitId }, select: { property: { select: { userId: true } } } });
        if (!owner || !(await (0, automation_1.isOn)(owner.property.userId, 'renewalSignRemind')))
            continue;
        if ((await (0, contractController_1.issueSignInvite)(c.id, { renewal: true, reuseToken: true, reminder: true })).sent)
            sent++;
    }
    return { reminded: sent };
}
/**
 * 每天凌晨：租期已過（到期日隔天起）的合約 → 已到期。
 * 同一間還有生效中／待生效的合約（續約、新租客）時，房間維持出租中。
 */
async function expireEndedContracts(now = new Date()) {
    const { startOfTodayTaipei } = await Promise.resolve().then(() => __importStar(require('../utils/dates')));
    const list = await app_1.prisma.contract.findMany({
        where: { status: 'ACTIVE', endDate: { lt: startOfTodayTaipei(now) } },
        select: { id: true, unitId: true, terminatedAt: true },
    });
    for (const c of list) {
        await app_1.prisma.contract.update({ where: { id: c.id }, data: { status: c.terminatedAt ? 'TERMINATED' : 'EXPIRED' } });
        await syncUnitStatus(c.unitId);
    }
    return { expired: list.length };
}
/** 房間狀態跟著合約走：有生效中或待生效的合約 → 出租中，否則空房 */
async function syncUnitStatus(unitId) {
    const u = await app_1.prisma.unit.findUnique({ where: { id: unitId }, select: { status: true } });
    if (!u)
        return;
    const live = await app_1.prisma.contract.count({ where: { unitId, status: { in: ['ACTIVE', 'PENDING'] } } });
    const next = live ? 'OCCUPIED' : 'VACANT';
    if (next !== u.status)
        await app_1.prisma.unit.update({ where: { id: unitId }, data: { status: next } });
}
