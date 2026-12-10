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
const express_1 = __importDefault(require("express"));
const automationController_1 = require("../controllers/automationController");
const onlinePayController_1 = require("../controllers/onlinePayController");
const corporateController_1 = require("../controllers/corporateController");
const receiptService_1 = require("../services/receiptService");
const express_2 = require("express");
const einv = __importStar(require("../controllers/einvoiceController"));
const parcel = __importStar(require("../controllers/parcelController"));
const importController_1 = require("../controllers/importController");
const auth_1 = require("../middleware/auth");
const userController_1 = require("../controllers/userController");
const tenantAuth_1 = require("../middleware/tenantAuth");
const prepaidController_1 = require("../controllers/prepaidController");
const notificationRuleController_1 = require("../controllers/notificationRuleController");
const contractDocumentController_1 = require("../controllers/contractDocumentController");
const rentAlertController_1 = require("../controllers/rentAlertController");
const crudController_1 = require("../controllers/crudController");
const authController_1 = require("../controllers/authController");
const dashboardController_1 = require("../controllers/dashboardController");
const chartsController_1 = require("../controllers/chartsController");
const propertyController_1 = require("../controllers/propertyController");
const unitController_1 = require("../controllers/unitController");
const tenantController_1 = require("../controllers/tenantController");
const ownerController_1 = require("../controllers/ownerController");
const taskController_1 = require("../controllers/taskController");
const contractController_1 = require("../controllers/contractController");
const depositRefundController_1 = require("../controllers/depositRefundController");
const messageController_1 = require("../controllers/messageController");
const listingController_1 = require("../controllers/listingController");
const reminderController_1 = require("../controllers/reminderController");
const rentController_1 = require("../controllers/rentController");
const maintenanceController_1 = require("../controllers/maintenanceController");
const expenseController_1 = require("../controllers/expenseController");
const lineController_1 = require("../controllers/lineController");
const calendarController_1 = require("../controllers/calendarController");
const scheduleController_1 = require("../controllers/scheduleController");
const collectionWorkbenchController_1 = require("../controllers/collectionWorkbenchController");
const leaseController_1 = require("../controllers/leaseController");
const roiController_1 = require("../controllers/roiController");
const taxExportController_1 = require("../controllers/taxExportController");
const paymentController_1 = require("../controllers/paymentController");
const contractController_2 = require("../controllers/contractController");
const maintenanceController_2 = require("../controllers/maintenanceController");
const taxExportController_2 = require("../controllers/taxExportController");
const aiController_1 = require("../controllers/aiController");
const handoverController_1 = require("../controllers/handoverController");
const utilityBillController_1 = require("../controllers/utilityBillController");
const creditController_1 = require("../controllers/creditController");
const rentCompsController_1 = require("../controllers/rentCompsController");
const tenantAuthController_1 = require("../controllers/tenantAuthController");
const transferReportController_1 = require("../controllers/transferReportController");
const billingController_1 = require("../controllers/billingController");
const tenantPortalController_1 = require("../controllers/tenantPortalController");
const router = (0, express_2.Router)();
// Auth
router.post('/auth/register', authController_1.register);
router.post('/auth/login', authController_1.login);
router.get('/auth/me', auth_1.requireAuth, authController_1.me);
router.put('/auth/me', auth_1.requireAuth, authController_1.updateMe);
// 帳號權限管理（僅管理員）
router.get('/users', auth_1.requireAuth, auth_1.requireAdmin, userController_1.listUsers);
router.get('/users/modules', auth_1.requireAuth, auth_1.requireAdmin, userController_1.listModules);
router.post('/users', auth_1.requireAuth, auth_1.requireAdmin, userController_1.createUser);
router.put('/users/:id', auth_1.requireAuth, auth_1.requireAdmin, userController_1.updateUser);
router.delete('/users/:id', auth_1.requireAuth, auth_1.requireAdmin, userController_1.deleteUser);
// 資料管理（僅管理員）
router.get('/data/summary', auth_1.requireAuth, auth_1.requireAdmin, crudController_1.getDataSummary);
router.post('/data/wipe', auth_1.requireAuth, auth_1.requireAdmin, crudController_1.wipeAllData);
// Dashboard
router.get('/dashboard', auth_1.requireAuth, dashboardController_1.getDashboard);
router.get('/dashboard/charts', auth_1.requireAuth, chartsController_1.getCharts);
// Properties
router.get('/properties', auth_1.requireAuth, propertyController_1.getProperties);
router.post('/properties', auth_1.requireAuth, propertyController_1.createProperty);
router.put('/properties/:id', auth_1.requireAuth, propertyController_1.updateProperty);
router.delete('/properties/:id', auth_1.requireAuth, propertyController_1.deleteProperty);
// Units
router.get('/properties/:propertyId/units', auth_1.requireAuth, unitController_1.getUnits);
router.post('/properties/:propertyId/units', auth_1.requireAuth, unitController_1.createUnit);
router.put('/units/:id', auth_1.requireAuth, unitController_1.updateUnit);
router.post('/properties/:propertyId/units/batch', auth_1.requireAuth, unitController_1.batchCreateUnits);
router.put('/properties/:propertyId/units/batch', auth_1.requireAuth, unitController_1.batchUpdateUnits);
router.post('/units/:id/apply', auth_1.requireAuth, unitController_1.applyUnitSettings);
router.post('/units/:id/equipment-photo', auth_1.requireAuth, unitController_1.uploadEquipmentPhoto);
router.delete('/units/:id', auth_1.requireAuth, unitController_1.deleteUnit);
// Tenants
router.get('/tenants', auth_1.requireAuth, tenantController_1.getTenants);
router.post('/tenants', auth_1.requireAuth, tenantController_1.createTenant);
router.put('/tenants/:id', auth_1.requireAuth, tenantController_1.updateTenant);
router.delete('/tenants/:id', auth_1.requireAuth, tenantController_1.deleteTenant);
router.post('/tenants/:id/line-code', auth_1.requireAuth, tenantController_1.generateTenantBindingCode);
router.get('/tenants/:id/pay-link', auth_1.requireAuth, transferReportController_1.getTenantPayLink);
router.get('/tenants/:id/overview', auth_1.requireAuth, corporateController_1.tenantOverview);
router.get('/tenants/:id/report', auth_1.requireAuth, corporateController_1.exportTenantReport);
// ── 租客回報已轉帳 ──
router.get('/pay/:token', transferReportController_1.getPayPage); // 公開：憑租客專屬連結
router.post('/pay/:token/report', transferReportController_1.submitTransferReport);
router.post('/pay/:token/online', onlinePayController_1.createOnlineOrder);
router.get('/pay/:token/online/:tradeNo', onlinePayController_1.getOnlineOrder);
router.post('/payments/ecpay/notify/:userId', express_1.default.urlencoded({ extended: false }), onlinePayController_1.ecpayNotify); // 綠界伺服器通知（CheckMacValue 驗證）
router.post('/payments/ecpay/info/:userId', express_1.default.urlencoded({ extended: false }), onlinePayController_1.ecpayInfo);
router.get('/payment-gateway', auth_1.requireAuth, onlinePayController_1.getGateway);
router.put('/payment-gateway', auth_1.requireAuth, onlinePayController_1.saveGateway);
router.post('/payment-gateway/test', auth_1.requireAuth, onlinePayController_1.testGateway);
router.get('/online-orders', auth_1.requireAuth, onlinePayController_1.listOnlineOrders);
router.post('/online-orders/:id/sync', auth_1.requireAuth, onlinePayController_1.syncOnlineOrder);
router.get('/transfer-reports', auth_1.requireAuth, transferReportController_1.listTransferReports);
router.post('/transfer-reports/:id/confirm', auth_1.requireAuth, transferReportController_1.confirmTransferReport);
router.post('/transfer-reports/:id/reject', auth_1.requireAuth, transferReportController_1.rejectTransferReport);
router.get('/settings/bank-info', auth_1.requireAuth, transferReportController_1.getBankInfo);
router.put('/settings/bank-info', auth_1.requireAuth, transferReportController_1.updateBankInfo);
// ── 合約虛擬帳號／帳單／匯入對帳單 ──
router.get('/contracts/:id/bank-account', auth_1.requireAuth, billingController_1.getBankAccount);
router.put('/contracts/:id/bank-account', auth_1.requireAuth, billingController_1.setBankAccount);
router.delete('/contracts/:id/bank-account', auth_1.requireAuth, billingController_1.removeBankAccount);
router.post('/contracts/:id/bank-account/auto', auth_1.requireAuth, billingController_1.autoBankAccount);
router.get('/settings/va-config/:bank', auth_1.requireAuth, billingController_1.getVaConfig);
router.put('/settings/va-config/:bank', auth_1.requireAuth, billingController_1.setVaConfig);
router.delete('/settings/va-config/:bank', auth_1.requireAuth, billingController_1.removeVaConfig);
router.get('/contracts/:id/statement', auth_1.requireAuth, billingController_1.previewStatement);
router.post('/contracts/:id/statement/send', auth_1.requireAuth, billingController_1.sendStatement);
router.post('/statements/send-all', auth_1.requireAuth, billingController_1.sendAllStatements);
router.post('/payments/import/preview', auth_1.requireAuth, billingController_1.previewImport);
router.post('/payments/import', auth_1.requireAuth, billingController_1.runImport);
// Contracts
router.get('/contracts', auth_1.requireAuth, contractController_1.getContracts);
router.post('/contracts/batch', auth_1.requireAuth, corporateController_1.batchCreateContracts);
router.post('/contracts', auth_1.requireAuth, contractController_1.createContract);
router.put('/contracts/:id', auth_1.requireAuth, contractController_1.updateContract);
router.delete('/contracts/:id', auth_1.requireAuth, crudController_1.deleteContract);
router.post('/contracts/:id/sign-invite', auth_1.requireAuth, contractController_1.generateSignInvite);
router.get('/contracts/:id/signing', auth_1.requireAuth, contractController_1.getSigning);
router.put('/expenses/:id/charge-to', auth_1.requireAuth, expenseController_1.setExpenseChargeTo);
router.get('/owners', auth_1.requireAuth, ownerController_1.getOwners);
router.post('/owners', auth_1.requireAuth, ownerController_1.createOwner);
router.put('/owners/:id', auth_1.requireAuth, ownerController_1.updateOwner);
router.delete('/owners/:id', auth_1.requireAuth, ownerController_1.deleteOwner);
router.get('/owners/:id/report', auth_1.requireAuth, ownerController_1.exportOwnerReport);
router.get('/owners/:id/ledger', auth_1.requireAuth, ownerController_1.exportOwnerLedger);
router.get('/owner-statements', auth_1.requireAuth, ownerController_1.getStatements);
router.get('/owner-statements/trend', auth_1.requireAuth, ownerController_1.statementTrend);
router.get('/owner-statements/payouts', auth_1.requireAuth, ownerController_1.exportPayouts);
router.post('/owner-statements/generate', auth_1.requireAuth, ownerController_1.generateStatements);
router.put('/owner-statements/:id', auth_1.requireAuth, ownerController_1.updateStatement);
router.delete('/owner-statements/:id', auth_1.requireAuth, ownerController_1.deleteStatement);
router.get('/tasks', auth_1.requireAuth, taskController_1.listTasks);
router.get('/tasks/board', auth_1.requireAuth, taskController_1.taskBoard);
router.get('/tasks/people', auth_1.requireAuth, taskController_1.taskPeople);
router.post('/tasks', auth_1.requireAuth, taskController_1.createTask);
router.put('/tasks/:id', auth_1.requireAuth, taskController_1.updateTask);
router.post('/tasks/:id/complete', auth_1.requireAuth, taskController_1.completeTask);
router.post('/tasks/:id/reopen', auth_1.requireAuth, taskController_1.reopenTask);
router.delete('/tasks/:id', auth_1.requireAuth, taskController_1.deleteTask);
router.post('/contracts/:id/co-signers/:signerId/reset', auth_1.requireAuth, contractController_1.resetCoSigner);
router.post('/contracts/:id/renew', auth_1.requireAuth, contractController_1.renewContractApi);
router.post('/contracts/:id/terminate', auth_1.requireAuth, leaseController_1.terminateContract);
router.post('/contracts/:id/open-ended', auth_1.requireAuth, leaseController_1.toOpenEnded);
router.post('/contracts-open-ended', auth_1.requireAuth, leaseController_1.bulkOpenEnded);
router.get('/contracts/:id/credit', auth_1.requireAuth, leaseController_1.getCredit);
router.post('/contracts/:id/credit', auth_1.requireAuth, leaseController_1.changeCredit);
router.post('/contracts/:id/notes', auth_1.requireAuth, leaseController_1.addContractNote);
router.delete('/contracts/:id/notes/:noteId', auth_1.requireAuth, leaseController_1.deleteContractNote);
router.post('/rent-records/backfill', auth_1.requireAuth, leaseController_1.backfillPaid);
router.post('/contracts/:id/decline-renewal', auth_1.requireAuth, contractController_1.declineRenewalApi);
router.post('/contracts/:id/compliance-check', auth_1.requireAuth, contractController_2.checkCompliance);
// Handover（點交相冊）
router.get('/contracts/:contractId/handovers', auth_1.requireAuth, handoverController_1.getHandovers);
router.post('/contracts/:contractId/handovers', auth_1.requireAuth, handoverController_1.createHandover);
router.put('/handovers/:id', auth_1.requireAuth, handoverController_1.updateHandover);
router.post('/handovers/:id/send', auth_1.requireAuth, handoverController_1.sendHandoverForConfirmation);
// Public handover confirmation (no auth)
router.get('/handovers/confirm/:token', handoverController_1.getHandoverByToken);
router.post('/handovers/confirm/:token', handoverController_1.confirmHandoverByToken);
// Public signing endpoints (no auth)
router.get('/contracts/sign/:token', contractController_1.getContractByToken);
router.post('/contracts/sign/:token', contractController_1.signContractByToken);
// Deposit Refund
router.get('/contracts/:contractId/deposit-refund', auth_1.requireAuth, depositRefundController_1.getDepositRefund);
router.post('/contracts/:contractId/deposit-refund', auth_1.requireAuth, depositRefundController_1.upsertDepositRefund);
router.put('/contracts/:contractId/deposit-refund/confirm', auth_1.requireAuth, depositRefundController_1.confirmRefund);
router.post('/contracts/:contractId/deposit-refund/notify', auth_1.requireAuth, depositRefundController_1.notifyTenantRefund);
// Reminder Settings
router.get('/settings/reminder', auth_1.requireAuth, reminderController_1.getReminderSettings);
router.put('/settings/reminder', auth_1.requireAuth, reminderController_1.updateReminderSettings);
router.post('/settings/reminder/trigger', auth_1.requireAuth, reminderController_1.triggerReminders);
// Rent Records
router.get('/rent-records', auth_1.requireAuth, rentController_1.getRentRecords);
router.post('/rent-records', auth_1.requireAuth, crudController_1.createRentRecord);
router.put('/rent-records/:id', auth_1.requireAuth, crudController_1.updateRentRecord);
router.delete('/rent-records/:id', auth_1.requireAuth, crudController_1.deleteRentRecord);
router.put('/rent-records/:id/confirm', auth_1.requireAuth, rentController_1.confirmPayment);
router.post('/rent-records/mark-overdue', auth_1.requireAuth, rentController_1.markOverdue);
router.post('/rent-records/:id/remind', auth_1.requireAuth, rentController_1.sendReminder);
// 收租鈴聲 / 房租與電費統計
router.get('/rent-alerts/today', auth_1.requireAuth, rentAlertController_1.getTodayRentAlerts);
router.get('/stats/rent-electricity', auth_1.requireAuth, rentAlertController_1.getRentUtilityStats);
router.get('/dorm-records', auth_1.requireAuth, rentAlertController_1.getDormRecords);
// Maintenance
router.get('/maintenance', auth_1.requireAuth, maintenanceController_1.getMaintenanceRequests);
router.post('/maintenance', auth_1.requireAuth, maintenanceController_1.createMaintenanceRequest);
router.put('/maintenance/:id', auth_1.requireAuth, maintenanceController_1.updateMaintenanceRequest);
router.delete('/maintenance/:id', auth_1.requireAuth, crudController_1.deleteMaintenanceRequest);
router.post('/maintenance/:id/analyze', auth_1.requireAuth, maintenanceController_2.analyzeMaintenanceRequest);
// Expenses
router.get('/expenses', auth_1.requireAuth, expenseController_1.getExpenses);
router.post('/expenses', auth_1.requireAuth, expenseController_1.createExpense);
router.put('/expenses/:id/confirm', auth_1.requireAuth, expenseController_1.confirmExpense);
router.delete('/expenses/:id', auth_1.requireAuth, expenseController_1.deleteExpense);
router.put('/expenses/:id', auth_1.requireAuth, crudController_1.updateExpense);
router.get('/expenses/trend', auth_1.requireAuth, expenseController_1.getExpenseTrend);
// Calendar
router.get('/calendar', auth_1.requireAuth, calendarController_1.getCalendarEvents);
router.get('/calendar/schedule', auth_1.requireAuth, scheduleController_1.listSchedule);
router.post('/calendar/events', auth_1.requireAuth, scheduleController_1.createEvent);
router.put('/calendar/events/:id', auth_1.requireAuth, scheduleController_1.updateEvent);
router.delete('/calendar/events/:id', auth_1.requireAuth, scheduleController_1.deleteEvent);
// Finance
router.get('/collection-workbench', auth_1.requireAuth, collectionWorkbenchController_1.getCollectionWorkbench);
router.get('/finance-overview', auth_1.requireAuth, collectionWorkbenchController_1.getFinanceOverview);
router.get('/roi', auth_1.requireAuth, roiController_1.getROIAnalysis);
router.get('/tax-export', auth_1.requireAuth, taxExportController_1.exportTaxReport);
router.get('/tax-export/precheck', auth_1.requireAuth, taxExportController_2.taxPrecheck);
router.get('/tax-export/deposit-interest', auth_1.requireAuth, taxExportController_2.getDepositInterest);
router.put('/tax-export/deposit-rate', auth_1.requireAuth, taxExportController_2.setDepositRate);
// Utility bills（水電費分攤）
router.get('/utility-bills', auth_1.requireAuth, utilityBillController_1.getUtilityBills);
router.post('/utility-bills/preview', auth_1.requireAuth, utilityBillController_1.previewUtilitySplit);
router.post('/utility-bills', auth_1.requireAuth, utilityBillController_1.createUtilityBill);
router.post('/utility-bills/:id/bill', auth_1.requireAuth, utilityBillController_1.billUtilityToTenants);
router.put('/utility-bills/:id', auth_1.requireAuth, crudController_1.updateUtilityBill);
router.delete('/utility-bills/:id', auth_1.requireAuth, crudController_1.deleteUtilityBill);
// Rent comps（在地租金行情）
router.get('/rent-comps', auth_1.requireAuth, rentCompsController_1.getRentComps);
router.get('/units/:unitId/pricing', auth_1.requireAuth, rentCompsController_1.getUnitPricing);
// Tenant credit（租客信用分）
router.get('/tenant-credit', auth_1.requireAuth, creditController_1.getTenantsCreditOverview);
router.get('/tenants/:id/credit', auth_1.requireAuth, creditController_1.getTenantCredit);
// AI（房東助理 / 財務洞察 / 合約條款草擬）
router.post('/ai/assistant', auth_1.requireAuth, aiController_1.assistantChat);
router.get('/ai/insights', auth_1.requireAuth, aiController_1.getFinancialInsights);
router.post('/ai/draft-clauses', auth_1.requireAuth, aiController_1.draftClauses);
// 房務檔案 ＋ 訊息中心（LINE 發給租客）
router.get('/property-files', auth_1.requireAuth, messageController_1.listPropertyFiles);
router.post('/property-files', auth_1.requireAuth, messageController_1.uploadPropertyFile);
router.put('/property-files/:id', auth_1.requireAuth, messageController_1.updatePropertyFile);
router.delete('/property-files/:id', auth_1.requireAuth, messageController_1.deletePropertyFile);
router.get('/messages/recipients', auth_1.requireAuth, messageController_1.listRecipients);
router.get('/messages', auth_1.requireAuth, messageController_1.listMessages);
router.get('/messages/unread', auth_1.requireAuth, messageController_1.unreadCount);
router.post('/messages/read', auth_1.requireAuth, messageController_1.markRead);
router.post('/messages', auth_1.requireAuth, messageController_1.sendMessages);
// Listings (vacant units)
router.get('/listings/vacant', auth_1.requireAuth, listingController_1.getVacantUnits);
router.post('/listings/units/:unitId', auth_1.requireAuth, listingController_1.addListing);
router.get('/listings/units/:unitId/kit', auth_1.requireAuth, listingController_1.getListingKit);
router.put('/listings/units/:unitId/kit', auth_1.requireAuth, listingController_1.saveListingKit);
router.post('/listings/units/:unitId/photos', auth_1.requireAuth, listingController_1.addListingPhoto);
router.delete('/listings/units/:unitId/photos', auth_1.requireAuth, listingController_1.removeListingPhoto);
router.put('/listings/:id', auth_1.requireAuth, listingController_1.updateListing);
router.delete('/listings/:id', auth_1.requireAuth, listingController_1.deleteListing);
// Payments / 金流自動對帳
router.get('/payments', auth_1.requireAuth, paymentController_1.getPayments);
router.get('/payments/unmatched', auth_1.requireAuth, paymentController_1.getUnmatchedPayments);
router.get('/payments/:id/suggestions', auth_1.requireAuth, paymentController_1.getMatchSuggestions);
router.post('/payments/:id/match', auth_1.requireAuth, paymentController_1.matchPayment);
router.delete('/payments/:id', auth_1.requireAuth, crudController_1.deletePayment);
router.post('/payments/simulate', auth_1.requireAuth, paymentController_1.simulatePayment);
router.get('/contracts/:contractId/virtual-account', auth_1.requireAuth, paymentController_1.getContractVirtualAccount);
// Webhook（對外，無 JWT）
router.post('/payments/webhook/:provider', paymentController_1.paymentWebhook);
// 租約書內容編輯與傳送
router.get('/contracts/:id/document', auth_1.requireAuth, contractDocumentController_1.getContractDocument);
router.put('/contracts/:id/document', auth_1.requireAuth, contractDocumentController_1.updateContractDocument);
router.post('/contracts/:id/document/reset', auth_1.requireAuth, contractDocumentController_1.resetContractDocument);
router.post('/contracts/:id/document/preview', auth_1.requireAuth, contractDocumentController_1.previewDocument);
router.post('/contracts/:id/document/send', auth_1.requireAuth, contractDocumentController_1.sendContractDocument);
router.get('/contract-templates', auth_1.requireAuth, contractDocumentController_1.getTemplates);
router.post('/contract-templates/word', auth_1.requireAuth, contractDocumentController_1.parseWordTemplate);
router.post('/contract-templates', auth_1.requireAuth, contractDocumentController_1.createTemplate);
router.delete('/contract-templates/:templateId', auth_1.requireAuth, contractDocumentController_1.deleteTemplate);
router.put('/contract-templates/:templateId', auth_1.requireAuth, crudController_1.updateContractTemplate);
router.get('/contracts/sign/:token/document', contractDocumentController_1.getDocumentByToken);
// 預付電表（儲值制電費）
router.get('/prepaid', auth_1.requireAuth, prepaidController_1.getPrepaidOverview);
router.get('/prepaid/candidates', auth_1.requireAuth, prepaidController_1.getPrepaidCandidates);
router.post('/prepaid/check', auth_1.requireAuth, prepaidController_1.triggerPrepaidCheck);
router.put('/prepaid/:unitId/config', auth_1.requireAuth, prepaidController_1.updatePrepaidConfig);
router.get('/prepaid/:unitId/records', auth_1.requireAuth, prepaidController_1.getPrepaidRecords);
router.post('/prepaid/:unitId/topup', auth_1.requireAuth, prepaidController_1.postTopUp);
router.post('/prepaid/:unitId/usage', auth_1.requireAuth, prepaidController_1.postUsage);
router.post('/prepaid/:unitId/adjust', auth_1.requireAuth, prepaidController_1.postAdjust);
router.put('/prepaid-records/:id', auth_1.requireAuth, crudController_1.updatePrepaidRecord);
router.delete('/prepaid-records/:id', auth_1.requireAuth, crudController_1.deletePrepaidRecord);
// 通知排程規則（每種通知各自的執行時間與參數）
router.get('/notification-rules', auth_1.requireAuth, notificationRuleController_1.getNotificationRules);
router.put('/notification-rules/:kind', auth_1.requireAuth, notificationRuleController_1.updateNotificationRule);
router.post('/notification-rules/:kind/trigger', auth_1.requireAuth, notificationRuleController_1.triggerNotificationRule);
// LINE
router.post('/line/webhook', lineController_1.webhook);
router.post('/line/webhook/:key', lineController_1.webhookFor);
router.get('/settings/line', auth_1.requireAuth, lineController_1.getLineSettings);
router.put('/settings/line', auth_1.requireAuth, lineController_1.saveLineSettings);
router.post('/settings/line/test', auth_1.requireAuth, lineController_1.testLineSettings);
router.post('/settings/line/rich-menu', auth_1.requireAuth, lineController_1.applyRichMenu);
router.get('/settings/automation', auth_1.requireAuth, automationController_1.getAutomationSettings);
router.put('/settings/automation', auth_1.requireAuth, automationController_1.saveAutomationSettings);
router.post('/settings/automation/preview', auth_1.requireAuth, automationController_1.previewReport);
router.get('/meter-readings', auth_1.requireAuth, automationController_1.listMeterReadings);
router.post('/meter-readings', auth_1.requireAuth, automationController_1.createMeterReading);
router.put('/meter-readings/:id', auth_1.requireAuth, automationController_1.updateMeterReading);
router.post('/meter-readings/:id/confirm', auth_1.requireAuth, automationController_1.confirmMeterReading);
router.post('/meter-readings/:id/reject', auth_1.requireAuth, automationController_1.rejectMeterReading);
router.get('/receipts/:id', receiptService_1.getReceipt); // 公開：憑簽章
router.get('/einvoice-proof/:id', einv.publicProof); // 公開：憑簽章
// 包裹代收
router.get('/parcels', auth_1.requireAuth, parcel.listParcels);
router.post('/parcels', auth_1.requireAuth, parcel.createParcel);
router.put('/parcels/:id', auth_1.requireAuth, parcel.updateParcel);
router.post('/parcels/:id/pickup', auth_1.requireAuth, parcel.pickupParcel);
router.post('/parcels/:id/return', auth_1.requireAuth, parcel.returnParcel);
router.post('/parcels/:id/undo', auth_1.requireAuth, parcel.undoParcel);
router.post('/parcels/:id/notify', auth_1.requireAuth, parcel.notifyParcel);
router.delete('/parcels/:id', auth_1.requireAuth, parcel.deleteParcel);
// Excel 匯入（租約名冊、收款紀錄）
router.get('/import/fields', auth_1.requireAuth, importController_1.importFields);
router.get('/import/template', auth_1.requireAuth, importController_1.importTemplate);
router.post('/import/parse', auth_1.requireAuth, importController_1.parseImport);
router.post('/import/preview', auth_1.requireAuth, importController_1.previewImport);
router.post('/import/run', auth_1.requireAuth, importController_1.runImport);
// 電子發票（平台金鑰只有管理員能改）
router.get('/einvoice-config', auth_1.requireAuth, einv.getConfig);
router.put('/einvoice-config', auth_1.requireAuth, auth_1.requireAdmin, einv.saveConfig);
router.post('/einvoice-config/test', auth_1.requireAuth, auth_1.requireAdmin, einv.testConfig);
router.post('/einvoice-config/mode', auth_1.requireAuth, auth_1.requireAdmin, einv.setMode);
router.post('/einvoice-config/auto', auth_1.requireAuth, auth_1.requireAdmin, einv.setAuto);
router.get('/einvoices/pending', auth_1.requireAuth, einv.pending);
router.get('/einvoices/export', auth_1.requireAuth, einv.exportList);
router.get('/einvoices', auth_1.requireAuth, einv.list);
router.post('/einvoices', auth_1.requireAuth, einv.issue);
router.post('/einvoices/paper', auth_1.requireAuth, einv.paper);
router.post('/einvoices/allowances/:aid/void', auth_1.requireAuth, einv.voidAllowance);
router.get('/einvoices/:id', auth_1.requireAuth, einv.getOne);
router.post('/einvoices/:id/void', auth_1.requireAuth, einv.voidOne);
router.post('/einvoices/:id/allowances', auth_1.requireAuth, einv.allowance);
router.post('/einvoices/:id/refresh', auth_1.requireAuth, einv.refresh);
router.post('/einvoices/:id/retry', auth_1.requireAuth, einv.retry);
router.post('/einvoices/:id/send', auth_1.requireAuth, einv.send);
router.delete('/einvoices/:id', auth_1.requireAuth, einv.discard);
router.delete('/settings/line', auth_1.requireAuth, lineController_1.removeLineSettings);
router.get('/line/bot-info', auth_1.requireAuth, lineController_1.botInfo);
router.get('/line/binding', auth_1.requireAuth, lineController_1.getLandlordBinding);
router.post('/line/binding/generate', auth_1.requireAuth, lineController_1.generateLandlordBindingCode);
router.delete('/line/binding', auth_1.requireAuth, lineController_1.unbindLandlord);
router.get('/line/tenants', auth_1.requireAuth, lineController_1.getTenantBindings);
// ── 租客端 Portal（獨立 JWT，kind=tenant）──────────────────────────
router.get('/tenant/auth/config', tenantAuthController_1.tenantAuthConfig);
router.post('/tenant/auth/login', tenantAuthController_1.tenantLogin);
router.get('/tenant/me', tenantAuth_1.requireTenant, tenantPortalController_1.tenantMe);
router.get('/tenant/contracts', tenantAuth_1.requireTenant, tenantPortalController_1.tenantContracts);
router.get('/tenant/rent-records', tenantAuth_1.requireTenant, tenantPortalController_1.tenantRentRecords);
router.get('/tenant/payment-info', tenantAuth_1.requireTenant, tenantPortalController_1.tenantPaymentInfo);
router.get('/tenant/maintenance', tenantAuth_1.requireTenant, tenantPortalController_1.tenantMaintenanceList);
router.post('/tenant/maintenance', tenantAuth_1.requireTenant, tenantPortalController_1.tenantCreateMaintenance);
router.get('/tenant/handovers', tenantAuth_1.requireTenant, handoverController_1.tenantHandovers);
router.post('/tenant/handovers/:id/confirm', tenantAuth_1.requireTenant, handoverController_1.tenantConfirmHandover);
router.get('/tenant/credit', tenantAuth_1.requireTenant, creditController_1.getMyCredit);
exports.default = router;
