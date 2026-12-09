"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EzpayProvider = exports.EcpayProvider = exports.ECPAY_TEST_CREDS = exports.PROVIDERS = exports.ProviderError = void 0;
exports.splitTax = splitTax;
exports.makeProvider = makeProvider;
const crypto_1 = __importDefault(require("crypto"));
class ProviderError extends Error {
    constructor(message, raw) {
        super(message);
        this.raw = raw;
    }
}
exports.ProviderError = ProviderError;
exports.PROVIDERS = [
    { key: 'ECPAY', label: '綠界 ECPay', testHasPublicMerchant: true },
    { key: 'EZPAY', label: 'ezPay 簡單付', testHasPublicMerchant: false },
];
/** 綠界公開的發票測試商號（官方文件提供，所有人共用） */
exports.ECPAY_TEST_CREDS = { merchantId: '2000132', hashKey: 'ejCk326UnaZWKisg', hashIV: 'q9jcZX8Ib9LM8wYk' };
/** 含稅總額拆出 5% 營業稅 */
function splitTax(total) {
    const untaxed = Math.round(total / 1.05);
    return { untaxed, tax: total - untaxed };
}
const fetchJson = async (url, init) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
        const r = await fetch(url, { ...init, signal: ctl.signal });
        const text = await r.text();
        try {
            return JSON.parse(text);
        }
        catch {
            throw new ProviderError(`平台回應格式不正確（HTTP ${r.status}）`, text.slice(0, 500));
        }
    }
    catch (e) {
        if (e instanceof ProviderError)
            throw e;
        throw new ProviderError(`電子發票平台連線失敗：${e.name === 'AbortError' ? '逾時' : e.message}`);
    }
    finally {
        clearTimeout(timer);
    }
};
const ymd = (d) => new Date(d.getTime() + 8 * 3600e3).toISOString().slice(0, 10);
const parseTaipei = (s) => new Date(`${s.replace(' ', 'T')}+08:00`);
// ── 綠界 ─────────────────────────────────────────────────
// Data = base64(AES-128-CBC(urlencode(JSON)))，key/iv 為 HashKey/HashIV
function ecpayUrlEncode(s) {
    // 綠界依 .NET HttpUtility.UrlEncode：空白為 +，其餘同 encodeURIComponent（另外編 !'()*）
    return encodeURIComponent(s).replace(/%20/g, '+').replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
class EcpayProvider {
    constructor(creds, mode) {
        this.creds = creds;
        this.mode = mode;
        this.key = 'ECPAY';
        this.label = '綠界 ECPay';
    }
    get host() { return this.mode === 'LIVE' ? 'https://einvoice.ecpay.com.tw' : 'https://einvoice-stage.ecpay.com.tw'; }
    encrypt(o) {
        const c = crypto_1.default.createCipheriv('aes-128-cbc', Buffer.from(this.creds.hashKey), Buffer.from(this.creds.hashIV));
        return Buffer.concat([c.update(ecpayUrlEncode(JSON.stringify(o)), 'utf8'), c.final()]).toString('base64');
    }
    decrypt(s) {
        const d = crypto_1.default.createDecipheriv('aes-128-cbc', Buffer.from(this.creds.hashKey), Buffer.from(this.creds.hashIV));
        const plain = Buffer.concat([d.update(Buffer.from(s, 'base64')), d.final()]).toString('utf8');
        return JSON.parse(decodeURIComponent(plain.replace(/\+/g, ' ')));
    }
    async call(path, data) {
        const MerchantID = this.creds.merchantId;
        const body = { MerchantID, RqHeader: { Timestamp: Math.floor(Date.now() / 1000) }, Data: this.encrypt({ MerchantID, ...data }) };
        const res = await fetchJson(`${this.host}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (Number(res.TransCode) !== 1)
            throw new ProviderError(`綠界：${res.TransMsg || '連線驗證失敗，請確認商店代號與金鑰'}`, res);
        let out;
        try {
            out = this.decrypt(String(res.Data));
        }
        catch {
            throw new ProviderError('綠界回應無法解密，請確認 HashKey／HashIV', res);
        }
        return out;
    }
    async must(path, data) {
        const out = await this.call(path, data);
        if (Number(out.RtnCode) !== 1)
            throw new ProviderError(`綠界：${out.RtnMsg || `錯誤代碼 ${out.RtnCode}`}`, out);
        return out;
    }
    async test() {
        await this.call('/B2CInvoice/CheckLoveCode', { LoveCode: '168001' });
        return '連線成功';
    }
    async checkBuyer(b) {
        if (b.carrierType === 'PHONE' && b.carrierNum) {
            const r = await this.call('/B2CInvoice/CheckBarcode', { BarCode: b.carrierNum });
            if (Number(r.RtnCode) === 1 && r.IsExist === 'N')
                return `手機條碼 ${b.carrierNum} 不存在，請跟房客確認`;
        }
        if (b.loveCode) {
            const r = await this.call('/B2CInvoice/CheckLoveCode', { LoveCode: b.loveCode });
            if (Number(r.RtnCode) === 1 && r.IsExist === 'N')
                return `愛心碼 ${b.loveCode} 不存在`;
        }
        return null;
    }
    items(items) {
        return items.map((it, i) => ({
            ItemSeq: i + 1, ItemName: it.name.slice(0, 100), ItemCount: it.qty, ItemWord: '式',
            ItemPrice: it.unitPrice, ItemTaxType: '1', ItemAmount: it.amount,
        }));
    }
    async issue(x) {
        const b = x.buyer;
        const company = b.type === 'COMPANY';
        const carrier = !company && !b.loveCode && b.carrierType ? { MEMBER: '1', CERT: '2', PHONE: '3' }[b.carrierType] : '';
        const print = company || (!carrier && !b.loveCode && !b.email) ? '1' : '0';
        const out = await this.must('/B2CInvoice/Issue', {
            RelateNumber: x.relateNo,
            CustomerID: '',
            CustomerIdentifier: company ? b.ubn ?? '' : '',
            CustomerName: b.name.slice(0, 60),
            CustomerAddr: b.address ?? '',
            CustomerPhone: (b.phone ?? '').replace(/[^0-9]/g, '').slice(0, 20),
            CustomerEmail: b.email ?? '',
            ClearanceMark: '',
            Print: print,
            Donation: !company && b.loveCode ? '1' : '0',
            LoveCode: !company && b.loveCode ? b.loveCode : '',
            CarrierType: carrier,
            CarrierNum: carrier && carrier !== '1' ? b.carrierNum ?? '' : '',
            TaxType: '1',
            SalesAmount: x.total,
            InvoiceRemark: (x.remark ?? '').slice(0, 200),
            Items: this.items(x.items),
            InvType: '07',
            vat: '1',
        });
        return { invoiceNo: String(out.InvoiceNo), randomNum: String(out.RandomNumber ?? ''), invoiceDate: parseTaipei(String(out.InvoiceDate)), raw: out };
    }
    async void(invoiceNo, invoiceDate, reason) {
        return this.must('/B2CInvoice/Invalid', { InvoiceNo: invoiceNo, InvoiceDate: ymd(invoiceDate), Reason: reason.slice(0, 20) });
    }
    async allowance(x) {
        const out = await this.must('/B2CInvoice/Allowance', {
            InvoiceNo: x.invoiceNo, InvoiceDate: ymd(x.invoiceDate),
            AllowanceNotify: x.buyer.email ? 'E' : 'N',
            CustomerName: x.buyer.name.slice(0, 60), NotifyMail: x.buyer.email ?? '', NotifyPhone: '',
            AllowanceAmount: x.total, Items: this.items(x.items),
        });
        return { allowanceNo: String(out.IA_Allow_No), remain: out.IA_Remain_Allowance_Amt != null ? Number(out.IA_Remain_Allowance_Amt) : null, raw: out };
    }
    async query(relateNo) {
        const out = await this.call('/B2CInvoice/GetIssue', { RelateNumber: relateNo });
        if (Number(out.RtnCode) !== 1 || !out.IIS_Number)
            return null;
        return { invoiceNo: String(out.IIS_Number), randomNum: String(out.IIS_Random_Number ?? ''), invoiceDate: parseTaipei(String(out.IIS_Create_Date)), raw: out };
    }
    async voidAllowance(invoiceNo, allowanceNo, reason) {
        return this.must('/B2CInvoice/AllowanceInvalid', { InvoiceNo: invoiceNo, AllowanceNo: allowanceNo, Reason: reason.slice(0, 20) });
    }
}
exports.EcpayProvider = EcpayProvider;
// ── ezPay ────────────────────────────────────────────────
// PostData_ = hex(AES-256-CBC(querystring))，補位以 32 bytes 為區塊（官方範例）
class EzpayProvider {
    constructor(creds, mode) {
        this.creds = creds;
        this.mode = mode;
        this.key = 'EZPAY';
        this.label = 'ezPay 簡單付';
    }
    get host() { return this.mode === 'LIVE' ? 'https://inv.ezpay.com.tw' : 'https://cinv.ezpay.com.tw'; }
    encrypt(params) {
        const plain = Buffer.from(new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString(), 'utf8');
        const pad = 32 - (plain.length % 32);
        const padded = Buffer.concat([plain, Buffer.alloc(pad, pad)]);
        const c = crypto_1.default.createCipheriv('aes-256-cbc', Buffer.from(this.creds.hashKey), Buffer.from(this.creds.hashIV));
        c.setAutoPadding(false);
        return Buffer.concat([c.update(padded), c.final()]).toString('hex');
    }
    decrypt(hex) {
        const d = crypto_1.default.createDecipheriv('aes-256-cbc', Buffer.from(this.creds.hashKey), Buffer.from(this.creds.hashIV));
        d.setAutoPadding(false);
        const buf = Buffer.concat([d.update(Buffer.from(hex, 'hex')), d.final()]);
        return buf.subarray(0, buf.length - buf[buf.length - 1]).toString('utf8');
    }
    async call(path, params) {
        const form = new URLSearchParams({
            MerchantID_: this.creds.merchantId,
            PostData_: this.encrypt({ RespondType: 'JSON', TimeStamp: Math.floor(Date.now() / 1000), ...params }),
        });
        const res = await fetchJson(`${this.host}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
        let result = {};
        if (typeof res.Result === 'string' && res.Result) {
            try {
                result = JSON.parse(res.Result);
            }
            catch { /* 有些錯誤 Result 不是 JSON */ }
        }
        else if (res.Result && typeof res.Result === 'object')
            result = res.Result;
        return { status: String(res.Status), message: String(res.Message ?? ''), result, raw: res };
    }
    async must(path, params) {
        const r = await this.call(path, params);
        if (r.status !== 'SUCCESS')
            throw new ProviderError(`ezPay：${r.message || r.status}（${r.status}）`, r.raw);
        return r;
    }
    async test() {
        // 查一張不存在的發票：金鑰錯誤會回 KEY／MER 開頭的代碼，其他（查無資料）代表金鑰正確
        const r = await this.call('/Api/invoice_search', { Version: '1.3', SearchType: '1', MerchantOrderNo: `RMTEST${Date.now()}`, TotalAmt: 1, InvoiceNumber: '', RandomNum: '' });
        if (r.status === 'SUCCESS' || !/^(KEY|MER|INV1000[12])/.test(r.status))
            return '連線成功';
        throw new ProviderError(`ezPay：${r.message || r.status}（${r.status}）`, r.raw);
    }
    itemFields(items, untaxedPrices) {
        const conv = (n) => (untaxedPrices ? Math.round(n / 1.05) : n);
        return {
            ItemName: items.map((i) => i.name.replace(/\|/g, '／').slice(0, 30)).join('|'),
            ItemCount: items.map((i) => i.qty).join('|'),
            ItemUnit: items.map(() => '式').join('|'),
            ItemPrice: items.map((i) => conv(i.unitPrice)).join('|'),
            ItemAmt: items.map((i) => conv(i.amount)).join('|'),
        };
    }
    async issue(x) {
        const b = x.buyer;
        const company = b.type === 'COMPANY';
        const { untaxed, tax } = splitTax(x.total);
        const carrier = !company && !b.loveCode && b.carrierType ? { PHONE: '0', CERT: '1', MEMBER: '2' }[b.carrierType] : '';
        const print = company || (!carrier && !b.loveCode) ? 'Y' : 'N';
        // B2B 明細用未稅價，B2C 用含稅價；未稅合計若因四捨五入差 1 元，ezPay 以 Amt 為準
        const r = await this.must('/Api/invoice_issue', {
            Version: '1.5', TransNum: '', MerchantOrderNo: x.relateNo, Status: '1',
            Category: company ? 'B2B' : 'B2C',
            BuyerName: b.name.slice(0, 60), BuyerUBN: company ? b.ubn ?? '' : '', BuyerAddress: b.address ?? '', BuyerEmail: b.email ?? '',
            CarrierType: carrier, CarrierNum: carrier === '2' ? (b.carrierNum || b.email || '') : carrier ? b.carrierNum ?? '' : '',
            LoveCode: !company && b.loveCode ? b.loveCode : '', PrintFlag: print,
            TaxType: '1', TaxRate: 5, Amt: untaxed, TaxAmt: tax, TotalAmt: x.total,
            ...this.itemFields(x.items, company),
            Comment: (x.remark ?? '').slice(0, 200),
        });
        const res = r.result;
        return { invoiceNo: String(res.InvoiceNumber), randomNum: String(res.RandomNum ?? ''), invoiceDate: res.CreateTime ? parseTaipei(String(res.CreateTime)) : new Date(), raw: r.raw };
    }
    async void(invoiceNo, _date, reason) {
        return (await this.must('/Api/invoice_invalid', { Version: '1.0', InvoiceNumber: invoiceNo, InvalidReason: reason.slice(0, 20) })).raw;
    }
    async allowance(x) {
        const { tax } = splitTax(x.total);
        const itemTax = x.items.map((i) => i.amount - Math.round(i.amount / 1.05));
        // 明細稅額加總要等於總稅額：差額補在最後一列
        itemTax[itemTax.length - 1] += tax - itemTax.reduce((s, n) => s + n, 0);
        const r = await this.must('/Api/allowance_issue', {
            Version: '1.3', InvoiceNo: x.invoiceNo, MerchantOrderNo: x.relateNo,
            ...this.itemFields(x.items, true),
            ItemTaxAmt: itemTax.join('|'), TotalAmt: x.total, BuyerEmail: x.buyer.email ?? '', Status: '1',
        });
        return { allowanceNo: String(r.result.AllowanceNo), remain: r.result.RemainAmt != null ? Number(r.result.RemainAmt) : null, raw: r.raw };
    }
    async query(relateNo, total) {
        const r = await this.call('/Api/invoice_search', { Version: '1.3', SearchType: '1', MerchantOrderNo: relateNo, TotalAmt: total, InvoiceNumber: '', RandomNum: '' });
        if (r.status !== 'SUCCESS' || !r.result.InvoiceNumber)
            return null;
        return { invoiceNo: String(r.result.InvoiceNumber), randomNum: String(r.result.RandomNum ?? ''), invoiceDate: r.result.CreateTime ? parseTaipei(String(r.result.CreateTime)) : new Date(), raw: r.raw };
    }
    async voidAllowance(_invoiceNo, allowanceNo, reason) {
        return (await this.must('/Api/allowanceInvalid', { Version: '1.0', AllowanceNo: allowanceNo, InvalidReason: reason.slice(0, 20) })).raw;
    }
}
exports.EzpayProvider = EzpayProvider;
function makeProvider(key, creds, mode) {
    return key === 'ECPAY' ? new EcpayProvider(creds, mode) : new EzpayProvider(creds, mode);
}
