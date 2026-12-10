import express from 'express';
import { getAutomationSettings, saveAutomationSettings, previewReport, listMeterReadings, createMeterReading, updateMeterReading, confirmMeterReading, rejectMeterReading } from '../controllers/automationController';
import { createOnlineOrder, getOnlineOrder, ecpayNotify, ecpayInfo, getGateway, saveGateway, testGateway, listOnlineOrders, syncOnlineOrder } from '../controllers/onlinePayController';
import { batchCreateContracts, tenantOverview, exportTenantReport } from '../controllers/corporateController';
import { getReceipt } from '../services/receiptService';
import { Router } from 'express';
import * as einv from '../controllers/einvoiceController';
import * as parcel from '../controllers/parcelController';
import { importFields, parseImport, previewImport as previewDataImport, runImport as runDataImport, importTemplate } from '../controllers/importController';
import { requireAuth, requireAdmin } from '../middleware/auth';
import { listModules, listUsers, createUser, updateUser, deleteUser } from '../controllers/userController';
import { requireTenant } from '../middleware/tenantAuth';
import {
  getPrepaidOverview, getPrepaidCandidates, updatePrepaidConfig,
  postTopUp, postUsage, postAdjust, getPrepaidRecords, triggerPrepaidCheck,
} from '../controllers/prepaidController';
import {
  getNotificationRules, updateNotificationRule, triggerNotificationRule,
} from '../controllers/notificationRuleController';
import {
  getContractDocument, updateContractDocument, resetContractDocument,
  sendContractDocument, previewDocument, getDocumentByToken, parseWordTemplate,
  getTemplates, createTemplate, deleteTemplate,
} from '../controllers/contractDocumentController';
import { getTodayRentAlerts, getRentUtilityStats, getDormRecords } from '../controllers/rentAlertController';
import {
  createRentRecord, updateRentRecord, deleteRentRecord, deleteContract, deleteMaintenanceRequest,
  updateExpense, updateUtilityBill, deleteUtilityBill, updatePrepaidRecord, deletePrepaidRecord,
  updateContractTemplate, deletePayment, getDataSummary, wipeAllData,
} from '../controllers/crudController';
import { register, login, me, updateMe } from '../controllers/authController';
import { getDashboard } from '../controllers/dashboardController';
import { getCharts } from '../controllers/chartsController';
import { getProperties, createProperty, updateProperty, deleteProperty } from '../controllers/propertyController';
import { getUnits, createUnit, updateUnit, deleteUnit, batchCreateUnits, batchUpdateUnits, applyUnitSettings, uploadEquipmentPhoto } from '../controllers/unitController';
import { getTenants, createTenant, updateTenant, deleteTenant, generateTenantBindingCode } from '../controllers/tenantController';
import { getOwners, createOwner, updateOwner, deleteOwner, getStatements, statementTrend, generateStatements, updateStatement, deleteStatement, exportPayouts, exportOwnerReport, exportOwnerLedger } from '../controllers/ownerController';
import { listTasks, taskBoard, taskPeople, createTask, updateTask, completeTask, reopenTask, deleteTask } from '../controllers/taskController';
import { getContracts, createContract, updateContract, generateSignInvite, getContractByToken, signContractByToken, getSigning, renewContractApi, declineRenewalApi, resetCoSigner } from '../controllers/contractController';
import { getDepositRefund, upsertDepositRefund, confirmRefund, notifyTenantRefund } from '../controllers/depositRefundController';
import { listPropertyFiles, uploadPropertyFile, updatePropertyFile, deletePropertyFile, listRecipients, sendMessages, listMessages, unreadCount, markRead } from '../controllers/messageController';
import { getVacantUnits, addListing, updateListing, deleteListing, getListingKit, saveListingKit, addListingPhoto, removeListingPhoto } from '../controllers/listingController';
import { getReminderSettings, updateReminderSettings, triggerReminders } from '../controllers/reminderController';
import { getRentRecords, confirmPayment, markOverdue, sendReminder } from '../controllers/rentController';
import { getMaintenanceRequests, createMaintenanceRequest, updateMaintenanceRequest } from '../controllers/maintenanceController';
import { getExpenses, createExpense, deleteExpense, confirmExpense, getExpenseTrend, setExpenseChargeTo } from '../controllers/expenseController';
import { webhook, webhookFor, getLineSettings, saveLineSettings, testLineSettings, applyRichMenu, removeLineSettings, botInfo, getLandlordBinding, generateLandlordBindingCode, unbindLandlord, getTenantBindings } from '../controllers/lineController';
import { getCalendarEvents } from '../controllers/calendarController';
import { listSchedule, createEvent, updateEvent, deleteEvent } from '../controllers/scheduleController';
import { getCollectionWorkbench, getFinanceOverview } from '../controllers/collectionWorkbenchController';
import { terminateContract, toOpenEnded, bulkOpenEnded, getCredit, changeCredit, backfillPaid, addContractNote, deleteContractNote } from '../controllers/leaseController';
import { getROIAnalysis } from '../controllers/roiController';
import { exportTaxReport } from '../controllers/taxExportController';
import {
  getPayments, getUnmatchedPayments, matchPayment, getContractVirtualAccount,
  paymentWebhook, simulatePayment, getMatchSuggestions,
} from '../controllers/paymentController';
import { checkCompliance } from '../controllers/contractController';
import { analyzeMaintenanceRequest } from '../controllers/maintenanceController';
import { taxPrecheck, getDepositInterest, setDepositRate } from '../controllers/taxExportController';
import { assistantChat, getFinancialInsights, draftClauses } from '../controllers/aiController';
import {
  getHandovers, createHandover, updateHandover, sendHandoverForConfirmation,
  getHandoverByToken, confirmHandoverByToken, tenantHandovers, tenantConfirmHandover,
} from '../controllers/handoverController';
import {
  previewUtilitySplit, createUtilityBill, getUtilityBills, billUtilityToTenants,
} from '../controllers/utilityBillController';
import { getTenantCredit, getTenantsCreditOverview, getMyCredit } from '../controllers/creditController';
import { getRentComps, getUnitPricing } from '../controllers/rentCompsController';
import { tenantLogin, tenantAuthConfig } from '../controllers/tenantAuthController';
import {
  getTenantPayLink, getBankInfo, updateBankInfo, getPayPage, submitTransferReport,
  listTransferReports, confirmTransferReport, rejectTransferReport,
} from '../controllers/transferReportController';
import {
  getBankAccount, setBankAccount, removeBankAccount, autoBankAccount, getVaConfig, setVaConfig, removeVaConfig, previewStatement, sendStatement, sendAllStatements,
  previewImport, runImport,
} from '../controllers/billingController';
import {
  tenantMe, tenantContracts, tenantRentRecords, tenantPaymentInfo,
  tenantMaintenanceList, tenantCreateMaintenance,
} from '../controllers/tenantPortalController';

