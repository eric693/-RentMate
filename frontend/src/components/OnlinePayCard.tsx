import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, CheckCircle2, XCircle, Copy, Check } from 'lucide-react';
import api from '../api/client';

// 設定 → 帳號設定：房客線上繳費（綠界 ECPay）

interface Gw {
  mode: 'TEST' | 'LIVE'; merchantId: string; hashKey: string; hashIV: string; hasCreds: boolean;
  enabled: boolean; methods: string[]; prepaidTopup: boolean;
  testOk: boolean | null; testedAt: string | null; testMessage: string | null; notifyUrl: string;
}
const METHODS = [['CREDIT', '信用卡'], ['ATM', 'ATM 轉帳（虛擬帳號）'], ['CVS', '超商代碼']] as const;
// 綠界公開的測試特店，只能在測試環境用，不會真的扣款
const ECPAY_TEST = { merchantId: '3002607', hashKey: 'pwFHCqoQZGmho4w6', hashIV: 'EkRm7iFT261dpevs' };

export default function OnlinePayCard() {
  const [gw, setGw] = useState<Gw | null>(null);
  const [f, setF] = useState({ merchantId: '', hashKey: '', hashIV: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  function load() { api.get('/payment-gateway').then((r) => { setGw(r.data); setF({ merchantId: r.data.merchantId, hashKey: '', hashIV: '' }); }); }
  useEffect(load, []);
  if (!gw) return null;

  async function save(patch: Partial<Gw> & { hashKey?: string; hashIV?: string } = {}) {
    setBusy(true); setMsg(null);
    try {
      const body = { mode: gw!.mode, enabled: gw!.enabled, methods: gw!.methods, prepaidTopup: gw!.prepaidTopup, merchantId: f.merchantId, hashKey: f.hashKey || undefined, hashIV: f.hashIV || undefined, ...patch };
      const r = await api.put('/payment-gateway', body);
      setGw(r.data); setF({ merchantId: r.data.merchantId, hashKey: '', hashIV: '' });
      setMsg({ ok: true, text: '已儲存' });
    } catch (e: any) { setMsg({ ok: false, text: e?.response?.data?.error ?? '儲存失敗' }); }
    setBusy(false);
  }
  async function test() {
    setBusy(true); setMsg(null);
    try { const r = await api.post('/payment-gateway/test'); setMsg({ ok: r.data.ok, text: r.data.message }); load(); }
    catch (e: any) { setMsg({ ok: false, text: e?.response?.data?.error ?? '測試失敗' }); }
    setBusy(false);
  }
  const toggleMethod = (m: string) => setGw({ ...gw, methods: gw.methods.includes(m) ? gw.methods.filter((x) => x !== m) : [...gw.methods, m] });

  return (
    <div className="card" data-testid="online-pay-card">
      <div className="flex items-start justify-between gap-2 mb-1">
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><CreditCard className="w-4 h-4 text-brand" />房客線上繳費（綠界）</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full ${gw.enabled ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{gw.enabled ? (gw.mode === 'TEST' ? '已開啟・測試環境' : '已開啟') : '未開啟'}</span>
      </div>
      <p className="text-xs text-gray-500 mb-4">房客在付款連結選帳單，用信用卡、ATM 或超商代碼付款，付款成功系統自動入帳、開收據。錢直接進您的綠界帳戶（手續費依您和綠界的合約）。</p>

      <div className="space-y-3">
        <div className="flex gap-1 bg-gray-50 rounded-xl p-1 w-fit">
          {(['TEST', 'LIVE'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setGw({ ...gw, mode: m })} className={`px-3 py-1 rounded-lg text-xs font-medium ${gw.mode === m ? 'bg-white shadow-sm text-gray-800' : 'text-gray-500'}`}>{m === 'TEST' ? '測試環境（不會扣款）' : '正式環境'}</button>
          ))}
        </div>
        <div className="grid sm:grid-cols-3 gap-2">
          <label className="block text-xs text-gray-500">特店編號 MerchantID<input className="input mt-1" value={f.merchantId} onChange={(e) => setF({ ...f, merchantId: e.target.value.trim() })} inputMode="numeric" /></label>
          <label className="block text-xs text-gray-500">HashKey<input className="input mt-1" value={f.hashKey} placeholder={gw.hashKey || '未設定'} onChange={(e) => setF({ ...f, hashKey: e.target.value.trim() })} autoComplete="off" /></label>
          <label className="block text-xs text-gray-500">HashIV<input className="input mt-1" value={f.hashIV} placeholder={gw.hashIV || '未設定'} onChange={(e) => setF({ ...f, hashIV: e.target.value.trim() })} autoComplete="off" /></label>
        </div>
        <p className="text-xs text-gray-400">
          在綠界廠商後台「系統開發管理 → 系統介接設定」可以看到這三個值；金鑰加密保存，畫面只顯示遮罩，留白表示不變。
          {gw.mode === 'TEST' && <> 還沒申請可先 <button type="button" className="text-brand underline" onClick={() => { setF(ECPAY_TEST); }}>填入綠界測試帳號</button> 試用（測試信用卡 4311-9522-2222-2222，驗證碼 1234）。</>}
        </p>

        <div>
          <div className="text-xs text-gray-500 mb-1">開放的付款方式</div>
          <div className="flex flex-wrap gap-3">
            {METHODS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" className="accent-brand" checked={gw.methods.includes(k)} onChange={() => toggleMethod(k)} />{l}</label>
            ))}
          </div>
          <p className="text-xs text-gray-400 mt-1">ATM 會給房客一組 3 天內有效的虛擬帳號；超商代碼限 33～20,000 元。要先在綠界開通對應的付款方式。</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" className="accent-brand" checked={gw.prepaidTopup} onChange={(e) => setGw({ ...gw, prepaidTopup: e.target.checked })} />開放房客線上儲值預付電費（有啟用預付電表的房間）</label>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-800"><input type="checkbox" className="accent-brand" checked={gw.enabled} onChange={(e) => setGw({ ...gw, enabled: e.target.checked })} />開啟線上繳費（房客付款連結會出現「線上繳費」）</label>

        <div className="flex gap-2 flex-wrap items-center">
          <button onClick={() => save()} disabled={busy} className="btn-primary text-sm disabled:opacity-50">儲存</button>
          <button onClick={test} disabled={busy || !gw.hasCreds} className="btn-secondary text-sm disabled:opacity-50">測試連線</button>
          <Link to="/finance/online" className="text-xs text-brand ml-auto">看線上繳費紀錄 ›</Link>
        </div>
        {msg && <div className={`text-sm flex items-center gap-1.5 ${msg.ok ? 'text-green-600' : 'text-red-500'}`}>{msg.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}{msg.text}</div>}
        {!msg && gw.testedAt && <div className={`text-xs ${gw.testOk ? 'text-green-600' : 'text-red-500'}`}>上次測試（{new Date(gw.testedAt).toLocaleString('zh-TW')}）：{gw.testMessage}</div>}
        {gw.mode === 'LIVE' && gw.enabled && <p className="text-xs text-orange-600">正式環境會真的扣款，請先用測試環境走一次流程。</p>}
        <div className="text-xs text-gray-400 bg-warm rounded-lg px-3 py-2 flex items-center gap-2">
          <span className="truncate">付款結果通知網址（系統自動帶給綠界，不用另外設定）：{gw.notifyUrl}</span>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(gw.notifyUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }} aria-label="複製">{copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}</button>
        </div>
      </div>
    </div>
  );
}
