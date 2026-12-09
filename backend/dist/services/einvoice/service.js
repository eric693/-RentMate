"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkProofSig = exports.proofUrl = exports.InvoiceError = void 0;
exports.invoicePeriod = invoicePeriod;
exports.getConfig = getConfig;
exports.providerFor = providerFor;
exports.publicConfig = publicConfig;
exports.saveConfig = saveConfig;
exports.testConfig = testConfig;
exports.setMode = setMode;
exports.setAuto = setAuto;
exports.activeInvoiceWhere = activeInvoiceWhere;
exports.invoicedByRecord = invoicedByRecord;
exports.legallyInvoiced = legallyInvoiced;
exports.pendingGroups = pendingGroups;
exports.cleanBuyer = cleanBuyer;
exports.validUbn = validUbn;
exports.issue = issue;
exports.refresh = refresh;
exports.retry = retry;
exports.discard = discard;
exports.recordPaper = recordPaper;
exports.voidInvoice = voidInvoice;
exports.createAllowance = createAllowance;
exports.voidAllowance = voidAllowance;
exports.getInvoice = getInvoice;
exports.listInvoices = listInvoices;
exports.exportRows = exportRows;
exports.sendToTenant = sendToTenant;
exports.proof = proof;
exports.autoIssueAll = autoIssueAll;
const crypto_1 = __importDefault(require("crypto"));
const app_1 = require("../../app");
const rentService_1 = require("../rentService");
const secretBox_1 = require("../secretBox");
const lineService_1 = require("../lineService");
const providers_1 = require("./providers");
// 電子發票：對「已收到的錢」開發票。
// 每期帳單（RentRecord）的「待開金額」= 已收金額 − 有效發票已涵蓋金額。
// 有效發票 = 狀態 ISSUED／PENDING，且為紙本或目前開立模式（測試模式開的在切正式後不算）。
class InvoiceError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
exports.InvoiceError = InvoiceError;
const TZ_OFFSET = 8 * 3600e3;
const taipei = (d) => new Date(d.getTime() + TZ_OFFSET);
/** 發票期別（雙月）：2026-11、12 月 → 202612 */
function invoicePeriod(d) {
    const t = taipei(d);
    const m = t.getUTCMonth() + 1;
    return t.getUTCFullYear() * 100 + (m % 2 === 0 ? m : m + 1);
}
const monthStartTaipei = (now = new Date()) => {
    const t = taipei(now);
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - TZ_OFFSET);
};
// ── 設定 ────────────────────────────────────────────────
async function getConfig(userId) {
    return app_1.prisma.eInvoiceConfig.findUnique({ where: { userId } });
}
function credsOf(cfg) {
    if (cfg.provider === 'ECPAY' && cfg.mode === 'TEST' && !cfg.credentials)
        return providers_1.ECPAY_TEST_CREDS;
    if (!cfg.credentials || !cfg.merchantId)
        return null;
    const raw = (0, secretBox_1.open)(cfg.credentials);
    if (!raw)
        return null;
    const { hashKey, hashIV } = JSON.parse(raw);
    // 綠界測試模式一律用官方測試商號（房東的正式金鑰打不進測試環境）
    if (cfg.provider === 'ECPAY' && cfg.mode === 'TEST')
        return providers_1.ECPAY_TEST_CREDS;
    return { merchantId: cfg.merchantId, hashKey, hashIV };
}
async function providerFor(userId) {
    const cfg = await getConfig(userId);
    if (!cfg)
        throw new InvoiceError('還沒設定電子發票平台，請先到「發票管理 → 設定」完成串接');
    const creds = credsOf(cfg);
    if (!creds)
        throw new InvoiceError('電子發票平台的金鑰還沒填，請到「發票管理 → 設定」補上');
    const mode = cfg.mode;
    return { cfg, provider: (0, providers_1.makeProvider)(cfg.provider, creds, mode), mode };
}
function publicConfig(cfg) {
    const creds = cfg?.credentials ? (0, secretBox_1.open)(cfg.credentials) : null;
    const parsed = creds ? JSON.parse(creds) : null;
    return {
        providers: providers_1.PROVIDERS,
        config: cfg && {
            provider: cfg.provider, mode: cfg.mode, sellerName: cfg.sellerName, sellerUbn: cfg.sellerUbn,
            merchantId: cfg.merchantId,
            hashKeyMasked: parsed ? (0, secretBox_1.mask)(parsed.hashKey) : null,
            hashIVMasked: parsed ? (0, secretBox_1.mask)(parsed.hashIV) : null,
            hasCredentials: !!parsed,
            usingPublicTestMerchant: cfg.provider === 'ECPAY' && cfg.mode === 'TEST',
            testOk: cfg.testOk, testedAt: cfg.testedAt, testMessage: cfg.testMessage,
            autoIssue: cfg.autoIssue, autoSince: cfg.autoSince,
        },
    };
}
async function saveConfig(userId, b) {
    const provider = String(b.provider ?? '');
    if (!providers_1.PROVIDERS.some((p) => p.key === provider))
        throw new InvoiceError('請先選擇電子發票平台');
    const sellerName = String(b.sellerName ?? '').trim();
    const sellerUbn = String(b.sellerUbn ?? '').trim();
    if (!sellerName)
        throw new InvoiceError('請填寫營業人名稱');
    if (!/^\d{8}$/.test(sellerUbn))
        throw new InvoiceError('統一編號必須是 8 碼數字');
    const merchantId = String(b.merchantId ?? '').trim() || null;
    const hashKey = String(b.hashKey ?? '').trim();
    const hashIV = String(b.hashIV ?? '').trim();
    const prev = await getConfig(userId);
    let credentials = prev?.provider === provider ? prev.credentials : null;
    if (hashKey || hashIV) {
        if (!hashKey || !hashIV)
            throw new InvoiceError('HashKey 與 HashIV 要一起填');
        const keyLen = provider === 'ECPAY' ? 16 : 32;
        if (hashKey.length !== keyLen || hashIV.length !== 16)
            throw new InvoiceError(`${provider === 'ECPAY' ? '綠界' : 'ezPay'} 的 HashKey 應為 ${keyLen} 碼、HashIV 應為 16 碼，請確認沒有多複製空白`);
        credentials = (0, secretBox_1.seal)(JSON.stringify({ hashKey, hashIV }));
    }
    if (credentials && !merchantId)
        throw new InvoiceError('請填商店代號');
    const changed = !prev || prev.provider !== provider || prev.merchantId !== merchantId || prev.credentials !== credentials;
    const data = {
        provider, sellerName, sellerUbn, merchantId, credentials,
        ...(changed ? { testOk: null, testedAt: null, testMessage: null } : {}),
        // 換平台一律退回測試模式，重新走一遍
        ...(prev && prev.provider !== provider ? { mode: 'TEST' } : {}),
    };
    return app_1.prisma.eInvoiceConfig.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}