const router = Router();

// Auth
router.post('/auth/register', register);
router.post('/auth/login', login);
router.get('/auth/me', requireAuth, me);
router.put('/auth/me', requireAuth, updateMe);

// 帳號權限管理（僅管理員）
router.get('/users', requireAuth, requireAdmin, listUsers);
router.get('/users/modules', requireAuth, requireAdmin, listModules);
router.post('/users', requireAuth, requireAdmin, createUser);
router.put('/users/:id', requireAuth, requireAdmin, updateUser);
router.delete('/users/:id', requireAuth, requireAdmin, deleteUser);

// 資料管理（僅管理員）
router.get('/data/summary', requireAuth, requireAdmin, getDataSummary);
router.post('/data/wipe', requireAuth, requireAdmin, wipeAllData);

// Dashboard
router.get('/dashboard', requireAuth, getDashboard);
router.get('/dashboard/charts', requireAuth, getCharts);

// Properties
router.get('/properties', requireAuth, getProperties);
router.post('/properties', requireAuth, createProperty);
router.put('/properties/:id', requireAuth, updateProperty);
router.delete('/properties/:id', requireAuth, deleteProperty);

// Units
router.get('/properties/:propertyId/units', requireAuth, getUnits);
router.post('/properties/:propertyId/units', requireAuth, createUnit);
router.put('/units/:id', requireAuth, updateUnit);
router.post('/properties/:propertyId/units/batch', requireAuth, batchCreateUnits);
router.put('/properties/:propertyId/units/batch', requireAuth, batchUpdateUnits);
router.post('/units/:id/apply', requireAuth, applyUnitSettings);
router.post('/units/:id/equipment-photo', requireAuth, uploadEquipmentPhoto);
router.delete('/units/:id', requireAuth, deleteUnit);

