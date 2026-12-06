import { useEffect, useState } from 'react';
import { X, Copy, Check, Send, ExternalLink } from 'lucide-react';
import api from '../api/client';

export interface BankAccount {
  provider: string;
  bankName: string | null;
  bankCode: string;
  accountNumber: string;
}

const BANK_OPTIONS = [
  { key: 'FUBON', label: '台北富邦銀行（012）' },
  { key: 'ESUN', label: '玉山銀行（808）' },
  { key: 'OTHER', label: '其他銀行' },
];

/** 合約的收款虛擬帳號（銀行配發，填入後顯示在帳單、付款連結與租約書） */
export function BankAccountModal({ contractId, title, current, onClose, onSaved }: {
  contractId: string;
  title: string;
  current: BankAccount | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const real = current && current.provider !== 'SANDBOX' ? current : null;
  const [bank, setBank] = useState(real ? (['FUBON', 'ESUN'].includes(real.provider) ? real.provider : 'OTHER') : 'FUBON');
  const [accountNumber, setAccountNumber] = useState(real?.accountNumber ?? '');
  const [bankName, setBankName] = useState(real?.provider === 'OTHER' ? real.bankName ?? '' : '');
  const [bankCode, setBankCode] = useState(real?.provider === 'OTHER' ? real.bankCode : '');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [fubonNext, setFubonNext] = useState<string | null>(null);

  useEffect(() => {
    if (real) return;
    api.get('/settings/va-config/fubon').then((r) => setFubonNext(r.data?.next ?? null)).catch(() => {});
  }, [real]);

  async function auto() {
    setErr('');
    setSaving(true);
    try {
      const { data } = await api.post(`/contracts/${contractId}/bank-account/auto`, { bank: 'FUBON' });
      alert(`已配發虛擬帳號 ${data.accountNumber}${data.lineSent ? '，並已用 LINE 通知租客。' : '。\n租客還沒綁定 LINE，請另外告知租客這個帳號。'}`);
      onSaved();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '配發失敗');
    } finally {
      setSaving(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      const { data } = await api.put(`/contracts/${contractId}/bank-account`, { bank, accountNumber, bankName, bankCode });
      if (data?.lineSent) alert('已儲存，並已用 LINE 把匯款帳號通知租客。');
      onSaved();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '儲存失敗');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!confirm('移除這份合約的虛擬帳號？帳單會改顯示設定頁的收款帳戶。')) return;
    await api.delete(`/contracts/${contractId}/bank-account`);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <form onSubmit={save} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-800">收款虛擬帳號</h2>
            <p className="text-xs text-gray-400">{title}</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-gray-500 bg-warm rounded-xl p-3">
          填入銀行配發給這位租客的虛擬帳號。之後的帳單、付款連結和租約書都會顯示這個帳號；
          匯入銀行對帳單時，匯進這個帳號的錢會自動銷到這份合約。
        </p>
        <label className="block">
          <span className="text-xs text-gray-500">銀行</span>
          <select className="input mt-1" value={bank} onChange={(e) => setBank(e.target.value)}>
            {BANK_OPTIONS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </select>
        </label>
        {bank === 'FUBON' && !real && fubonNext && (
          <div className="flex items-center justify-between gap-2 border border-brand/20 bg-brand/5 rounded-xl p-3">
            <div className="text-xs text-gray-600">
              依設定頁的富邦規則自動配發<br />
              <span className="font-mono tracking-wider text-gray-800">{fubonNext}</span>
            </div>
            <button type="button" onClick={auto} disabled={saving} className="btn-primary text-sm whitespace-nowrap disabled:opacity-60">自動配發</button>
          </div>
        )}
        {bank === 'OTHER' && (
          <div className="flex gap-2">
            <label className="block flex-1">
              <span className="text-xs text-gray-500">銀行名稱</span>
              <input className="input mt-1" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="例：國泰世華" />
            </label>
            <label className="block w-28">
              <span className="text-xs text-gray-500">銀行代碼</span>
              <input className="input mt-1" inputMode="numeric" maxLength={3} value={bankCode} onChange={(e) => setBankCode(e.target.value.replace(/\D/g, ''))} placeholder="013" />
            </label>
          </div>
        )}
        <label className="block">
          <span className="text-xs text-gray-500">虛擬帳號</span>
          <input
            className="input mt-1 font-mono tracking-wider"
            inputMode="numeric"
            maxLength={20}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="8～16 位數字"
            required
          />
        </label>
        {err && <p className="text-sm text-red-500">{err}</p>}
        <div className="flex gap-2 pt-1">
          {real && <button type="button" onClick={remove} className="text-sm px-3 py-2 border border-red-100 text-red-500 rounded-xl hover:bg-red-50">移除</button>}
          <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button type="submit" disabled={saving} className="btn-primary flex-1 disabled:opacity-60">{saving ? '儲存中...' : '儲存'}</button>
        </div>
      </form>
    </div>
  );
}

interface Statement {
  tenantName: string;
  lineBound: boolean;
  room: string;
  total: number;
  account: string | null;
  url: string;
  text: string;
  items: { rentRecordId: string }[];
}

/** 帳單預覽：LINE 傳給租客，或複製文字自己轉傳 */
export function StatementModal({ contractId, onClose }: { contractId: string; onClose: () => void }) {
  const [st, setSt] = useState<Statement | null>(null);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    api.get(`/contracts/${contractId}/statement`).then((r) => setSt(r.data)).catch(() => setMsg('無法產生帳單'));
  }, [contractId]);

  async function send() {
    setSending(true);
    try {
      const { data } = await api.post(`/contracts/${contractId}/statement/send`);
      setMsg(data.lineSent ? '✅ 已用 LINE 傳給租客' : '⚠️ 傳送失敗，請複製文字自行轉傳');
    } finally {
      setSending(false);
    }
  }

  async function copy() {
    if (!st) return;
    try {
      await navigator.clipboard.writeText(st.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt('請複製以下內容：', st.text);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-800">租金帳單{st ? `・${st.room} ${st.tenantName}` : ''}</h2>
          <button onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>
        {!st ? (
          <div className="text-sm text-gray-400 py-8 text-center">{msg || '產生中...'}</div>
        ) : (
          <>
            <pre className="whitespace-pre-wrap font-sans text-sm text-gray-800 bg-warm rounded-xl p-4 max-h-80 overflow-y-auto">{st.text}</pre>
            {!st.account && st.items.length > 0 && (
              <p className="text-xs text-orange-600">
                還沒設定匯款帳號：請在合約卡片按「收款帳號」填虛擬帳號，或到「設定 → 收款帳戶」填一般帳戶。
              </p>
            )}
            {msg && <p className="text-sm">{msg}</p>}
            <div className="flex gap-2">
              <a href={st.url} target="_blank" rel="noreferrer" className="text-sm px-3 py-2 border border-gray-200 rounded-xl text-gray-600 flex items-center gap-1 hover:border-brand hover:text-brand">
                <ExternalLink className="w-4 h-4" />租客畫面
              </a>
              <button onClick={copy} className="flex-1 text-sm border border-brand text-brand rounded-xl py-2 flex items-center justify-center gap-1 hover:bg-brand/5">
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? '已複製' : '複製文字'}
              </button>
              <button
                onClick={send}
                disabled={!st.lineBound || sending}
                title={st.lineBound ? '' : '租客還沒綁定 LINE'}
                className="flex-1 text-sm bg-brand text-white rounded-xl py-2 flex items-center justify-center gap-1 hover:bg-brand-dark disabled:opacity-50"
              >
                <Send className="w-4 h-4" />{st.lineBound ? (sending ? '傳送中...' : 'LINE 傳送') : '未綁 LINE'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 一鍵寄出所有有未繳款項的帳單 */
export function SendAllStatementsButton({ className = '' }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ total: number; sent: number; notSent: { tenantName: string; room: string; text: string }[] } | null>(null);

  async function run() {
    if (!confirm('把帳單（未繳金額＋匯款帳號＋付款連結）用 LINE 傳給所有還有未繳款項的租客？')) return;
    setBusy(true);
    try {
      const { data } = await api.post('/statements/send-all');
      setResult(data);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button onClick={run} disabled={busy} className={`text-sm flex items-center gap-1.5 border border-brand text-brand rounded-xl px-3 py-2 hover:bg-brand/5 disabled:opacity-50 ${className}`}>
        <Send className="w-4 h-4" />{busy ? '寄送中...' : '寄出全部帳單'}
      </button>
      {result && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-gray-800">帳單寄送結果</h2>
              <button onClick={() => setResult(null)} className="text-gray-400"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-sm text-gray-600">
              共 {result.total} 位有未繳款項，已用 LINE 傳送 {result.sent} 位。
              {result.notSent.length > 0 && `以下 ${result.notSent.length} 位沒綁 LINE（或傳送失敗），請複製帳單自行轉傳：`}
            </p>
            {result.notSent.map((n, i) => (
              <div key={i} className="border border-gray-100 rounded-xl p-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-gray-800">{n.room} {n.tenantName}</span>
                  <button onClick={() => navigator.clipboard?.writeText(n.text)} className="text-xs text-brand flex items-center gap-1">
                    <Copy className="w-3.5 h-3.5" />複製
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-gray-600 max-h-32 overflow-y-auto">{n.text}</pre>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
