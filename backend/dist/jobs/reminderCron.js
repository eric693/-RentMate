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
exports.startReminderJobs = startReminderJobs;
const node_cron_1 = __importDefault(require("node-cron"));
const app_1 = require("../app");
const lineService_1 = require("../services/lineService");
const reminderService_1 = require("../services/reminderService");
const dates_1 = require("../utils/dates");
function startReminderJobs() {
    // Daily at 9:00 AM — mark overdue + smart reminders + contract expiry
    node_cron_1.default.schedule('0 9 * * *', async () => {
        await markOverdueRents();
        await (0, reminderService_1.runDailyReminders)(); // settings-aware per-user reminders
        await sendContractExpiryAlerts();
        await sendOverdueAlerts(); // landlord consolidated alert
    }, { timezone: 'Asia/Taipei' });
    // Monthly on the 1st at 8:00 AM — generate new month records
    node_cron_1.default.schedule('0 8 1 * *', async () => {
        await generateNewMonthRentRecords();
    }, { timezone: 'Asia/Taipei' });
    console.log('Reminder cron jobs started');
}
async function markOverdueRents() {
    const now = new Date();
    const result = await app_1.prisma.rentRecord.updateMany({
        where: { status: 'PENDING', dueDate: { lt: (0, dates_1.startOfTodayTaipei)(now) } },
        data: { status: 'OVERDUE' },
    });
    if (result.count > 0)
        console.log(`Marked ${result.count} rent records as overdue`);
}
async function sendOverdueAlerts() {
    const now = new Date();
    const overdueRecords = await app_1.prisma.rentRecord.findMany({
        where: { status: 'OVERDUE' },
        include: {
            contract: {
                include: {
                    tenant: true,
                    unit: { include: { property: { include: { user: true } } } },
                },
            },
        },
    });
    // Group by landlord for a single consolidated message
    const byLandlord = {};
    for (const r of overdueRecords) {
        const lid = r.contract.unit.property.userId;
        if (!byLandlord[lid])
            byLandlord[lid] = [];
        byLandlord[lid].push(r);
    }
    for (const [landlordId, records] of Object.entries(byLandlord)) {
        const lines = ['⚠️ 逾期租金彙整\n'];
        for (const r of records) {
            const daysOverdue = Math.floor((now.getTime() - r.dueDate.getTime()) / 86400000);
            lines.push(`🏠 ${r.contract.unit.unitNumber} - ${r.contract.tenant.name}` +
                `\n💰 金額：NT$${Number(r.amount).toLocaleString()}` +
                `\n📅 到期日：${r.dueDate.toISOString().split('T')[0]}` +
                `\n⚠️ 已逾期：${daysOverdue} 天`);
        }
        lines.push(`\n---\n請盡快聯繫租客催繳。\n⏰ 發送時間：${new Date().toLocaleString('zh-TW')}`);
        await (0, lineService_1.sendLandlordMessage)(landlordId, lines.join('\n\n'));
        // Individual messages to each tenant
        for (const r of records) {
            const daysOverdue = Math.floor((now.getTime() - r.dueDate.getTime()) / 86400000);
            if ([1, 3, 7, 14, 30].includes(daysOverdue)) {
                await (0, lineService_1.sendTenantMessage)(r.contract.tenant.id, `⚠️ 繳租提醒\n\n${r.contract.tenant.name} 您好，您的 ${r.contract.unit.unitNumber} 號房租金已逾期 ${daysOverdue} 天。\n\n💰 應繳金額：NT$${Number(r.amount).toLocaleString()}\n📅 原到期日：${r.dueDate.toISOString().split('T')[0]}\n\n請盡快繳納，如已繳款請告知房東，謝謝！`);
            }
        }
    }
}
async function sendContractExpiryAlerts() {
    const now = new Date();
    const contracts = await app_1.prisma.contract.findMany({
        where: { status: 'ACTIVE' },
        include: {
            tenant: true,
            unit: { include: { property: { include: { user: true } } } },
        },
    });
    for (const contract of contracts) {
        const daysLeft = Math.ceil((contract.endDate.getTime() - now.getTime()) / 86400000);
        const landlordId = contract.unit.property.userId;
        if ([30, 14, 7].includes(daysLeft)) {
            // To landlord
            await (0, lineService_1.sendLandlordMessage)(landlordId, `📄 合約即將到期\n\n${contract.tenant.name} / ${contract.unit.unitNumber}\n租約到期日：${contract.endDate.toISOString().split('T')[0]}\n剩餘天數：${daysLeft} 天\n\n請確認是否續租並通知租客。`);
            // To tenant
            await (0, lineService_1.sendTenantMessage)(contract.tenant.id, `📄 合約即將到期\n\n${contract.tenant.name} 您好！\n\n您的 ${contract.unit.unitNumber} 號房租約即將到期。\n租約到期日：${contract.endDate.toISOString().split('T')[0]}\n剩餘天數：${daysLeft} 天\n\n如需續租請及早與房東確認，謝謝！`);
        }
    }
}
async function generateNewMonthRentRecords() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const contracts = await app_1.prisma.contract.findMany({
        where: { status: 'ACTIVE', endDate: { gte: now } },
    });
    const { generateCurrentPeriod } = await Promise.resolve().then(() => __importStar(require('../services/rentService')));
    for (const contract of contracts)
        await generateCurrentPeriod(contract, now);
    console.log(`Generated rent records for ${year}/${month}`);
}