// Tenants
router.get('/tenants', requireAuth, getTenants);
router.post('/tenants', requireAuth, createTenant);
router.put('/tenants/:id', requireAuth, updateTenant);
router.delete('/tenants/:id', requireAuth, deleteTenant);
router.post('/tenants/:id/line-code', requireAuth, generateTenantBindingCode);
router.get('/tenants/:id/pay-link', requireAuth, getTenantPayLink);
router.get('/tenants/:id/overview', requireAuth, tenantOverview);
router.get('/tenants/:id/report', requireAuth, exportTenantReport);

// ── 租客回報已轉帳 ──
router.get('/pay/:token', getPayPage); // 公開：憑租客專屬連結
router.post('/pay/:token/report', submitTransferReport);
router.post('/pay/:token/online', createOnlineOrder);
router.get('/pay/:token/online/:tradeNo', getOnlineOrder);
router.post('/payments/ecpay/notify/:userId', express.urlencoded({ extended: false }), ecpayNotify); // 綠界伺服器通知（CheckMacValue 驗證）
router.post('/payments/ecpay/info/:userId', express.urlencoded({ extended: false }), ecpayInfo);
router.get('/payment-gateway', requireAuth, getGateway);
router.put('/payment-gateway', requireAuth, saveGateway);
router.post('/payment-gateway/test', requireAuth, testGateway);
router.get('/online-orders', requireAuth, listOnlineOrders);
router.post('/online-orders/:id/sync', requireAuth, syncOnlineOrder);
router.get('/transfer-reports', requireAuth, listTransferReports);
router.post('/transfer-reports/:id/confirm', requireAuth, confirmTransferReport);
router.post('/transfer-reports/:id/reject', requireAuth, rejectTransferReport);
router.get('/settings/bank-info', requireAuth, getBankInfo);
router.put('/settings/bank-info', requireAuth, updateBankInfo);

// ── 合約虛擬帳號／帳單／匯入對帳單 ──
router.get('/contracts/:id/bank-account', requireAuth, getBankAccount);
router.put('/contracts/:id/bank-account', requireAuth, setBankAccount);
router.delete('/contracts/:id/bank-account', requireAuth, removeBankAccount);
router.post('/contracts/:id/bank-account/auto', requireAuth, autoBankAccount);
router.get('/settings/va-config/:bank', requireAuth, getVaConfig);
router.put('/settings/va-config/:bank', requireAuth, setVaConfig);
router.delete('/settings/va-config/:bank', requireAuth, removeVaConfig);
router.get('/contracts/:id/statement', requireAuth, previewStatement);
router.post('/contracts/:id/statement/send', requireAuth, sendStatement);
router.post('/statements/send-all', requireAuth, sendAllStatements);
router.post('/payments/import/preview', requireAuth, previewImport);
router.post('/payments/import', requireAuth, runImport);

