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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALL_KINDS = exports.DEFAULT_RULES = exports.KIND_LABELS = void 0;
exports.ensureRules = ensureRules;
exports.runRule = runRule;
exports.tick = tick;
exports.listingReminders = listingReminders;
exports.startScheduler = startScheduler;
const node_cron_1 = __importDefault(require("node-cron"));
const client_1 = require("@prisma/client");
const app_1 = require("../app");
const lineService_1 = require("./lineService");
const reminderService_1 = require("./reminderService");
const prepaidService_1 = require("./prepaidService");
const dates_1 = require("../utils/dates");
// 通知排程器。
// 舊版是寫死的 cron（每天 09:00 一次跑完所有事、每月 1 日 08:00 產生租金單）。
// 現在改成：每個房東 × 每種通知一列規則，各自有執行時間與參數；
// 排程器每分鐘掃一次，比對台北時間的時／分決定要跑誰。
const TZ = 'Asia/Taipei';
exports.KIND_LABELS = {
    RENT_GENERATE: '每月產生租金單',
    RENT_DUE: '租金到期提醒',
    RENT_OVERDUE: '逾期催繳',
    OVERDUE_DIGEST: '逾期彙整（房東）',
    CONTRACT_EXPIRY: '合約到期提醒',
    PREPAID_LOW: '預付電費餘額不足',
};
/** 每種通知的預設值。使用者沒建規則時，用這組補上。 */
exports.DEFAULT_RULES = {
    RENT_GENERATE: { enabled: true, hour: 8, minute: 0, dayOfMonth: 1, daysBefore: [] },
    RENT_DUE: { enabled: true, hour: 9, minute: 0, daysBefore: [3], remindOnDue: true },
    RENT_OVERDUE: { enabled: true, hour: 9, minute: 0, daysBefore: [], intervalDays: 3 },
    OVERDUE_DIGEST: { enabled: true, hour: 9, minute: 0, daysBefore: [] },
    CONTRACT_EXPIRY: { enabled: true, hour: 9, minute: 0, daysBefore: [30, 14, 7] },
    PREPAID_LOW: { enabled: true, hour: 9, minute: 0, daysBefore: [], threshold: new client_1.Prisma.Decimal(300) },
};
exports.ALL_KINDS = Object.keys(exports.DEFAULT_RULES);
/** 確保該房東的六種規則都存在，缺的用預設值補上。回傳完整規則清單。 */
async function ensureRules(userId) {
    const existing = await app_1.prisma.notificationRule.findMany({ where: { userId } });
    const have = new Set(existing.map((r) => r.kind));
    const missing = exports.ALL_KINDS.filter((k) => !have.has(k));
    if (missing.length > 0) {
        await app_1.prisma.notificationRule.createMany({
            data: missing.map((kind) => ({ userId, kind, ...exports.DEFAULT_RULES[kind] })),
            skipDuplicates: true,
        });
    }
    return app_1.prisma.notificationRule.findMany({ where: { userId }, orderBy: { kind: 'asc' } });
}
async function generateRentRecords(userId) {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const contracts = await app_1.prisma.contract.findMany({
        where: {
            status: 'ACTIVE',
            endDate: { gte: now },
            unit: { property: { userId } },
        },
    });
    const { generateCurrentPeriod } = await Promise.resolve().then(() => __importStar(require('./rentService')));
    for (const contract of contracts)
        await generateCurrentPeriod(contract, now);
    return { generated: contracts.length };
}
/** 把該房東名下已過期未繳的租金標記為逾期。逾期催繳與彙整都依賴這個狀態。 */
async function markOverdue(userId) {
    const result = await app_1.prisma.rentRecord.updateMany({
        where: {
            status: 'PENDING',
            dueDate: { lt: (0, dates_1.startOfTodayTaipei)() },
            contract: { unit: { property: { userId } } },
        },
        data: { status: 'OVERDUE' },
    });
    return { marked: result.count };
}
async function sendOverdueDigest(userId) {
    const now = new Date();
    const records = await app_1.prisma.rentRecord.findMany({
        where: {
            status: 'OVERDUE',
            contract: { unit: { property: { userId } } },
        },
        include: { contract: { include: { tenant: true, unit: true } } },
    });
    if (records.length === 0)
        return { sent: 0 };
    const lines = ['⚠️ 逾期租金彙整\n'];
    for (const r of records) {
        const daysOverdue = Math.floor((now.getTime() - r.dueDate.getTime()) / 86400000);
        lines.push(`🏠 ${r.contract.unit.unitNumber} - ${r.contract.tenant.name}` +
            `\n💰 金額：NT$${Number(r.amount).toLocaleString()}` +
            `\n📅 到期日：${r.dueDate.toISOString().split('T')[0]}` +
            `\n⚠️ 已逾期：${daysOverdue} 天`);
    }
    lines.push(`\n---\n請盡快聯繫租客催繳。\n⏰ 發送時間：${now.toLocaleString('zh-TW')}`);
    await (0, lineService_1.sendLandlordMessage)(userId, lines.join('\n\n'));
    return { sent: records.length };
}
async function sendContractExpiry(userId, daysBefore) {
    const now = new Date();
    const contracts = await app_1.prisma.contract.findMany({
        where: { status: 'ACTIVE', unit: { property: { userId } } },
        include: { tenant: true, unit: { include: { property: true } }, renewal: true },
    });
    const { renewalAskFlex } = await Promise.resolve().then(() => __importStar(require('./renewalService')));
    let sent = 0;
    for (const contract of contracts) {
        const daysLeft = Math.ceil((contract.endDate.getTime() - now.getTime()) / 86400000);
        if (!daysBefore.includes(daysLeft))
            continue;
        // 已續約：新約起租日會自動接續，不必提醒也不提早到期
        if (contract.renewal || contract.renewalStatus === 'RENEWED')
            continue;
        if (contract.renewalStatus === 'DECLINED') {
            await (0, lineService_1.sendLandlordMessage)(userId, `📄 合約即將到期（不續約）\n\n${contract.tenant.name} / ${contract.unit.unitNumber}\n租約到期日：${contract.endDate.toISOString().split('T')[0]}\n剩餘天數：${daysLeft} 天\n\n記得安排點交與刊登空房：\n${process.env.APP_URL ?? ''}/calendar`);
        }
        else if (await (await Promise.resolve().then(() => __importStar(require('./automation')))).isOn(userId, 'renewalAsk')) {
            const ask = renewalAskFlex(contract);
            await (0, lineService_1.sendLandlordMessages)(userId, [ask.message], ask.text);
        }
        else {
            await (0, lineService_1.sendLandlordMessage)(userId, `📄 合約即將到期\n\n${contract.tenant.name} / ${contract.unit.unitNumber}\n租約到期日：${contract.endDate.toISOString().split('T')[0]}\n剩餘天數：${daysLeft} 天\n\n請確認是否續租並通知租客。`);
        }
        if (contract.renewalStatus !== 'DECLINED')
            await (0, lineService_1.sendTenantMessage)(contract.tenant.id, `📄 合約即將到期\n\n${contract.tenant.name} 您好！\n\n您的 ${contract.unit.unitNumber} 號房租約即將到期。\n租約到期日：${contract.endDate.toISOString().split('T')[0]}\n剩餘天數：${daysLeft} 天\n\n如需續租請及早與房東確認，謝謝！`);
        sent++;
        // 到期轉狀態改由每天凌晨 expireEndedContracts 處理（到期日隔天），提醒只負責通知
    }
    return { sent };
}
/** 執行單一規則。手動觸發與排程都走這裡，行為一致。 */
async function runRule(rule) {
    switch (rule.kind) {
        case 'RENT_GENERATE':
            return generateRentRecords(rule.userId);
        case 'RENT_DUE':
            return (0, reminderService_1.runDailyReminders)({
                userId: rule.userId,
                only: 'DUE',
                override: {
                    daysBefore: rule.daysBefore[0] ?? 3,
                    remindOnDue: rule.remindOnDue,
                },
            });
        case 'RENT_OVERDUE': {
            const marked = await markOverdue(rule.userId);
            const result = await (0, reminderService_1.runDailyReminders)({
                userId: rule.userId,
                only: 'OVERDUE',
                override: { overdueEnabled: true, overdueInterval: rule.intervalDays ?? 3 },
            });
            return { ...marked, ...result };
        }
        case 'OVERDUE_DIGEST':
            await markOverdue(rule.userId);
            return sendOverdueDigest(rule.userId);
        case 'CONTRACT_EXPIRY':
            return sendContractExpiry(rule.userId, rule.daysBefore.length ? rule.daysBefore : [30, 14, 7]);
        case 'PREPAID_LOW':
            return (0, prepaidService_1.checkPrepaidBalances)(rule.userId, Number(rule.threshold ?? 300));
        default:
            return {};
    }
}
// ── 排程主迴圈 ────────────────────────────────────────────────────
/** 取得台北時間的年月日時分，用來比對規則與判斷今天是否已跑過。 */
function taipeiNow() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    return {
        date: `${get('year')}-${get('month')}-${get('day')}`,
        day: Number(get('day')),
        hour: Number(get('hour')) % 24,
        minute: Number(get('minute')),
    };
}
function taipeiDateOf(dt) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(dt);
}
async function tick() {
    const now = taipeiNow();
    const rules = await app_1.prisma.notificationRule.findMany({
        where: { enabled: true, hour: now.hour, minute: now.minute },
    });
    for (const rule of rules) {
        // 每天最多跑一次
        if (rule.lastRunAt && taipeiDateOf(rule.lastRunAt) === now.date)
            continue;
        // 每月型的通知只在指定日期跑
        if (rule.kind === 'RENT_GENERATE' && (rule.dayOfMonth ?? 1) !== now.day)
            continue;
        try {
            const result = await runRule(rule);
            console.log(`[scheduler] ${rule.kind} user=${rule.userId}`, result);
        }
        catch (err) {
            console.error(`[scheduler] ${rule.kind} user=${rule.userId} 失敗`, err);
        }
        finally {
            await app_1.prisma.notificationRule.update({
                where: { id: rule.id },
                data: { lastRunAt: new Date() },
            });
        }
    }
}
// ── 刊登提醒（每天 09:00 台北）───────────────────────────────
// 591 等平台刊登快到期、已過期、或房間已出租但刊登還掛著 → LINE 提醒房東
async function listingReminders(now = new Date()) {
    const today = (0, dates_1.startOfTodayTaipei)(now);
    const listings = await app_1.prisma.listingRecord.findMany({
        where: { status: 'ACTIVE' },
        include: { unit: { include: { property: true } } },
    });
    const byUser = new Map();
    const push = (uid, line) => byUser.set(uid, [...(byUser.get(uid) ?? []), line]);
    // 合約快到期、提前刊登的房間還是「出租中」，不能當成已出租下架
    const { upcomingVacancies } = await Promise.resolve().then(() => __importStar(require('./vacancyService')));
    const soon = await upcomingVacancies({ unitIds: [...new Set(listings.filter((l) => l.unit.status !== 'VACANT').map((l) => l.unitId))] }, now);
    for (const l of listings) {
        const uid = l.unit.property.userId;
        const name = `${l.unit.property.name} ${l.unit.unitNumber}（${l.platform}）`;
        if (l.unit.status !== 'VACANT' && !soon.has(l.unitId)) {
            await app_1.prisma.listingRecord.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
            push(uid, `✅ ${name} 已出租，系統已改為下架，記得也到 ${l.platform} 關閉刊登`);
            continue;
        }
        if (!l.expiresAt)
            continue;
        const days = Math.round(((0, dates_1.startOfTodayTaipei)(l.expiresAt).getTime() - today.getTime()) / 86400000);
        if (days < 0) {
            await app_1.prisma.listingRecord.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
            push(uid, `⌛ ${name} 刊登已到期，房間還是空房，要續刊請到「空房刊登」重新記錄`);
        }
        else if (days === 0)
            push(uid, `⏰ ${name} 刊登今天到期`);
        else if (days === 3)
            push(uid, `⏰ ${name} 刊登 3 天後到期`);
    }
    let sent = 0;
    for (const [uid, lines] of byUser) {
        if (await (0, lineService_1.sendLandlordMessage)(uid, `📢 空房刊登提醒\n\n${lines.join('\n\n')}`))
            sent++;
    }
    return { users: byUser.size, sent };
}
function startScheduler() {
    // 行事曆提醒：每分鐘檢查
    node_cron_1.default.schedule('* * * * *', () => {
        Promise.resolve().then(() => __importStar(require('../controllers/scheduleController'))).then((m) => m.sendEventReminders())
            .then((n) => { if (n)
            console.log('[scheduler] calendar reminders', n); })
            .catch((e) => console.error('[scheduler] calendar reminders 失敗', e));
    }, { timezone: TZ });
    node_cron_1.default.schedule('0 9 * * *', () => {
        listingReminders().then((r) => console.log('[scheduler] listing reminders', r)).catch((e) => console.error('[scheduler] listing reminders 失敗', e));
    }, { timezone: TZ });
    // 續約：凌晨讓起租日到的新約生效（要在 08:00 產生租金單之前）；早上詢問房東、提醒租客簽署
    node_cron_1.default.schedule('10 0 * * *', () => {
        Promise.resolve().then(() => __importStar(require('./renewalService'))).then(async (m) => [await m.activateRenewals(), await m.expireEndedContracts()])
            .then((r) => console.log('[scheduler] renewal activate / expire', r))
            .catch((e) => console.error('[scheduler] renewal activate 失敗', e));
    }, { timezone: TZ });
    node_cron_1.default.schedule('5 9 * * *', async () => {
        try {
            const m = await Promise.resolve().then(() => __importStar(require('./renewalService')));
            console.log('[scheduler] renewal ask', await m.askRenewals(), await m.remindRenewalSign());
        }
        catch (e) {
            console.error('[scheduler] renewal 失敗', e);
        }
    }, { timezone: TZ });
    // 任務：每天 08:00 今日待辦
    node_cron_1.default.schedule('0 8 * * *', () => {
        Promise.resolve().then(() => __importStar(require('../controllers/taskController'))).then((m) => m.sendTaskDigests()).then((r) => console.log('[scheduler] task digest', r)).catch((e) => console.error('[scheduler] task digest 失敗', e));
    }, { timezone: TZ });
    // 報表：每月 1 日 09:30 月結、每週一 08:30 本週摘要
    node_cron_1.default.schedule('30 9 1 * *', () => {
        Promise.resolve().then(() => __importStar(require('./lineReports'))).then((m) => m.sendMonthlyReports()).then((r) => console.log('[scheduler]', r)).catch((e) => console.error('[scheduler] monthly report 失敗', e));
    }, { timezone: TZ });
    node_cron_1.default.schedule('30 8 * * 1', () => {
        Promise.resolve().then(() => __importStar(require('./lineReports'))).then((m) => m.sendWeeklyAgendas()).then((r) => console.log('[scheduler]', r)).catch((e) => console.error('[scheduler] weekly agenda 失敗', e));
    }, { timezone: TZ });
    // 每天 10:00：未綁定提醒、退租須知、抄表
    node_cron_1.default.schedule('0 10 * * *', async () => {
        try {
            const rp = await Promise.resolve().then(() => __importStar(require('./lineReports')));
            const mt = await Promise.resolve().then(() => __importStar(require('./meterService')));
            const pc = await Promise.resolve().then(() => __importStar(require('../controllers/parcelController')));
            console.log('[scheduler]', await rp.sendUnboundReminders(), await rp.sendMoveOutNotices(), await mt.sendMeterRequests(), await pc.remindWaitingParcels());
        }
        catch (e) {
            console.error('[scheduler] daily automation 失敗', e);
        }
    }, { timezone: TZ });
    // 電子發票自動開立：每 15 分鐘（07:00–23:00），只處理有開自動開立的房東
    node_cron_1.default.schedule('*/15 7-23 * * *', () => {
        Promise.resolve().then(() => __importStar(require('./einvoice/service'))).then((m) => m.autoIssueAll())
            .then((n) => { if (n)
            console.log('[scheduler] einvoice auto issued', n); })
            .catch((e) => console.error('[scheduler] einvoice auto 失敗', e));
    }, { timezone: TZ });
    // 過期的 LINE 對話狀態
    node_cron_1.default.schedule('17 3 * * *', () => {
        app_1.prisma.lineSession.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => { });
    }, { timezone: TZ });
    // 系統預設官方帳號的圖文選單：啟動時確認是最新版
    setTimeout(() => {
        const ch = (0, lineService_1.systemChannel)();
        if (ch)
            Promise.resolve().then(() => __importStar(require('./richMenu'))).then((m) => m.ensureRichMenu(ch)).then((r) => console.log('[richmenu] system', r)).catch(() => { });
        // 房東自己的官方帳號：選單改版時跟著升級
        app_1.prisma.lineChannel.findMany({ select: { userId: true } }).then(async (rows) => {
            const { ownChannel } = await Promise.resolve().then(() => __importStar(require('./lineService')));
            const { ensureRichMenu } = await Promise.resolve().then(() => __importStar(require('./richMenu')));
            for (const r of rows) {
                const own = await ownChannel(r.userId).catch(() => null);
                if (own)
                    console.log('[richmenu] own', r.userId, await ensureRichMenu(own, false, true));
            }
        }).catch(() => { });
    }, 5000);
    // 每分鐘掃一次；實際要不要跑由各規則自己的時間決定。
    node_cron_1.default.schedule('* * * * *', tick, { timezone: TZ });
    console.log('Notification scheduler started (per-user rules, minute tick)');
}
