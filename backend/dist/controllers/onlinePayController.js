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
exports.METHOD_LABEL = void 0;
exports.getGateway = getGateway;
exports.saveGateway = saveGateway;
exports.testGateway = testGateway;
exports.onlineInfo = onlineInfo;
exports.createOnlineOrder = createOnlineOrder;
exports.getOnlineOrder = getOnlineOrder;
exports.ecpayNotify = ecpayNotify;
exports.ecpayInfo = ecpayInfo;
exports.markPaid = markPaid;
exports.listOnlineOrders = listOnlineOrders;
exports.syncOnlineOrder = syncOnlineOrder;
const app_1 = require("../app");
const config_1 = require("../config");
const secretBox_1 = require("../services/secretBox");
const ecpayService_1 = require("../services/ecpayService");
const transferReportController_1 = require("./transferReportController");
const rentService_1 = require("../services/rentService");
const propertyScope_1 = require("../middleware/propertyScope");
const METHODS = ['CREDIT', 'ATM', 'CVS'];
exports.METHOD_LABEL = { CREDIT: '信用卡', ATM: 'ATM 轉帳', CVS: '超商代碼' };
const fmt = (n) => `NT$${n.toLocaleString()}`;
async function loadConfig(userId) {
    const cfg = await app_1.prisma.paymentGatewayConfig.findUnique({ where: { userId } });
    if (!cfg)
        return null;
    let creds = null;
    if (cfg.merchantId && cfg.credentials) {
        try {
            const j = JSON.parse((0, secretBox_1.open)(cfg.credentials) ?? 'null');
            if (j?.hashKey && j?.hashIV)
                creds = { merchantId: cfg.merchantId, hashKey: j.hashKey, hashIV: j.hashIV };
        }
        catch { /* 金鑰壞掉當作沒設定 */ }
    }
    const methods = (Array.isArray(cfg.methods) ? cfg.methods : []).filter((m) => METHODS.includes(m));
    return { cfg, creds, methods, mode: (cfg.mode === 'LIVE' ? 'LIVE' : 'TEST') };
}
// ── 房東：設定 ─────────────────────────────────────────────────
async function getGateway(req, res) {
    const c = await loadConfig(req.userId);
    const base = `${config_1.config.appUrl}/api/payments/ecpay`;
    res.json({
        provider: 'ECPAY', mode: c?.mode ?? 'TEST', merchantId: c?.cfg.merchantId ?? '',
        hashKey: c?.creds ? (0, secretBox_1.mask)(c.creds.hashKey) : '', hashIV: c?.creds ? (0, secretBox_1.mask)(c.creds.hashIV) : '', hasCreds: !!c?.creds,
        enabled: c?.cfg.enabled ?? false, methods: c?.methods ?? ['CREDIT', 'ATM'], prepaidTopup: c?.cfg.prepaidTopup ?? false,
        testOk: c?.cfg.testOk ?? null, testedAt: c?.cfg.testedAt ?? null, testMessage: c?.cfg.testMessage ?? null,
        notifyUrl: `${base}/notify/${req.userId}`,
    });
}
async function saveGateway(req, res) {
    const b = req.body ?? {};
    const cur = await loadConfig(req.userId);
    const mode = b.mode === undefined ? (cur?.mode ?? 'TEST') : b.mode === 'LIVE' ? 'LIVE' : 'TEST';
    const merchantId = String(b.merchantId ?? cur?.cfg.merchantId ?? '').trim();
    if (merchantId && !/^\d{6,10}$/.test(merchantId)) {
        res.status(400).json({ error: '特店編號是 7 位數字左右，請到綠界廠商後台確認' });
        return;
    }
    const hashKey = String(b.hashKey ?? '').trim(), hashIV = String(b.hashIV ?? '').trim();
    if ((hashKey && !/^[A-Za-z0-9]{8,32}$/.test(hashKey)) || (hashIV && !/^[A-Za-z0-9]{8,32}$/.test(hashIV))) {
        res.status(400).json({ error: 'HashKey／HashIV 格式不正確（英數字）' });
        return;
    }
    if ((hashKey && !hashIV && !cur?.creds) || (!hashKey && hashIV && !cur?.creds)) {
        res.status(400).json({ error: 'HashKey 和 HashIV 要一起填' });
        return;
    }
    const methods = Array.isArray(b.methods) ? [...new Set(b.methods.filter((m) => METHODS.includes(m)))] : cur?.methods ?? ["CREDIT", "ATM"];
    if (!methods.length) {
        res.status(400).json({ error: '至少開放一種付款方式' });
        return;
    }
    const newCreds = hashKey || hashIV ? { hashKey: hashKey || cur.creds.hashKey, hashIV: hashIV || cur.creds.hashIV } : null;
    const hasCreds = !!(newCreds || cur?.creds) && !!merchantId;
    const enabled = b.enabled === undefined ? (cur?.cfg.enabled ?? false) : b.enabled === true;
    if (enabled && !hasCreds) {
        res.status(400).json({ error: '請先填特店編號、HashKey、HashIV' });
        return;
    }
    const changedKeys = !!newCreds || merchantId !== (cur?.cfg.merchantId ?? '') || mode !== (cur?.mode ?? 'TEST');
    const data = {
        mode, merchantId: merchantId || null, enabled, methods, prepaidTopup: b.prepaidTopup === undefined ? (cur?.cfg.prepaidTopup ?? false) : b.prepaidTopup === true,
        ...(newCreds ? { credentials: (0, secretBox_1.seal)(JSON.stringify(newCreds)) } : {}),
        ...(changedKeys ? { testOk: null, testedAt: null, testMessage: null } : {}),
    };
    await app_1.prisma.paymentGatewayConfig.upsert({ where: { userId: req.userId }, create: { userId: req.userId, ...data }, update: data });
    return getGateway(req, res);
}
async function testGateway(req, res) {
    const c = await loadConfig(req.userId);
    if (!c?.creds) {
        res.status(400).json({ error: '請先儲存特店編號、HashKey、HashIV' });
        return;
    }
    const r = await (0, ecpayService_1.testCredentials)(c.creds, c.mode);
    await app_1.prisma.paymentGatewayConfig.update({ where: { userId: req.userId }, data: { testOk: r.ok, testedAt: new Date(), testMessage: r.message } });
    res.json(r);
}
// ── 房客：付款連結頁 ──────────────────────────────────────────
/** 付款頁要顯示的線上繳費選項（沒開就回 null） */
async function onlineInfo(userId, tenantId) {
    const c = await loadConfig(userId);
    if (!c?.cfg.enabled || !c.creds)
        return null;
    let prepaid = [];
    if (c.cfg.prepaidTopup) {
        const cs = await app_1.prisma.contract.findMany({ where: { tenantId, status: 'ACTIVE', unit: { prepaidEnabled: true } }, include: { unit: { include: { property: true } } } });
        prepaid = cs.map((x) => ({ unitId: x.unitId, room: `${x.unit.property.name} ${x.unit.unitNumber}`, balance: Number(x.unit.prepaidBalance) }));
    }
    return { methods: c.methods, test: c.mode === 'TEST', prepaid };
}
async function createOnlineOrder(req, res) {
    const tenant = await app_1.prisma.tenant.findUnique({ where: { payToken: req.params.token } });
    if (!tenant) {
        res.status(404).json({ error: '連結無效，請向管理員索取新的付款連結' });
        return;
    }
    const c = await loadConfig(tenant.userId);
    if (!c?.cfg.enabled || !c.creds) {
        res.status(400).json({ error: '管理員還沒開放線上繳費' });
        return;
    }
    const method = String(req.body?.method ?? '');
    if (!c.methods.includes(method)) {
        res.status(400).json({ error: '這個付款方式沒有開放' });
        return;
    }
    const recent = await app_1.prisma.onlineOrder.count({ where: { tenantId: tenant.id, createdAt: { gt: new Date(Date.now() - 3600000) } } });
    if (recent >= 15) {
        res.status(429).json({ error: '操作太頻繁，請稍後再試' });
        return;
    }
    const purpose = req.body?.purpose === 'PREPAID' ? 'PREPAID' : 'RENT';
    let amount = 0, itemName = '', contractId = null, unitId = null, rentRecordIds = [];
    if (purpose === 'RENT') {
        const ids = Array.isArray(req.body?.rentRecordIds) ? req.body.rentRecordIds.map(String) : [];
        if (!ids.length) {
            res.status(400).json({ error: '請選擇要繳的帳單' });
            return;
        }
        const { outstanding } = await (0, transferReportController_1.outstandingAll)(tenant.id);
        const chosen = outstanding.filter((r) => ids.includes(r.id));
        if (chosen.length !== new Set(ids).size) {
            res.status(400).json({ error: '帳單已經繳過或不存在，請重新整理' });
            return;
        }
        amount = Math.round(chosen.reduce((s, r) => s + Number(r.amount) - Number(r.paidAmount ?? 0), 0));
        rentRecordIds = chosen.map((r) => r.id);
        contractId = chosen[0].contractId;
        const ct = await app_1.prisma.contract.findUnique({ where: { id: contractId }, select: { unitId: true } });
        unitId = ct?.unitId ?? null;
        itemName = chosen.map((r) => `${r.room} ${r.year}/${String(r.month).padStart(2, '0')} 租金 ${Math.round(Number(r.amount) - Number(r.paidAmount ?? 0))} 元`).join('#');
    }
    else {
        if (!c.cfg.prepaidTopup) {
            res.status(400).json({ error: '管理員沒有開放線上儲值電費' });
            return;
        }
        unitId = String(req.body?.unitId ?? '');
        const ct = await app_1.prisma.contract.findFirst({ where: { tenantId: tenant.id, status: 'ACTIVE', unitId, unit: { prepaidEnabled: true } }, include: { unit: { include: { property: true } } } });
        if (!ct) {
            res.status(400).json({ error: '這間房沒有預付電表' });
            return;
        }
        amount = Math.round(Number(req.body?.amount));
        if (!Number.isInteger(amount) || amount < 100 || amount > 20000) {
            res.status(400).json({ error: '儲值金額請填 100～20,000 元' });
            return;
        }
        contractId = ct.id;
        itemName = `${ct.unit.property.name} ${ct.unit.unitNumber} 預付電費儲值 ${amount} 元`;
    }
    if (amount < 1) {
        res.status(400).json({ error: '金額不正確' });
        return;
    }
    if (method === 'CVS' && (amount < 33 || amount > 20000)) {
        res.status(400).json({ error: '超商代碼繳費金額限 33～20,000 元，請改用信用卡或 ATM' });
        return;
    }
    if (method === 'ATM' && amount > 49999) {
        res.status(400).json({ error: 'ATM 單筆上限 49,999 元，請分次繳或改用信用卡' });
        return;
    }
    const tradeNo = (0, ecpayService_1.newTradeNo)();
    await app_1.prisma.onlineOrder.create({
        data: { userId: tenant.userId, tenantId: tenant.id, contractId, unitId, purpose, rentRecordIds, amount, method, mode: c.mode, merchantTradeNo: tradeNo },
    });
    const api = `${config_1.config.appUrl}/api/payments/ecpay`;
    const form = (0, ecpayService_1.buildCheckout)(c.creds, c.mode, {
        tradeNo, amount, method, itemName,
        desc: purpose === 'RENT' ? '房租' : '預付電費儲值',
        returnUrl: `${api}/notify/${tenant.userId}`,
        infoUrl: `${api}/info/${tenant.userId}`,
        backUrl: `${config_1.config.appUrl}/pay/${req.params.token}?order=${tradeNo}`,
    });
    res.json({ tradeNo, amount, ...form });
}
async function getOnlineOrder(req, res) {
    const tenant = await app_1.prisma.tenant.findUnique({ where: { payToken: req.params.token } });
    if (!tenant) {
        res.status(404).json({ error: '連結無效' });
        return;
    }
    let o = await app_1.prisma.onlineOrder.findFirst({ where: { merchantTradeNo: req.params.tradeNo, tenantId: tenant.id } });
    if (!o) {
        res.status(404).json({ error: '找不到這筆付款' });
        return;
    }
    // 通知可能還沒到（或被擋），房客回來查的時候主動跟綠界對一次
    if ((o.status === 'CREATED' || o.status === 'WAITING') && Date.now() - o.updatedAt.getTime() > 8000 && Date.now() - o.createdAt.getTime() < 7 * 86400000) {
        await syncWithEcpay(o.id).catch((e) => console.error('[ecpay] sync', e?.message ?? e));
        o = (await app_1.prisma.onlineOrder.findUnique({ where: { id: o.id } }));
    }
    res.json({
        tradeNo: o.merchantTradeNo, status: o.status, amount: o.amount, method: o.method, purpose: o.purpose,
        bankCode: o.bankCode, vAccount: o.vAccount, paymentNo: o.paymentNo, expireAt: o.expireAt, paidAt: o.paidAt, message: o.message,
    });
}
async function syncWithEcpay(orderId) {
    const o = await app_1.prisma.onlineOrder.findUniqueOrThrow({ where: { id: orderId } });
    const c = await loadConfig(o.userId);
    if (!c?.creds)
        return;
    await app_1.prisma.onlineOrder.update({ where: { id: o.id }, data: { updatedAt: new Date() } });
    const q = await (0, ecpayService_1.queryTrade)(c.creds, (o.mode === 'LIVE' ? 'LIVE' : 'TEST'), o.merchantTradeNo);
    if (!(0, ecpayService_1.verifyMac)(q, c.creds.hashKey, c.creds.hashIV))
        return;
    if (q.TradeStatus === '1' && Number(q.TradeAmt) === o.amount)
        await markPaid(o.id, { tradeNo: q.TradeNo, paidAt: q.PaymentDate, raw: q });
}
// ── 綠界伺服器通知（公開，靠 CheckMacValue 驗證）────────────────
async function verifiedBody(req) {
    const body = Object.fromEntries(Object.entries(req.body ?? {}).map(([k, v]) => [k, String(v)]));
    const c = await loadConfig(req.params.userId);
    if (!c?.creds || !body.CheckMacValue || !(0, ecpayService_1.verifyMac)(body, c.creds.hashKey, c.creds.hashIV) || body.MerchantID !== c.creds.merchantId)
        return null;
    const order = await app_1.prisma.onlineOrder.findFirst({ where: { merchantTradeNo: body.MerchantTradeNo, userId: req.params.userId } });
    return order ? { body, order } : null;
}
/** ReturnURL：付款結果 */
async function ecpayNotify(req, res) {
    const v = await verifiedBody(req);
    if (!v) {
        res.status(400).type('text').send('0|CheckMacValue error');
        return;
    }
    const { body, order } = v;
    if (body.RtnCode === '1') {
        // 正式環境不接受廠商後台的「模擬付款」
        if (body.SimulatePaid === '1' && order.mode === 'LIVE') {
            res.type('text').send('1|OK');
            return;
        }
        if (Number(body.TradeAmt) !== order.amount) {
            await app_1.prisma.onlineOrder.update({ where: { id: order.id }, data: { message: `金額不符：綠界 ${body.TradeAmt}，訂單 ${order.amount}`, raw: body } });
            res.type('text').send('1|OK');
            return;
        }
        await markPaid(order.id, { tradeNo: body.TradeNo, paidAt: body.PaymentDate, raw: body, simulated: body.SimulatePaid === '1' });
    }
    else if (order.status !== 'PAID') {
        await app_1.prisma.onlineOrder.update({ where: { id: order.id }, data: { status: 'FAILED', message: body.RtnMsg?.slice(0, 200) ?? null, raw: body } });
    }
    res.type('text').send('1|OK');
}
/** PaymentInfoURL：ATM 虛擬帳號／超商代碼取號結果 */
async function ecpayInfo(req, res) {
    const v = await verifiedBody(req);
    if (!v) {
        res.status(400).type('text').send('0|CheckMacValue error');
        return;
    }
    const { body, order } = v;
    const okCode = body.RtnCode === '2' || body.RtnCode === '10100073';
    if (order.status === 'CREATED' || order.status === 'WAITING') {
        const exp = body.ExpireDate ? new Date(`${body.ExpireDate.replace(/\//g, '-').replace(' ', 'T')}${body.ExpireDate.length <= 10 ? 'T23:59:59' : ''}+08:00`) : null;
        await app_1.prisma.onlineOrder.update({
            where: { id: order.id },
            data: okCode
                ? { status: 'WAITING', tradeNo: body.TradeNo || null, bankCode: body.BankCode || null, vAccount: body.vAccount || null, paymentNo: body.PaymentNo || null, expireAt: exp && !isNaN(exp.getTime()) ? exp : null, raw: body }
                : { status: 'FAILED', message: body.RtnMsg?.slice(0, 200) ?? '取號失敗', raw: body },
        });
    }
    res.type('text').send('1|OK');
}
/** 付款成功：只會入帳一次（條件式更新），再依用途沖帳單或儲值 */
async function markPaid(orderId, p) {
    const paidAt = p.paidAt ? new Date(`${p.paidAt.replace(/\//g, '-').replace(' ', 'T')}+08:00`) : new Date();
    const when = isNaN(paidAt.getTime()) ? new Date() : paidAt;
    const won = await app_1.prisma.onlineOrder.updateMany({
        where: { id: orderId, status: { in: ['CREATED', 'WAITING', 'FAILED', 'EXPIRED'] } },
        data: { status: 'PAID', tradeNo: p.tradeNo ?? undefined, paidAt: when, raw: (p.raw ?? undefined), message: p.simulated ? '測試環境模擬付款' : null },
    });
    if (!won.count)
        return false;
    const o = await app_1.prisma.onlineOrder.findUniqueOrThrow({ where: { id: orderId } });
    const tenant = await app_1.prisma.tenant.findUnique({ where: { id: o.tenantId } });
    const label = exports.METHOD_LABEL[o.method] ?? o.method;
    let summary = '';
    if (o.purpose === 'PREPAID' && o.unitId) {
        const { topUp } = await Promise.resolve().then(() => __importStar(require('../services/prepaidService')));
        const bal = await topUp(o.unitId, o.amount, `線上儲值（${label}，綠界 ${o.tradeNo ?? o.merchantTradeNo}）`);
        summary = `預付電費儲值 ${fmt(o.amount)}，餘額 ${fmt(bal)}`;
    }
    else {
        const ids = (Array.isArray(o.rentRecordIds) ? o.rentRecordIds : []);
        const recs = await app_1.prisma.rentRecord.findMany({ where: { id: { in: ids }, contract: { tenantId: o.tenantId } }, orderBy: [{ dueDate: 'asc' }] });
        let left = o.amount;
        const touched = [];
        await app_1.prisma.$transaction(async (tx) => {
            for (const [i, r] of recs.entries()) {
                const remaining = Math.max(0, Number(r.amount) - Number(r.paidAmount ?? 0));
                const take = Math.min(remaining, left);
                if (take <= 0)
                    continue;
                left -= take;
                const paid = Number(r.paidAmount ?? 0) + take;
                await tx.rentRecord.update({ where: { id: r.id }, data: { paidAmount: paid, paidDate: when, status: paid >= Number(r.amount) ? 'PAID' : 'PARTIAL', paymentMethod: `ONLINE_${o.method}` } });
                await tx.payment.create({
                    data: {
                        userId: o.userId, contractId: r.contractId, rentRecordId: r.id, amount: take, paidAt: when, provider: 'ECPAY',
                        providerTxnId: `ECPAY-${o.merchantTradeNo}-${i}`, status: 'MATCHED', reconciledAt: new Date(), payerName: tenant?.name ?? null,
                        note: `線上繳費（${label}）`, rawPayload: (p.raw ?? null),
                    },
                });
                touched.push({ id: r.id, take });
            }
            // 帳單在付款期間被別的方式繳掉了 → 多的錢記成預繳餘額，下期自動抵
            if (left > 0 && o.contractId)
                await (0, rentService_1.addCredit)(tx, o.contractId, left, 'ONLINE', `線上繳費多收（綠界 ${o.merchantTradeNo}）`);
        });
        const { sendRentReceipt } = await Promise.resolve().then(() => __importStar(require('../services/receiptService')));
        const { settleOverpayment } = await Promise.resolve().then(() => __importStar(require('../services/rentService')));
        for (const t of touched) {
            await sendRentReceipt(t.id, t.take, when).catch(() => false);
            await settleOverpayment(t.id).catch(() => 0);
        }
        summary = `繳租 ${fmt(o.amount)}（${touched.length} 筆帳單${left > 0 ? `，多的 ${fmt(left)} 轉預繳餘額` : ''}）`;
    }
    const { isOn } = await Promise.resolve().then(() => __importStar(require('../services/automation')));
    if (await isOn(o.userId, 'onlinePaid')) {
        const { sendLandlordMessage } = await Promise.resolve().then(() => __importStar(require('../services/lineService')));
        await sendLandlordMessage(o.userId, `💳 線上繳費成功\n\n${tenant?.name ?? ''}：${summary}\n付款方式：${label}${o.mode === 'TEST' ? '（測試環境）' : ''}\n已自動入帳。\n${config_1.config.appUrl}/finance/online`).catch(() => false);
    }
    return true;
}
// ── 房東：線上繳費紀錄 ────────────────────────────────────────
async function listOnlineOrders(req, res) {
    const days = Math.min(366, Math.max(7, Number(req.query.days) || 90));
    const since = new Date(Date.now() - days * 86400000);
    const scope = (0, propertyScope_1.currentScope)();
    let unitFilter = {};
    if (scope) {
        const units = await app_1.prisma.unit.findMany({ where: { propertyId: { in: scope.propertyIds } }, select: { id: true } });
        unitFilter = { unitId: { in: units.map((u) => u.id) } };
    }
    // 沒付款就離開的訂單：建立超過一天、或 ATM／超商過了繳費期限，標成過期
    await app_1.prisma.onlineOrder.updateMany({ where: { userId: req.userId, OR: [{ status: 'CREATED', createdAt: { lt: new Date(Date.now() - 86400000) } }, { status: 'WAITING', expireAt: { lt: new Date() } }] }, data: { status: 'EXPIRED' } });
    const orders = await app_1.prisma.onlineOrder.findMany({ where: { userId: req.userId, createdAt: { gte: since }, ...unitFilter }, orderBy: { createdAt: 'desc' }, take: 1000 });
    const tenants = await app_1.prisma.tenant.findMany({ where: { id: { in: [...new Set(orders.map((o) => o.tenantId))] } }, select: { id: true, name: true } });
    const units = await app_1.prisma.unit.findMany({ where: { id: { in: [...new Set(orders.map((o) => o.unitId).filter((x) => !!x))] } }, include: { property: { select: { name: true } } } });
    const tName = new Map(tenants.map((t) => [t.id, t.name]));
    const uName = new Map(units.map((u) => [u.id, `${u.property.name} ${u.unitNumber}`]));
    const paid = orders.filter((o) => o.status === 'PAID');
    const byMethod = ['CREDIT', 'ATM', 'CVS'].map((m) => ({ name: exports.METHOD_LABEL[m], value: paid.filter((o) => o.method === m).reduce((s, o) => s + o.amount, 0), count: paid.filter((o) => o.method === m).length }));
    const byStatus = ['PAID', 'WAITING', 'CREATED', 'FAILED', 'EXPIRED'].map((s) => ({ key: s, value: orders.filter((o) => o.status === s).length }));
    const monthKey = (d) => new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 7);
    const months = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() - i);
        months.push(monthKey(d));
    }
    const trend = months.map((m) => {
        const row = { month: m.replace('-', '/') };
        for (const k of ['CREDIT', 'ATM', 'CVS'])
            row[exports.METHOD_LABEL[k]] = paid.filter((o) => o.method === k && o.paidAt && monthKey(o.paidAt) === m).reduce((s, o) => s + o.amount, 0);
        return row;
    });
    res.json({
        orders: orders.map((o) => ({
            id: o.id, tradeNo: o.merchantTradeNo, ecpayTradeNo: o.tradeNo, tenant: tName.get(o.tenantId) ?? '', room: o.unitId ? uName.get(o.unitId) ?? '' : '',
            purpose: o.purpose, amount: o.amount, method: o.method, status: o.status, mode: o.mode, createdAt: o.createdAt, paidAt: o.paidAt,
            vAccount: o.vAccount, bankCode: o.bankCode, paymentNo: o.paymentNo, expireAt: o.expireAt, message: o.message, bills: Array.isArray(o.rentRecordIds) ? o.rentRecordIds.length : 0,
        })),
        summary: { paidAmount: paid.reduce((s, o) => s + o.amount, 0), paidCount: paid.length, waiting: orders.filter((o) => o.status === 'WAITING').length, failed: orders.filter((o) => o.status === 'FAILED').length },
        byMethod, byStatus, trend,
    });
}
/** 房東手動向綠界查詢一筆（通知沒進來時用） */
async function syncOnlineOrder(req, res) {
    const o = await app_1.prisma.onlineOrder.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!o) {
        res.status(404).json({ error: '找不到這筆' });
        return;
    }
    try {
        await syncWithEcpay(o.id);
    }
    catch (e) {
        res.status(502).json({ error: `查詢失敗：${e?.message ?? e}` });
        return;
    }
    const n = await app_1.prisma.onlineOrder.findUniqueOrThrow({ where: { id: o.id } });
    res.json({ status: n.status });
}