// Contracts
router.get('/contracts', requireAuth, getContracts);
router.post('/contracts/batch', requireAuth, batchCreateContracts);
router.post('/contracts', requireAuth, createContract);
router.put('/contracts/:id', requireAuth, updateContract);
router.delete('/contracts/:id', requireAuth, deleteContract);
router.post('/contracts/:id/sign-invite', requireAuth, generateSignInvite);
router.get('/contracts/:id/signing', requireAuth, getSigning);
router.put('/expenses/:id/charge-to', requireAuth, setExpenseChargeTo);
router.get('/owners', requireAuth, getOwners);
router.post('/owners', requireAuth, createOwner);
router.put('/owners/:id', requireAuth, updateOwner);
router.delete('/owners/:id', requireAuth, deleteOwner);
router.get('/owners/:id/report', requireAuth, exportOwnerReport);
router.get('/owners/:id/ledger', requireAuth, exportOwnerLedger);
router.get('/owner-statements', requireAuth, getStatements);
router.get('/owner-statements/trend', requireAuth, statementTrend);
router.get('/owner-statements/payouts', requireAuth, exportPayouts);
router.post('/owner-statements/generate', requireAuth, generateStatements);
router.put('/owner-statements/:id', requireAuth, updateStatement);
router.delete('/owner-statements/:id', requireAuth, deleteStatement);
router.get('/tasks', requireAuth, listTasks);
router.get('/tasks/board', requireAuth, taskBoard);
router.get('/tasks/people', requireAuth, taskPeople);
router.post('/tasks', requireAuth, createTask);
router.put('/tasks/:id', requireAuth, updateTask);
router.post('/tasks/:id/complete', requireAuth, completeTask);
router.post('/tasks/:id/reopen', requireAuth, reopenTask);
router.delete('/tasks/:id', requireAuth, deleteTask);
router.post('/contracts/:id/co-signers/:signerId/reset', requireAuth, resetCoSigner);
router.post('/contracts/:id/renew', requireAuth, renewContractApi);
router.post('/contracts/:id/terminate', requireAuth, terminateContract);
router.post('/contracts/:id/open-ended', requireAuth, toOpenEnded);
router.post('/contracts-open-ended', requireAuth, bulkOpenEnded);
router.get('/contracts/:id/credit', requireAuth, getCredit);
router.post('/contracts/:id/credit', requireAuth, changeCredit);
router.post('/contracts/:id/notes', requireAuth, addContractNote);
router.delete('/contracts/:id/notes/:noteId', requireAuth, deleteContractNote);
router.post('/rent-records/backfill', requireAuth, backfillPaid);
router.post('/contracts/:id/decline-renewal', requireAuth, declineRenewalApi);
router.post('/contracts/:id/compliance-check', requireAuth, checkCompliance);

// Handover（點交相冊）
router.get('/contracts/:contractId/handovers', requireAuth, getHandovers);
router.post('/contracts/:contractId/handovers', requireAuth, createHandover);
router.put('/handovers/:id', requireAuth, updateHandover);
router.post('/handovers/:id/send', requireAuth, sendHandoverForConfirmation);
// Public handover confirmation (no auth)
router.get('/handovers/confirm/:token', getHandoverByToken);
router.post('/handovers/confirm/:token', confirmHandoverByToken);
// Public signing endpoints (no auth)
router.get('/contracts/sign/:token', getContractByToken);
router.post('/contracts/sign/:token', signContractByToken);

// Deposit Refund
router.get('/contracts/:contractId/deposit-refund', requireAuth, getDepositRefund);
router.post('/contracts/:contractId/deposit-refund', requireAuth, upsertDepositRefund);
router.put('/contracts/:contractId/deposit-refund/confirm', requireAuth, confirmRefund);
router.post('/contracts/:contractId/deposit-refund/notify', requireAuth, notifyTenantRefund);

// Reminder Settings
router.get('/settings/reminder', requireAuth, getReminderSettings);
router.put('/settings/reminder', requireAuth, updateReminderSettings);
router.post('/settings/reminder/trigger', requireAuth, triggerReminders);

// Rent Records
router.get('/rent-records', requireAuth, getRentRecords);
router.post('/rent-records', requireAuth, createRentRecord);
router.put('/rent-records/:id', requireAuth, updateRentRecord);
router.delete('/rent-records/:id', requireAuth, deleteRentRecord);
router.put('/rent-records/:id/confirm', requireAuth, confirmPayment);
router.post('/rent-records/mark-overdue', requireAuth, markOverdue);
router.post('/rent-records/:id/remind', requireAuth, sendReminder);

