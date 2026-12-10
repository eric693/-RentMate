// 綠界 ECPay 全方位金流（AIO）：產生結帳表單、驗證回傳的 CheckMacValue、查詢訂單（測試連線用）。
// 文件：https://developers.ecpay.com.tw/?p=2509
import crypto from 'crypto';

export const ECPAY_HOST = { TEST: 'https://payment-stage.ecpay.com.tw', LIVE: 'https://payment.ecpay.com.tw' } as const;
export type Mode = keyof typeof ECPAY_HOST;
export interface Creds { merchantId: string; hashKey: string; hashIV: string }

/** 綠界用 .NET 的 UrlEncode 規則：小寫、空白變 +、這幾個符號不編碼 */
function dotnetEncode(s: string) {
  return encodeURIComponent(s).toLowerCase()
    .replace(/%20/g, '+').replace(/%2d/g, '-').replace(/%5f/g, '_').replace(/%2e/g, '.')
    .replace(/%21/g, '!').replace(/%2a/g, '*').replace(/%28/g, '(').replace(/%29/g, ')');
}

export function checkMac(params: Record<string, string | number>, hashKey: string, hashIV: string) {
  const body = Object.keys(params)
    .filter((k) => k !== 'CheckMacValue')
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0))
    .map((k) => `${k}=${params[k]}`).join('&');
  return crypto.createHash('sha256').update(dotnetEncode(`HashKey=${hashKey}&${body}&HashIV=${hashIV}`)).digest('hex').toUpperCase();
}

export function verifyMac(params: Record<string, string>, hashKey: string, hashIV: string) {
  const got = String(params.CheckMacValue ?? '');
  const want = checkMac(params, hashKey, hashIV);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** 台北時間 yyyy/MM/dd HH:mm:ss */
export function tradeDate(d = new Date()) {
  const t = new Date(d.getTime() + 8 * 3600_000).toISOString();
  return `${t.slice(0, 10).replace(/-/g, '/')} ${t.slice(11, 19)}`;
}

/** 20 碼內英數字，同一商店不可重複 */
export function newTradeNo() {
  return `RM${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`.slice(0, 20);
}

const CHOOSE: Record<string, string> = { CREDIT: 'Credit', ATM: 'ATM', CVS: 'CVS' };
// 綠界品名不能有這些字元
const cleanText = (s: string, keepHash = false) => s.replace(keepHash ? /[&<>'"\\%]/g : /[#&<>'"\\%]/g, ' ').slice(0, 400);

export function buildCheckout(creds: Creds, mode: Mode, o: {
  tradeNo: string; amount: number; method: string; itemName: string; desc: string;
  returnUrl: string; infoUrl: string; backUrl: string;
}) {
  const p: Record<string, string | number> = {
    MerchantID: creds.merchantId,
    MerchantTradeNo: o.tradeNo,
    MerchantTradeDate: tradeDate(),
    PaymentType: 'aio',
    TotalAmount: o.amount,
    TradeDesc: cleanText(o.desc),
    ItemName: cleanText(o.itemName, true), // # 是綠界的品項分隔
    ReturnURL: o.returnUrl,
    ChoosePayment: CHOOSE[o.method] ?? 'Credit',
    EncryptType: 1,
    ClientBackURL: o.backUrl,
    NeedExtraPaidInfo: 'N',
  };
  if (o.method === 'ATM') { p.ExpireDate = 3; p.PaymentInfoURL = o.infoUrl; }
  if (o.method === 'CVS') { p.StoreExpireDate = 4320; p.PaymentInfoURL = o.infoUrl; }
  p.CheckMacValue = checkMac(p, creds.hashKey, creds.hashIV);
  return { action: `${ECPAY_HOST[mode]}/Cashier/AioCheckOut/V5`, fields: p };
}

/** 查詢訂單；回傳解析後的欄位。拿來測試金鑰：金鑰對的話查不存在的訂單回 TradeStatus=10200047 */
export async function queryTrade(creds: Creds, mode: Mode, tradeNo: string) {
  const p: Record<string, string | number> = { MerchantID: creds.merchantId, MerchantTradeNo: tradeNo, TimeStamp: Math.floor(Date.now() / 1000) };
  p.CheckMacValue = checkMac(p, creds.hashKey, creds.hashIV);
  const r = await fetch(`${ECPAY_HOST[mode]}/Cashier/QueryTradeInfo/V5`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)]))),
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  return Object.fromEntries(new URLSearchParams(text)) as Record<string, string>;
}

export async function testCredentials(creds: Creds, mode: Mode): Promise<{ ok: boolean; message: string }> {
  try {
    const q = await queryTrade(creds, mode, `TEST${Date.now()}`.slice(0, 20));
    if (q.TradeStatus === '10200047') return { ok: true, message: '連線成功，金鑰正確' };
    if (q.TradeStatus === '10200073') return { ok: false, message: 'HashKey 或 HashIV 不正確' };
    if (q.TradeStatus === '10200043' || /MerchantID/i.test(JSON.stringify(q))) return { ok: false, message: '特店編號不正確' };
    return { ok: false, message: `綠界回應：${q.TradeStatus ?? '無法辨識'}（請確認測試／正式環境是否選對）` };
  } catch (e: any) {
    return { ok: false, message: `連不上綠界：${e?.message ?? e}` };
  }
}