async function testConfig(userId) {
    const { provider } = await providerFor(userId);
    try {
        const msg = await provider.test();
        await app_1.prisma.eInvoiceConfig.update({ where: { userId }, data: { testOk: true, testedAt: new Date(), testMessage: msg } });
        return { ok: true, message: msg };
    }
    catch (e) {
        const message = e instanceof Error ? e.message : '連線失敗';
        await app_1.prisma.eInvoiceConfig.update({ where: { userId }, data: { testOk: false, testedAt: new Date(), testMessage: message } });
        return { ok: false, message };
    }
}
async function setMode(userId, mode) {
    if (mode !== 'TEST' && mode !== 'LIVE')
        throw new InvoiceError('開立模式不正確');
    const cfg = await getConfig(userId);
    if (!cfg)
        throw new InvoiceError('請先完成平台設定');
    if (mode === 'LIVE') {
        if (!cfg.credentials || !cfg.merchantId)
            throw new InvoiceError('切正式前要先填你自己的商店代號與金鑰');
        // 先用正式環境實際測一次，避免切過去才發現金鑰不對
        const creds = credsOf({ ...cfg, mode: 'LIVE' });
        try {
            await (0, providers_1.makeProvider)(cfg.provider, creds, 'LIVE').test();
        }
        catch (e) {
            throw new InvoiceError(`正式環境連線失敗，還不能切換：${e.message}`);
        }
    }
    return app_1.prisma.eInvoiceConfig.update({ where: { userId }, data: { mode, testOk: mode === 'LIVE' ? true : cfg.testOk, testedAt: new Date() } });
}
async function setAuto(userId, on) {
    const cfg = await getConfig(userId);
    if (!cfg)
        throw new InvoiceError('請先完成平台設定');
    return app_1.prisma.eInvoiceConfig.update({ where: { userId }, data: { autoIssue: on, autoSince: on ? (cfg.autoIssue ? cfg.autoSince : new Date()) : cfg.autoSince } });
}
// ── 待開金額 ────────────────────────────────────────────
/** 有效發票的條件（給 Prisma where 用） */
function activeInvoiceWhere(mode) {
    return { status: { in: ['ISSUED', 'PENDING'] }, mode: { in: ['PAPER', ...(mode ? [mode] : [])] } };
}
/** 每期帳單已開發票金額 */
async function invoicedByRecord(recordIds, mode, onlyLegal = false) {
    if (!recordIds.length)
        return new Map();
    const links = await app_1.prisma.eInvoiceLink.findMany({
        where: { rentRecordId: { in: recordIds }, invoice: onlyLegal ? { status: { in: ['ISSUED', 'PENDING'] }, mode: { in: ['PAPER', 'LIVE'] } } : activeInvoiceWhere(mode) },
        select: { rentRecordId: true, amount: true },
    });
    const m = new Map();
    for (const l of links)
        m.set(l.rentRecordId, (m.get(l.rentRecordId) ?? 0) + l.amount);
    return m;
}
/** 已開正式發票（或紙本）的金額：帳單金額不能改到比這個少 */
async function legallyInvoiced(recordId) {
    return (await invoicedByRecord([recordId], null, true)).get(recordId) ?? 0;
}
const p2 = (n) => String(n).padStart(2, '0');
/** 把一期帳單拆成租金／電費／其他，取出 (from, to] 這段金額對應的明細 */
async function recordItems(r, from, to) {
    const total = Math.round(Number(r.amount));
    const elecRows = await app_1.prisma.meterReading.findMany({ where: { rentRecordId: r.id, status: 'CONFIRMED' }, select: { amount: true } });
    const elec = Math.round(elecRows.reduce((s, x) => s + Number(x.amount ?? 0), 0));
    const label = (0, rentService_1.periodLabel)(r);
    // 新帳單有明細（租金＋各項固定費用）；舊帳單沒有就當作只有月租
    const sched = Array.isArray(r.items) && r.items.length
        ? r.items.map((i) => [`${label} ${String(i?.name ?? '費用')}`, Math.round(Number(i?.amount ?? 0))])
        : [[`${label} 租金`, Math.round(Number(r.contract.monthlyRent)) * (r.months || 1)]];
    const segs = [];
    let left = total;
    for (const [n, a] of sched) {
        const v = Math.min(Math.max(0, a), left);
        segs.push([n, v]);
        left -= v;
    }
    const elecPart = Math.min(elec, left);
    const other = Math.max(0, left - elecPart);
    segs.push([`${label} 電費`, elecPart]);
    segs.push([`${label} ${r.notes?.includes('水') ? '水電及其他費用' : '其他費用'}`, other]);
    // 收款超過帳單金額（預繳）也照收到的錢開
    if (to > total)
        segs.push([`${label} 預收款`, to - total]);
    const items = [];
    let pos = 0;
    for (const [name, amt] of segs) {
        const a = Math.max(pos, from);
        const b = Math.min(pos + amt, to);
        if (b > a)
            items.push({ name, qty: 1, unitPrice: b - a, amount: b - a });
        pos += amt;
    }
    return items;
}
async function pendingGroups(userId, opts = {}) {
    const cfg = await getConfig(userId);
    const mode = cfg?.mode ?? null;
    const records = await app_1.prisma.rentRecord.findMany({
        where: {
            paidAmount: { gt: 0 },
            contract: { unit: { property: { userId } }, ...(opts.contractId ? { id: opts.contractId } : {}) },
        },
        include: { contract: { include: { tenant: true, unit: { include: { property: true } } } } },
        orderBy: [{ year: 'asc' }, { month: 'asc' }],
    });
    const inv = await invoicedByRecord(records.map((r) => r.id), mode);
    const monthStart = monthStartTaipei();
    const groups = new Map();
    for (const r of records) {
        const paid = Math.round(Number(r.paidAmount ?? 0));
        const done = inv.get(r.id) ?? 0;
        const pending = paid - done;
        if (pending <= 0)
            continue;
        const c = r.contract;
        let g = groups.get(c.id);
        if (!g) {
            const saved = await savedProfile(c.id);
            g = {
                contractId: c.id, tenantId: c.tenantId, tenantName: c.tenant.name,
                room: `${c.unit.property.name} ${c.unit.unitNumber}`, propertyName: c.unit.property.name,
                profile: saved ?? defaultProfile(c.tenant, c.unit.property.address), profileSaved: !!saved, records: [], total: 0,
            };
            groups.set(c.id, g);
        }
        const paidAt = r.paidDate ?? r.createdAt;
        g.records.push({
            id: r.id, year: r.year, month: r.month, amount: Math.round(Number(r.amount)), paid, invoiced: done, pending,
            status: r.status, paidDate: r.paidDate, late: paidAt < monthStart,
            items: await recordItems(r, done, paid),
        });
        g.total += pending;
    }
    return { mode, configured: !!cfg, groups: [...groups.values()] };
}
function defaultProfile(t, address) {
    return { type: 'PERSON', name: t.name, ubn: null, email: t.email, address, carrierType: null, carrierNum: null, loveCode: null };
}
/** 合約存的買受人資料；續約的新約沒有就往前找 */
async function savedProfile(contractId) {
    let cur = contractId;
    for (let i = 0; cur && i < 20; i++) {
        const c = await app_1.prisma.contract.findUnique({ where: { id: cur }, select: { invoiceProfile: true, renewedFromId: true } });
        if (!c)
            return null;
        if (c.invoiceProfile && typeof c.invoiceProfile === 'object')
            return c.invoiceProfile;
        cur = c.renewedFromId;
    }
    return null;
}
/** 檢查並整理買受人資料，回傳錯誤訊息或乾淨的資料 */
function cleanBuyer(raw, kind = 'ELECTRONIC') {
    const b = (raw ?? {});
    const s = (k) => (typeof b[k] === 'string' ? b[k].trim() : '') || null;
    const type = b.type === 'COMPANY' ? 'COMPANY' : 'PERSON';
    const p = {
        type, name: s('name') ?? '', ubn: s('ubn'), email: s('email'), address: s('address'),
        carrierType: ['PHONE', 'CERT', 'MEMBER'].find((x) => x === b.carrierType) ?? null,
        carrierNum: s('carrierNum'), loveCode: s('loveCode'),
    };
    if (!p.name)
        throw new InvoiceError(type === 'COMPANY' ? '請填寫發票抬頭' : '請填寫買受人名稱');
    if (type === 'COMPANY') {
        if (!p.ubn || !/^\d{8}$/.test(p.ubn))
            throw new InvoiceError('公司發票需填 8 碼統一編號');
        if (!validUbn(p.ubn))
            throw new InvoiceError(`統一編號 ${p.ubn} 檢查碼不正確，請再確認`);
        p.carrierType = null;
        p.carrierNum = null;
        p.loveCode = null;
        if (kind === 'ELECTRONIC' && !p.address)
            throw new InvoiceError('公司發票會列印證明聯，請填寄送地址');
    }
    else {
        p.ubn = null;
        if (p.carrierType && p.loveCode)
            throw new InvoiceError('載具與捐贈碼擇一');
        if (p.carrierType === 'PHONE') {
            p.carrierNum = (p.carrierNum ?? '').toUpperCase();
            if (!/^\/[0-9A-Z.+-]{7}$/.test(p.carrierNum))
                throw new InvoiceError('手機條碼格式是「/」加 7 碼英數字，例：/ABC1234');
        }
        else if (p.carrierType === 'CERT') {
            p.carrierNum = (p.carrierNum ?? '').toUpperCase();
            if (!/^[A-Z]{2}\d{14}$/.test(p.carrierNum))
                throw new InvoiceError('自然人憑證條碼是 2 碼英文加 14 碼數字');
        }
        else if (p.carrierType === 'MEMBER') {
            p.carrierNum = null;
            if (!p.email)
                throw new InvoiceError('會員載具要填 Email');
        }
        else
            p.carrierNum = null;
        if (p.loveCode && !/^\d{3,7}$/.test(p.loveCode))
            throw new InvoiceError('請輸入受捐贈機構的愛心碼（3-7 碼數字）');
        if (kind === 'ELECTRONIC' && !p.carrierType && !p.loveCode && !p.email && !p.address) {
            throw new InvoiceError('不使用載具時，發票要寄到 Email；沒有 Email 就填地址寄紙本');
        }
    }
    if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email))
        throw new InvoiceError('Email 格式不正確');
    return p;
}
/** 統一編號檢查碼（財政部 2023 起規則：除以 5） */
function validUbn(ubn) {
    if (!/^\d{8}$/.test(ubn))
        return false;
    const w = [1, 2, 1, 2, 1, 2, 4, 1];
    let sum = 0;
    for (let i = 0; i < 8; i++) {
        const p = Number(ubn[i]) * w[i];
        sum += Math.floor(p / 10) + (p % 10);
    }
    if (sum % 5 === 0)
        return true;
    return ubn[6] === '7' && (sum + 1) % 5 === 0;
}
function cleanItems(raw) {
    if (!Array.isArray(raw) || !raw.length)
        throw new InvoiceError('發票至少要有一項明細');
    return raw.map((x) => {
        const o = (x ?? {});
        const name = String(o.name ?? '').trim();
        const qty = Number(o.qty ?? 1);
        const unitPrice = Number(o.unitPrice);
        if (!name)
            throw new InvoiceError('明細品名不能空白');
        if (!Number.isInteger(qty) || qty <= 0)
            throw new InvoiceError(`「${name}」的數量要是正整數`);
        if (!Number.isInteger(unitPrice) || unitPrice <= 0)
            throw new InvoiceError(`「${name}」的金額要是正整數`);
        return { name: name.slice(0, 60), qty, unitPrice, amount: qty * unitPrice };
    });
}
// ── 開立 ────────────────────────────────────────────────
const newRelateNo = () => `RM${taipei(new Date()).toISOString().slice(2, 10).replace(/-/g, '')}${crypto_1.default.randomBytes(5).toString('hex').toUpperCase()}`;
/** 鎖定要開的帳單並算出各期待開金額（只能開自己的、只能開到收到的錢） */
async function lockRecords(userId, contractId, recordIds, mode) {
    if (!Array.isArray(recordIds) || !recordIds.length)
        throw new InvoiceError('請勾選要開發票的帳單');
    const ids = [...new Set(recordIds.map(String))];
    const records = await app_1.prisma.rentRecord.findMany({
        where: { id: { in: ids }, contract: { unit: { property: { userId } } } },
        include: { contract: { include: { tenant: true, unit: { include: { property: true } } } } },
        orderBy: [{ year: 'asc' }, { month: 'asc' }],
    });
    if (records.length !== ids.length)
        throw new InvoiceError('找不到部分帳單', 404);
    if (records.some((r) => r.contract.tenantId !== records[0].contract.tenantId))
        throw new InvoiceError('一張發票只能開給同一位房客');
    const contract = records.find((r) => r.contractId === contractId)?.contract ?? records[0].contract;
    const inv = await invoicedByRecord(ids, mode);
    const parts = await Promise.all(records.map(async (r) => {
        const paid = Math.round(Number(r.paidAmount ?? 0));
        const done = inv.get(r.id) ?? 0;
        if (paid - done <= 0)
            throw new InvoiceError(`${r.year}/${p2(r.month)} 已經開過發票，或還沒收款`);
        return { record: r, amount: paid - done, items: await recordItems(r, done, paid) };
    }));
    return { contract, parts };
}
async function issue(userId, authUserId, req) {
    const { provider, mode, cfg } = await providerFor(userId);
    const buyer = cleanBuyer(req.buyer);
    const { contract, parts } = await lockRecords(userId, req.contractId, req.recordIds, mode);
    const total = parts.reduce((s, p) => s + p.amount, 0);
    const items = req.items ? cleanItems(req.items) : parts.flatMap((p) => p.items);
    const itemsTotal = items.reduce((s, i) => s + i.amount, 0);
    if (itemsTotal !== total)
        throw new InvoiceError(`明細合計 ${itemsTotal.toLocaleString()} 元要等於勾選帳單的待開金額 ${total.toLocaleString()} 元`);
    const issueBuyer = { ...buyer, phone: contract.tenant.phone };
    if (provider.checkBuyer) {
        const bad = await provider.checkBuyer(issueBuyer).catch(() => null);
        if (bad)
            throw new InvoiceError(bad);
    }
    const { tax } = (0, providers_1.splitTax)(total);
    const relateNo = newRelateNo();
    // 先記一筆 PENDING 把金額佔住，避免同時按兩次開出兩張
    const row = await app_1.prisma.$transaction(async (tx) => {
        await tx.$executeRaw `SELECT 1 FROM "RentRecord" WHERE id = ANY(${parts.map((p) => p.record.id)}) FOR UPDATE`;
        const again = await tx.eInvoiceLink.findMany({ where: { rentRecordId: { in: parts.map((p) => p.record.id) }, invoice: activeInvoiceWhere(mode) }, select: { rentRecordId: true, amount: true } });
        for (const p of parts) {
            const done = again.filter((l) => l.rentRecordId === p.record.id).reduce((s, l) => s + l.amount, 0);
            if (Math.round(Number(p.record.paidAmount ?? 0)) - done < p.amount)
                throw new InvoiceError('這幾筆帳單剛剛已經開過發票，請重新整理', 409);
        }
        return tx.eInvoice.create({
            data: {
                userId, contractId: contract.id, tenantId: contract.tenantId, kind: 'ELECTRONIC', provider: cfg.provider, mode,
                status: 'PENDING', relateNo, buyerType: buyer.type, buyerName: buyer.name, buyerUbn: buyer.ubn ?? null,
                buyerEmail: buyer.email ?? null, buyerAddress: buyer.address ?? null, carrierType: buyer.carrierType ?? null,
                carrierNum: buyer.carrierNum ?? null, loveCode: buyer.loveCode ?? null,
                printFlag: buyer.type === 'COMPANY' || (!buyer.carrierType && !buyer.loveCode),
                salesAmount: total, taxAmount: tax, items: items, createdById: authUserId ?? null,
                links: { create: parts.map((p) => ({ rentRecordId: p.record.id, amount: p.amount })) },
            },
        });
    });
    const result = await submit(row.id, provider, { relateNo, buyer: issueBuyer, items, total, remark: req.remark });
    if (result.status === 'ISSUED') {
        if (req.saveProfile !== false) {
            await app_1.prisma.contract.update({ where: { id: contract.id }, data: { invoiceProfile: buyer } });
        }
        const send = req.send !== false ? await sendToTenant(userId, row.id) : null;
        return { invoice: await getInvoice(userId, row.id), send };
    }
    return { invoice: await getInvoice(userId, row.id), send: null };
}
/** 送平台：成功 ISSUED；平台明確拒絕 FAILED；連線逾時維持 PENDING（之後用「重新查詢」確認） */
async function submit(id, provider, input) {
    try {
        const r = await provider.issue(input);
        return app_1.prisma.eInvoice.update({
            where: { id },
            data: { status: 'ISSUED', invoiceNo: r.invoiceNo, randomNum: r.randomNum, invoiceDate: r.invoiceDate, raw: r.raw, errorMsg: null },
        });
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : '開立失敗';
        const ambiguous = !(e instanceof providers_1.ProviderError) || /連線失敗|逾時|格式不正確/.test(msg);
        return app_1.prisma.eInvoice.update({
            where: { id },
            data: { status: ambiguous ? 'PENDING' : 'FAILED', errorMsg: msg, raw: (e instanceof providers_1.ProviderError ? e.raw : undefined) },
        });
    }
}
/** 重新查詢：平台上已開出就補記號碼；查無則標失敗（可再重試） */
async function refresh(userId, id) {
    const inv = await own(userId, id);
    if (inv.kind !== 'ELECTRONIC' || !['PENDING', 'FAILED'].includes(inv.status))
        throw new InvoiceError('這張不需要重新查詢');
    const { provider, mode } = await providerFor(userId);
    if (inv.mode !== mode)
        throw new InvoiceError('開立模式已切換，這張請直接忽略後重開');
    const found = await provider.query(inv.relateNo, inv.salesAmount);
    if (found) {
        await app_1.prisma.eInvoice.update({ where: { id }, data: { status: 'ISSUED', invoiceNo: found.invoiceNo, randomNum: found.randomNum, invoiceDate: found.invoiceDate, errorMsg: null } });
    }
    else if (inv.status === 'PENDING') {
        await app_1.prisma.eInvoice.update({ where: { id }, data: { status: 'FAILED', errorMsg: inv.errorMsg ?? '平台查無這張發票' } });
    }
    return getInvoice(userId, id);
}
/** 重試失敗的發票：先查平台確認沒開出去，再用新編號重送 */
async function retry(userId, id) {
    const inv = await own(userId, id);
    if (inv.kind !== 'ELECTRONIC' || inv.status !== 'FAILED')
        throw new InvoiceError('只有開立失敗的發票可以重試');
    const { provider, mode } = await providerFor(userId);
    if (inv.mode !== mode)
        throw new InvoiceError('開立模式已切換，這張請忽略後重開');
    const found = await provider.query(inv.relateNo, inv.salesAmount).catch(() => null);
    if (found) {
        await app_1.prisma.eInvoice.update({ where: { id }, data: { status: 'ISSUED', invoiceNo: found.invoiceNo, randomNum: found.randomNum, invoiceDate: found.invoiceDate, errorMsg: null } });
        return getInvoice(userId, id);
    }
    // 重試期間這些帳單可能已另外開過
    const links = await app_1.prisma.eInvoiceLink.findMany({ where: { invoiceId: id } });
    const inv2 = await invoicedByRecord(links.map((l) => l.rentRecordId), mode);
    const recs = await app_1.prisma.rentRecord.findMany({ where: { id: { in: links.map((l) => l.rentRecordId) } } });
    for (const l of links) {
        const r = recs.find((x) => x.id === l.rentRecordId);
        if (!r || Math.round(Number(r.paidAmount ?? 0)) - (inv2.get(l.rentRecordId) ?? 0) < l.amount)
            throw new InvoiceError('這張涵蓋的帳單金額已經變動或另外開過，請忽略這張後重新開立');
    }
    const relateNo = newRelateNo();
    await app_1.prisma.eInvoice.update({ where: { id }, data: { relateNo, status: 'PENDING', errorMsg: null } });
    const tenant = inv.tenantId ? await app_1.prisma.tenant.findUnique({ where: { id: inv.tenantId } }) : null;
    await submit(id, provider, { relateNo, buyer: { ...buyerOf(inv), phone: tenant?.phone }, items: inv.items, total: inv.salesAmount });
    return getInvoice(userId, id);
}
/** 忽略（刪除）失敗的發票，帳單回到待開 */
async function discard(userId, id) {
    const inv = await own(userId, id);
    if (inv.status !== 'FAILED' && !(inv.status === 'PENDING' && inv.mode === 'TEST'))
        throw new InvoiceError('只有開立失敗的發票可以忽略');
    await app_1.prisma.eInvoice.delete({ where: { id } });
}
const buyerOf = (inv) => ({
    type: inv.buyerType, name: inv.buyerName, ubn: inv.buyerUbn, email: inv.buyerEmail, address: inv.buyerAddress,
    carrierType: inv.carrierType, carrierNum: inv.carrierNum, loveCode: inv.loveCode,
});
// ── 紙本補登 ────────────────────────────────────────────
async function recordPaper(userId, authUserId, b) {
    const invoiceNo = String(b.invoiceNo ?? '').trim().toUpperCase();
    if (!/^[A-Z]{2}\d{8}$/.test(invoiceNo))
        throw new InvoiceError('發票號碼是 2 個英文字母加 8 位數字');
    const date = new Date(String(b.invoiceDate ?? ''));
    if (Number.isNaN(date.getTime()))
        throw new InvoiceError('請填開立日期');
    if (date.getTime() > Date.now() + 864e5)
        throw new InvoiceError('開立日期不能是未來');
    const dup = await app_1.prisma.eInvoice.findFirst({ where: { userId, invoiceNo, status: { not: 'VOID' } } });
    if (dup)
        throw new InvoiceError(`發票 ${invoiceNo} 已經登記過`);
    const cfg = await getConfig(userId);
    const { contract, parts } = await lockRecords(userId, String(b.contractId ?? ''), b.recordIds, cfg?.mode ?? null);
    const buyer = cleanBuyer(b.buyer ?? { type: 'PERSON', name: contract.tenant.name }, 'PAPER');
    const total = parts.reduce((s, p) => s + p.amount, 0);
    const items = b.items ? cleanItems(b.items) : parts.flatMap((p) => p.items);
    if (items.reduce((s, i) => s + i.amount, 0) !== total)
        throw new InvoiceError('明細合計要等於勾選帳單的待開金額');
    const row = await app_1.prisma.eInvoice.create({
        data: {
            userId, contractId: contract.id, tenantId: contract.tenantId, kind: 'PAPER', provider: null, mode: 'PAPER', status: 'ISSUED',
            relateNo: `PAPER-${invoiceNo}-${crypto_1.default.randomBytes(3).toString('hex')}`, invoiceNo, invoiceDate: date,
            buyerType: buyer.type, buyerName: buyer.name, buyerUbn: buyer.ubn ?? null, printFlag: true,
            salesAmount: total, taxAmount: (0, providers_1.splitTax)(total).tax, items: items, createdById: authUserId ?? null,
            links: { create: parts.map((p) => ({ rentRecordId: p.record.id, amount: p.amount })) },
        },
    });
    return getInvoice(userId, row.id);
}
// ── 作廢／折讓 ──────────────────────────────────────────
async function voidInvoice(userId, id, reasonRaw) {
    const reason = String(reasonRaw ?? '').trim();
    if (!reason)
        throw new InvoiceError('請填作廢原因（會送到財政部）');
    const inv = await own(userId, id, true);
    if (inv.status !== 'ISSUED')
        throw new InvoiceError('只有已開立的發票可以作廢');
    if (inv.allowances.some((a) => a.status === 'ISSUED'))
        throw new InvoiceError('這張有折讓，要先作廢折讓才能作廢發票');
    if (inv.kind === 'ELECTRONIC') {
        if (inv.invoiceDate && invoicePeriod(inv.invoiceDate) !== invoicePeriod(new Date())) {
            throw new InvoiceError('跨期（開立當期已結束）的發票不能作廢，只能開折讓');
        }
        const { provider, mode } = await providerFor(userId);
        if (inv.mode !== mode)
            throw new InvoiceError(inv.mode === 'TEST' ? '測試發票在切成正式後已不算數，不需要作廢' : '目前是測試模式，要作廢正式發票請先切回正式');
        await provider.void(inv.invoiceNo, inv.invoiceDate, reason);
    }
    await app_1.prisma.eInvoice.update({ where: { id }, data: { status: 'VOID', voidReason: reason, voidedAt: new Date() } });
    return getInvoice(userId, id);
}
async function createAllowance(userId, id, b) {
    const reason = String(b.reason ?? '').trim();
    if (!reason)
        throw new InvoiceError('請填折讓原因');
    const inv = await own(userId, id, true);
    if (inv.status !== 'ISSUED')
        throw new InvoiceError('只有已開立的發票可以折讓');
    const items = cleanItems(b.items);
    const total = items.reduce((s, i) => s + i.amount, 0);
    const remain = inv.salesAmount - inv.allowanceTotal;
    if (total > remain)
        throw new InvoiceError(`折讓金額超過可折讓上限（剩餘 ${remain.toLocaleString()} 元）`);
    let allowanceNo = String(b.allowanceNo ?? '').trim() || null;
    let raw = null;
    if (inv.kind === 'ELECTRONIC') {
        const { provider, mode } = await providerFor(userId);
        if (inv.mode !== mode)
            throw new InvoiceError('開立模式已切換，無法對這張開折讓');
        const r = await provider.allowance({ invoiceNo: inv.invoiceNo, invoiceDate: inv.invoiceDate, relateNo: inv.relateNo, buyer: buyerOf(inv), items, total });
        allowanceNo = r.allowanceNo;
        raw = r.raw;
    }
    await app_1.prisma.$transaction([
        app_1.prisma.eInvoiceAllowance.create({ data: { invoiceId: id, allowanceNo, amount: total, taxAmount: (0, providers_1.splitTax)(total).tax, items: items, reason, raw: raw ?? undefined } }),
        app_1.prisma.eInvoice.update({ where: { id }, data: { allowanceTotal: { increment: total } } }),
    ]);
    return getInvoice(userId, id);
}
async function voidAllowance(userId, allowanceId, reasonRaw) {
    const reason = String(reasonRaw ?? '').trim();
    if (!reason)
        throw new InvoiceError('請填作廢原因');
    const a = await app_1.prisma.eInvoiceAllowance.findUnique({ where: { id: allowanceId }, include: { invoice: true } });
    if (!a || a.invoice.userId !== userId)
        throw new InvoiceError('找不到這筆折讓', 404);
    if (a.status !== 'ISSUED')
        throw new InvoiceError('這筆折讓已經作廢了');
    if (a.invoice.kind === 'ELECTRONIC') {
        const { provider, mode } = await providerFor(userId);
        if (a.invoice.mode !== mode)
            throw new InvoiceError('開立模式已切換，無法作廢這筆折讓');
        await provider.voidAllowance(a.invoice.invoiceNo, a.allowanceNo, reason);
    }
    await app_1.prisma.$transaction([
        app_1.prisma.eInvoiceAllowance.update({ where: { id: allowanceId }, data: { status: 'VOID', voidReason: reason, voidedAt: new Date() } }),
        app_1.prisma.eInvoice.update({ where: { id: a.invoiceId }, data: { allowanceTotal: { decrement: a.amount } } }),
    ]);
    return getInvoice(userId, a.invoiceId);
}
// ── 查詢 ────────────────────────────────────────────────
async function own(userId, id, withAllowances = false) {
    const inv = await app_1.prisma.eInvoice.findUnique({ where: { id }, include: { allowances: withAllowances } });
    if (!inv || inv.userId !== userId)
        throw new InvoiceError('找不到這張發票', 404);
    return inv;
}
async function shape(invs) {
    const contractIds = [...new Set(invs.map((i) => i.contractId).filter(Boolean))];
    const contracts = await app_1.prisma.contract.findMany({ where: { id: { in: contractIds } }, include: { tenant: { select: { name: true } }, unit: { include: { property: { select: { name: true } } } } } });
    const now = new Date();
    return invs.map((i) => {
        const c = contracts.find((x) => x.id === i.contractId);
        return {
            ...i, raw: undefined,
            room: c ? `${c.unit.property.name} ${c.unit.unitNumber}` : null,
            tenantName: c?.tenant.name ?? null,
            periods: i.links.map((l) => `${l.rentRecord.year}/${p2(l.rentRecord.month)}`),
            links: i.links.map((l) => ({ rentRecordId: l.rentRecordId, amount: l.amount })),
            canVoid: i.status === 'ISSUED' && (i.kind === 'PAPER' || !i.invoiceDate || invoicePeriod(i.invoiceDate) === invoicePeriod(now)),
            proofUrl: i.status === 'ISSUED' || i.status === 'VOID' ? (0, exports.proofUrl)(i.id) : null,
        };
    });
}
const listInclude = { allowances: { orderBy: { createdAt: 'asc' } }, links: { include: { rentRecord: { select: { year: true, month: true } } } } };
async function getInvoice(userId, id) {
    const inv = await app_1.prisma.eInvoice.findFirst({ where: { id, userId }, include: listInclude });
    if (!inv)
        throw new InvoiceError('找不到這張發票', 404);
    return (await shape([inv]))[0];
}
function listWhere(userId, f) {
    const where = { userId };
    const range = {};
    if (f.from)
        range.gte = new Date(`${f.from}T00:00:00+08:00`);
    if (f.to)
        range.lt = new Date(new Date(`${f.to}T00:00:00+08:00`).getTime() + 864e5);
    if (range.gte || range.lt)
        where.OR = [{ invoiceDate: range }, { invoiceDate: null, createdAt: range }];
    if (f.status)
        where.status = f.status;
    if (f.kind)
        where.kind = f.kind;
    if (f.mode)
        where.mode = f.mode;
    if (f.contractId)
        where.contractId = f.contractId;
    if (f.q) {
        const q = f.q.trim();
        where.AND = [{ OR: [{ invoiceNo: { contains: q.toUpperCase() } }, { buyerName: { contains: q } }, { buyerUbn: { contains: q } }, { relateNo: { contains: q.toUpperCase() } }] }];
    }
    return where;
}
async function listInvoices(userId, f) {
    const rows = await app_1.prisma.eInvoice.findMany({ where: listWhere(userId, f), include: listInclude, orderBy: { createdAt: 'desc' }, take: 500 });
    const list = await shape(rows);
    const live = list.filter((i) => i.status === 'ISSUED' && i.mode !== 'TEST');
    return {
        list,
        summary: {
            count: live.length,
            sales: live.reduce((s, i) => s + i.salesAmount, 0),
            tax: live.reduce((s, i) => s + i.taxAmount, 0),
            allowance: live.reduce((s, i) => s + i.allowanceTotal, 0),
            failed: list.filter((i) => i.status === 'FAILED' || i.status === 'PENDING').length,
        },
    };
}
const STATUS_LABEL = { ISSUED: '已開立', VOID: '已作廢', FAILED: '開立失敗', PENDING: '處理中' };
const CARRIER_LABEL = { PHONE: '手機條碼', CERT: '自然人憑證', MEMBER: '會員載具' };
/** 發票清冊（給記帳士） */
async function exportRows(userId, f) {
    const rows = await app_1.prisma.eInvoice.findMany({ where: { ...listWhere(userId, f), status: { in: ['ISSUED', 'VOID'] } }, include: listInclude, orderBy: [{ invoiceDate: 'asc' }, { createdAt: 'asc' }] });
    const list = await shape(rows);
    return list.map((i) => {
        const { untaxed } = (0, providers_1.splitTax)(i.salesAmount);
        return {
            發票號碼: i.invoiceNo ?? '',
            開立日期: i.invoiceDate ? taipei(i.invoiceDate).toISOString().slice(0, 10) : '',
            類型: i.kind === 'PAPER' ? '紙本' : i.mode === 'TEST' ? '電子（測試）' : '電子',
            狀態: STATUS_LABEL[i.status] ?? i.status,
            買受人: i.buyerName,
            統一編號: i.buyerUbn ?? '',
            房間: i.room ?? '',
            期別: i.periods.join('、'),
            銷售額未稅: i.status === 'VOID' ? 0 : untaxed,
            稅額: i.status === 'VOID' ? 0 : i.taxAmount,
            總計含稅: i.status === 'VOID' ? 0 : i.salesAmount,
            折讓: i.allowanceTotal,
            載具或捐贈: i.loveCode ? `捐贈 ${i.loveCode}` : i.carrierType ? `${CARRIER_LABEL[i.carrierType]} ${i.carrierNum ?? ''}`.trim() : '',
            明細: i.items.map((x) => `${x.name} ${x.amount}`).join('；'),
            作廢原因: i.voidReason ?? '',
        };
    });
}
// ── 傳給租客 ────────────────────────────────────────────
const proofSig = (id) => crypto_1.default.createHmac('sha256', process.env.JWT_SECRET ?? 'rentmate').update(`einvoice:${id}`).digest('hex').slice(0, 24);
const proofUrl = (id) => `${process.env.APP_URL ?? ''}/einvoice/${id}?t=${proofSig(id)}`;
exports.proofUrl = proofUrl;
const checkProofSig = (id, t) => {
    const e = proofSig(id);
    return t.length === e.length && crypto_1.default.timingSafeEqual(Buffer.from(t), Buffer.from(e));
};
exports.checkProofSig = checkProofSig;
async function sendToTenant(userId, id) {
    const inv = await own(userId, id);
    if (inv.status !== 'ISSUED')
        throw new InvoiceError('只有已開立的發票可以傳給房客');
    const fmt = (n) => `NT$${n.toLocaleString()}`;
    const date = inv.invoiceDate ? taipei(inv.invoiceDate).toISOString().slice(0, 10) : '';
    const where = inv.loveCode ? `已捐贈（愛心碼 ${inv.loveCode}）`
        : inv.carrierType ? `已存入您的${CARRIER_LABEL[inv.carrierType]}${inv.carrierNum ? ` ${inv.carrierNum}` : ''}`
            : inv.buyerEmail ? `電子發票通知已寄到 ${inv.buyerEmail}` : '紙本證明聯會另外交給您';
    const shareText = `🧾 電子發票已開立\n\n發票號碼：${inv.invoiceNo}\n開立日期：${date}\n金額：${fmt(inv.salesAmount)}${inv.buyerUbn ? `\n統一編號：${inv.buyerUbn}` : ''}${inv.mode === 'TEST' ? '\n（測試發票，不具法律效力）' : ''}\n${where}\n\n明細：${(0, exports.proofUrl)(inv.id)}`;
    const tenantId = inv.tenantId;
    const sent = tenantId ? await (0, lineService_1.sendTenantMessages)(tenantId, [{ type: 'text', text: shareText }], shareText).catch(() => false) : false;
    if (sent)
        await app_1.prisma.eInvoice.update({ where: { id }, data: { sentAt: new Date() } });
    return { sent, message: sent ? '已用 LINE 傳給房客' : '房客沒有綁 LINE，請複製訊息自己傳', shareText };
}
/** 公開：發票明細頁（憑簽章） */
async function proof(id) {
    const inv = await app_1.prisma.eInvoice.findUnique({ where: { id }, include: { allowances: { where: { status: 'ISSUED' } } } });
    if (!inv || !['ISSUED', 'VOID'].includes(inv.status))
        return null;
    const cfg = await getConfig(inv.userId);
    const { untaxed } = (0, providers_1.splitTax)(inv.salesAmount);
    return {
        invoiceNo: inv.invoiceNo, invoiceDate: inv.invoiceDate, randomNum: inv.kind === 'ELECTRONIC' ? inv.randomNum : null,
        status: inv.status, kind: inv.kind, test: inv.mode === 'TEST',
        period: inv.invoiceDate ? (() => { const p = invoicePeriod(inv.invoiceDate); const y = Math.floor(p / 100) - 1911; const m = p % 100; return `${y} 年 ${p2(m - 1)}-${p2(m)} 月`; })() : null,
        seller: { name: cfg?.sellerName ?? '', ubn: cfg?.sellerUbn ?? '' },
        buyer: { name: inv.buyerName, ubn: inv.buyerUbn },
        carrier: inv.carrierType ? CARRIER_LABEL[inv.carrierType] : null, carrierNum: inv.carrierNum, loveCode: inv.loveCode,
        items: inv.items, untaxed, tax: inv.taxAmount, total: inv.salesAmount,
        allowances: inv.allowances.map((a) => ({ no: a.allowanceNo, amount: a.amount, date: a.createdAt })),
    };
}
// ── 自動開立 ────────────────────────────────────────────
/** 開了自動開立的房東：已存買受人資料、在 autoSince 之後繳清的帳單，每期一張 */
async function autoIssueAll() {
    const cfgs = await app_1.prisma.eInvoiceConfig.findMany({ where: { autoIssue: true, testOk: true } });
    let issued = 0;
    for (const cfg of cfgs) {
        const since = cfg.autoSince ?? new Date();
        const records = await app_1.prisma.rentRecord.findMany({
            where: { status: 'PAID', paidDate: { gte: since }, contract: { unit: { property: { userId: cfg.userId } } } },
            select: { id: true, contractId: true, paidAmount: true },
            take: 200,
        });
        const inv = await invoicedByRecord(records.map((r) => r.id), cfg.mode);
        // 平台拒絕過的帳單不自動重開（留給房東在發票頁處理）
        const failed = new Set((await app_1.prisma.eInvoiceLink.findMany({
            where: { rentRecordId: { in: records.map((r) => r.id) }, invoice: { status: 'FAILED', mode: cfg.mode } }, select: { rentRecordId: true },
        })).map((l) => l.rentRecordId));
        for (const r of records) {
            if (failed.has(r.id))
                continue;
            if (Math.round(Number(r.paidAmount ?? 0)) - (inv.get(r.id) ?? 0) <= 0)
                continue;
            const profile = await savedProfile(r.contractId);
            if (!profile)
                continue;
            try {
                const out = await issue(cfg.userId, undefined, { contractId: r.contractId, recordIds: [r.id], buyer: profile, saveProfile: false, send: true });
                if (out.invoice.status === 'ISSUED')
                    issued++;
                else
                    break; // 平台出問題就先停，避免一直失敗
            }
            catch (e) {
                console.error('[einvoice] 自動開立失敗', r.id, e.message);
            }
        }
    }
    return issued;
}