// 收租鈴聲 / 房租與電費統計
router.get('/rent-alerts/today', requireAuth, getTodayRentAlerts);
router.get('/stats/rent-electricity', requireAuth, getRentUtilityStats);
router.get('/dorm-records', requireAuth, getDormRecords);

// Maintenance
router.get('/maintenance', requireAuth, getMaintenanceRequests);
router.post('/maintenance', requireAuth, createMaintenanceRequest);
router.put('/maintenance/:id', requireAuth, updateMaintenanceRequest);
router.delete('/maintenance/:id', requireAuth, deleteMaintenanceRequest);
router.post('/maintenance/:id/analyze', requireAuth, analyzeMaintenanceRequest);

// Expenses
router.get('/expenses', requireAuth, getExpenses);
router.post('/expenses', requireAuth, createExpense);
router.put('/expenses/:id/confirm', requireAuth, confirmExpense);
router.delete('/expenses/:id', requireAuth, deleteExpense);
router.put('/expenses/:id', requireAuth, updateExpense);
router.get('/expenses/trend', requireAuth, getExpenseTrend);

// Calendar
router.get('/calendar', requireAuth, getCalendarEvents);
router.get('/calendar/schedule', requireAuth, listSchedule);
router.post('/calendar/events', requireAuth, createEvent);
router.put('/calendar/events/:id', requireAuth, updateEvent);
router.delete('/calendar/events/:id', requireAuth, deleteEvent);

// Finance
router.get('/collection-workbench', requireAuth, getCollectionWorkbench);
router.get('/finance-overview', requireAuth, getFinanceOverview);
router.get('/roi', requireAuth, getROIAnalysis);
router.get('/tax-export', requireAuth, exportTaxReport);
router.get('/tax-export/precheck', requireAuth, taxPrecheck);
router.get('/tax-export/deposit-interest', requireAuth, getDepositInterest);
router.put('/tax-export/deposit-rate', requireAuth, setDepositRate);

// Utility bills（水電費分攤）
router.get('/utility-bills', requireAuth, getUtilityBills);
router.post('/utility-bills/preview', requireAuth, previewUtilitySplit);
router.post('/utility-bills', requireAuth, createUtilityBill);
router.post('/utility-bills/:id/bill', requireAuth, billUtilityToTenants);
router.put('/utility-bills/:id', requireAuth, updateUtilityBill);
router.delete('/utility-bills/:id', requireAuth, deleteUtilityBill);

// Rent comps（在地租金行情）
router.get('/rent-comps', requireAuth, getRentComps);
router.get('/units/:unitId/pricing', requireAuth, getUnitPricing);

// Tenant credit（租客信用分）
router.get('/tenant-credit', requireAuth, getTenantsCreditOverview);
router.get('/tenants/:id/credit', requireAuth, getTenantCredit);

// AI（房東助理 / 財務洞察 / 合約條款草擬）
router.post('/ai/assistant', requireAuth, assistantChat);
router.get('/ai/insights', requireAuth, getFinancialInsights);
router.post('/ai/draft-clauses', requireAuth, draftClauses);

// 房務檔案 ＋ 訊息中心（LINE 發給租客）
router.get('/property-files', requireAuth, listPropertyFiles);
router.post('/property-files', requireAuth, uploadPropertyFile);
router.put('/property-files/:id', requireAuth, updatePropertyFile);
router.delete('/property-files/:id', requireAuth, deletePropertyFile);
router.get('/messages/recipients', requireAuth, listRecipients);
router.get('/messages', requireAuth, listMessages);
router.get('/messages/unread', requireAuth, unreadCount);
router.post('/messages/read', requireAuth, markRead);
router.post('/messages', requireAuth, sendMessages);

