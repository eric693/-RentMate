"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runDailyReminders = runDailyReminders;
const app_1 = require("../app");
const lineService_1 = require("./lineService");
const statementService_1 = require("./statementService");
async function runDailyReminders(opts = {}) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let sent = 0;
    let failed = 0;
    // Get all users with reminders enabled
    const settings = await app_1.prisma.reminderSetting.findMany({
        where: { enabled: true },
        include: { user: true },
    });
    // Get users with default settings (no record yet = use defaults)
    // 員工帳號共用管理員的資料，不另外跑提醒
    const allUsers = await app_1.prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
    const settingUserIds = new Set(settings.map((s) => s.userId));
    const defaultUsers = allUsers
        .filter((u) => !settingUserIds.has(u.id))
        .map((u) => ({
        userId: u.id,
        enabled: true,
        daysBefore: 3,
        remindOnDue: true,
        overdueEnabled: true,
        overdueInterval: 3,
    }));
    const allSettings = [
        ...settings.map((s) => ({
            userId: s.userId,
            enabled: s.enabled,
            daysBefore: s.daysBefore,
            remindOnDue: s.remindOnDue,
            overdueEnabled: s.overdueEnabled,
            overdueInterval: s.overdueInterval,
        })),
        ...defaultUsers,
    ];
    const scoped = allSettings
        .filter((s) => !opts.userId || s.userId === opts.userId)
        .map((s) => ({ ...s, ...opts.override }));
    for (const setting of scoped) {
        // Fetch all PENDING/OVERDUE rent records for this user
        const records = await app_1.prisma.rentRecord.findMany({
            where: {
                status: { in: ['PENDING', 'OVERDUE'] },
                contract: {
                    // 生效中的合約，或已續約（新約生效）但還有欠款的舊約
                    OR: [{ status: 'ACTIVE' }, { renewal: { is: { status: 'ACTIVE' } } }],
                    unit: { property: { userId: setting.userId } },
                },
            },
            include: {
                contract: {
                    include: {
                        tenant: true,
                        unit: { include: { property: true } },
                    },
                },
                reminderLogs: true,
            },
        });
        for (const record of records) {
            const tenant = record.contract.tenant;
            if (!tenant.lineUserId)
                continue;
            const dueDate = new Date(record.dueDate);
            dueDate.setHours(0, 0, 0, 0);
            const daysUntilDue = Math.floor((dueDate.getTime() - today.getTime()) / 86400000);
            const unitNum = record.contract.unit.unitNumber;
            const propName = record.contract.unit.property.name;
            const sentKeys = new Set(record.reminderLogs.map((l) => l.triggerKey));
            // Before-due reminder
            if (opts.only !== 'OVERDUE' && daysUntilDue === setting.daysBefore) {
                const key = `before_${setting.daysBefore}d`;
                if (!sentKeys.has(key)) {
                    // 帳單格式：列出所有未繳期別＋匯款帳號＋付款連結
                    const head = `📅 繳租提醒：${propName} ${unitNum}\n租金將於 ${setting.daysBefore} 天後（${dueDate.toLocaleDateString('zh-TW')}）到期`;
                    const ok = await (0, lineService_1.sendTenantStatement)(tenant.id, await (0, statementService_1.buildStatement)(record.contractId, head), head);
                    await app_1.prisma.reminderLog.upsert({
                        where: { rentRecordId_triggerKey: { rentRecordId: record.id, triggerKey: key } },
                        create: { rentRecordId: record.id, triggerKey: key, success: ok },
                        update: { sentAt: new Date(), success: ok },
                    });
                    ok ? sent++ : failed++;
                }
            }
            // On-due reminder
            if (opts.only !== 'OVERDUE' && daysUntilDue === 0 && setting.remindOnDue) {
                const key = 'on_due';
                if (!sentKeys.has(key)) {
                    const head = `🔔 今日繳租提醒：${propName} ${unitNum}\n租金今天（${dueDate.toLocaleDateString('zh-TW')}）到期`;
                    const ok = await (0, lineService_1.sendTenantStatement)(tenant.id, await (0, statementService_1.buildStatement)(record.contractId, head), head);
                    await app_1.prisma.reminderLog.upsert({
                        where: { rentRecordId_triggerKey: { rentRecordId: record.id, triggerKey: key } },
                        create: { rentRecordId: record.id, triggerKey: key, success: ok },
                        update: { sentAt: new Date(), success: ok },
                    });
                    ok ? sent++ : failed++;
                }
            }
            // Overdue reminders (send every overdueInterval days)
            if (opts.only !== 'DUE' && record.status === 'OVERDUE' && setting.overdueEnabled && daysUntilDue < 0) {
                const daysOverdue = Math.abs(daysUntilDue);
                // Send on day 1, then every overdueInterval days
                const shouldSend = daysOverdue === 1 || daysOverdue % setting.overdueInterval === 0;
                if (shouldSend) {
                    const key = `overdue_day${daysOverdue}`;
                    if (!sentKeys.has(key)) {
                        const head = `⚠️ 租金逾期通知：${propName} ${unitNum}\n已逾期 ${daysOverdue} 天，請盡快繳納`;
                        const ok = await (0, lineService_1.sendTenantStatement)(tenant.id, await (0, statementService_1.buildStatement)(record.contractId, head), head);
                        await app_1.prisma.reminderLog.upsert({
                            where: { rentRecordId_triggerKey: { rentRecordId: record.id, triggerKey: key } },
                            create: { rentRecordId: record.id, triggerKey: key, success: ok },
                            update: { sentAt: new Date(), success: ok },
                        });
                        ok ? sent++ : failed++;
                    }
                }
            }
        }
    }
    return { sent, failed };
}