// Listings (vacant units)
router.get('/listings/vacant', requireAuth, getVacantUnits);
router.post('/listings/units/:unitId', requireAuth, addListing);
router.get('/listings/units/:unitId/kit', requireAuth, getListingKit);
router.put('/listings/units/:unitId/kit', requireAuth, saveListingKit);
router.post('/listings/units/:unitId/photos', requireAuth, addListingPhoto);
router.delete('/listings/units/:unitId/photos', requireAuth, removeListingPhoto);
router.put('/listings/:id', requireAuth, updateListing);
router.delete('/listings/:id', requireAuth, deleteListing);

// Payments / 金流自動對帳
router.get('/payments', requireAuth, getPayments);
router.get('/payments/unmatched', requireAuth, getUnmatchedPayments);
router.get('/payments/:id/suggestions', requireAuth, getMatchSuggestions);
router.post('/payments/:id/match', requireAuth, matchPayment);
router.delete('/payments/:id', requireAuth, deletePayment);
router.post('/payments/simulate', requireAuth, simulatePayment);
router.get('/contracts/:contractId/virtual-account', requireAuth, getContractVirtualAccount);
// Webhook（對外，無 JWT）
router.post('/payments/webhook/:provider', paymentWebhook);

// 租約書內容編輯與傳送
router.get('/contracts/:id/document', requireAuth, getContractDocument);
router.put('/contracts/:id/document', requireAuth, updateContractDocument);
router.post('/contracts/:id/document/reset', requireAuth, resetContractDocument);
router.post('/contracts/:id/document/preview', requireAuth, previewDocument);
router.post('/contracts/:id/document/send', requireAuth, sendContractDocument);
router.get('/contract-templates', requireAuth, getTemplates);
router.post('/contract-templates/word', requireAuth, parseWordTemplate);
router.post('/contract-templates', requireAuth, createTemplate);
router.delete('/contract-templates/:templateId', requireAuth, deleteTemplate);
router.put('/contract-templates/:templateId', requireAuth, updateContractTemplate);
router.get('/contracts/sign/:token/document', getDocumentByToken);

// 預付電表（儲值制電費）
router.get('/prepaid', requireAuth, getPrepaidOverview);
router.get('/prepaid/candidates', requireAuth, getPrepaidCandidates);
router.post('/prepaid/check', requireAuth, triggerPrepaidCheck);
router.put('/prepaid/:unitId/config', requireAuth, updatePrepaidConfig);
router.get('/prepaid/:unitId/records', requireAuth, getPrepaidRecords);
router.post('/prepaid/:unitId/topup', requireAuth, postTopUp);
router.post('/prepaid/:unitId/usage', requireAuth, postUsage);
router.post('/prepaid/:unitId/adjust', requireAuth, postAdjust);
router.put('/prepaid-records/:id', requireAuth, updatePrepaidRecord);
router.delete('/prepaid-records/:id', requireAuth, deletePrepaidRecord);

// 通知排程規則（每種通知各自的執行時間與參數）
router.get('/notification-rules', requireAuth, getNotificationRules);
router.put('/notification-rules/:kind', requireAuth, updateNotificationRule);
router.post('/notification-rules/:kind/trigger', requireAuth, triggerNotificationRule);

// LINE
router.post('/line/webhook', webhook);
router.post('/line/webhook/:key', webhookFor);
router.get('/settings/line', requireAuth, getLineSettings);
router.put('/settings/line', requireAuth, saveLineSettings);
router.post('/settings/line/test', requireAuth, testLineSettings);
router.post('/settings/line/rich-menu', requireAuth, applyRichMenu);
router.get('/settings/automation', requireAuth, getAutomationSettings);
router.put('/settings/automation', requireAuth, saveAutomationSettings);
router.post('/settings/automation/preview', requireAuth, previewReport);
router.get('/meter-readings', requireAuth, listMeterReadings);
router.post('/meter-readings', requireAuth, createMeterReading);
router.put('/meter-readings/:id', requireAuth, updateMeterReading);
router.post('/meter-readings/:id/confirm', requireAuth, confirmMeterReading);
router.post('/meter-readings/:id/reject', requireAuth, rejectMeterReading);
router.get('/receipts/:id', getReceipt); // 公開：憑簽章
router.get('/einvoice-proof/:id', einv.publicProof); // 公開：憑簽章

// 包裹代收
router.get('/parcels', requireAuth, parcel.listParcels);
router.post('/parcels', requireAuth, parcel.createParcel);
router.put('/parcels/:id', requireAuth, parcel.updateParcel);
router.post('/parcels/:id/pickup', requireAuth, parcel.pickupParcel);
router.post('/parcels/:id/return', requireAuth, parcel.returnParcel);
router.post('/parcels/:id/undo', requireAuth, parcel.undoParcel);
router.post('/parcels/:id/notify', requireAuth, parcel.notifyParcel);
router.delete('/parcels/:id', requireAuth, parcel.deleteParcel);

// Excel 匯入（租約名冊、收款紀錄）
router.get('/import/fields', requireAuth, importFields);
router.get('/import/template', requireAuth, importTemplate);
router.post('/import/parse', requireAuth, parseImport);
router.post('/import/preview', requireAuth, previewDataImport);
router.post('/import/run', requireAuth, runDataImport);

// 電子發票（平台金鑰只有管理員能改）
router.get('/einvoice-config', requireAuth, einv.getConfig);
router.put('/einvoice-config', requireAuth, requireAdmin, einv.saveConfig);
router.post('/einvoice-config/test', requireAuth, requireAdmin, einv.testConfig);
router.post('/einvoice-config/mode', requireAuth, requireAdmin, einv.setMode);
router.post('/einvoice-config/auto', requireAuth, requireAdmin, einv.setAuto);
router.get('/einvoices/pending', requireAuth, einv.pending);
router.get('/einvoices/export', requireAuth, einv.exportList);
router.get('/einvoices', requireAuth, einv.list);
router.post('/einvoices', requireAuth, einv.issue);
router.post('/einvoices/paper', requireAuth, einv.paper);
router.post('/einvoices/allowances/:aid/void', requireAuth, einv.voidAllowance);
router.get('/einvoices/:id', requireAuth, einv.getOne);
router.post('/einvoices/:id/void', requireAuth, einv.voidOne);
router.post('/einvoices/:id/allowances', requireAuth, einv.allowance);
router.post('/einvoices/:id/refresh', requireAuth, einv.refresh);
router.post('/einvoices/:id/retry', requireAuth, einv.retry);
router.post('/einvoices/:id/send', requireAuth, einv.send);
router.delete('/einvoices/:id', requireAuth, einv.discard);
router.delete('/settings/line', requireAuth, removeLineSettings);
router.get('/line/bot-info', requireAuth, botInfo);
router.get('/line/binding', requireAuth, getLandlordBinding);
router.post('/line/binding/generate', requireAuth, generateLandlordBindingCode);
router.delete('/line/binding', requireAuth, unbindLandlord);
router.get('/line/tenants', requireAuth, getTenantBindings);

// ── 租客端 Portal（獨立 JWT，kind=tenant）──────────────────────────
router.get('/tenant/auth/config', tenantAuthConfig);
router.post('/tenant/auth/login', tenantLogin);
router.get('/tenant/me', requireTenant, tenantMe);
router.get('/tenant/contracts', requireTenant, tenantContracts);
router.get('/tenant/rent-records', requireTenant, tenantRentRecords);
router.get('/tenant/payment-info', requireTenant, tenantPaymentInfo);
router.get('/tenant/maintenance', requireTenant, tenantMaintenanceList);
router.post('/tenant/maintenance', requireTenant, tenantCreateMaintenance);
router.get('/tenant/handovers', requireTenant, tenantHandovers);
router.post('/tenant/handovers/:id/confirm', requireTenant, tenantConfirmHandover);
router.get('/tenant/credit', requireTenant, getMyCredit);

export default router;
