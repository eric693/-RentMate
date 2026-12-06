import { useMemo, useState } from 'react';
import { X, RefreshCw, Copy, Check, DoorOpen } from 'lucide-react';
import api from '../api/client';
import { Contract } from '../types';

// 續約／不續約（後台）。LINE 上的續約卡片按「自訂條件續約」也會開到這裡。

const DAY = 864e5;
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const ymd = (d: Date) => d.toLocaleDateString('zh-TW', { timeZone: 'UTC' });
const raised = (rent: number, pct: number) => Math.round((rent * (1 + pct / 100)) / 100) * 100;

function monthsOf(c: Contract) {
  const m = Math.round((new Date(c.endDate).getTime() - new Date(c.startDate).getTime() + DAY) / (30.44 * DAY));
  return m >= 1 && m <= 60 ? m : 12;
}

export default function RenewModal({ contract: c, onClose, onDone }: { contract: Contract; onClose: () => void; onDone: () => void }) {
  const rent0 = Number(c.monthlyRent);
  const [mode, setMode] = useState<'renew' | 'decline'>('renew');
  const [rent, setRent] = useState(String(rent0));
  const [months, setMonths] = useState(String(monthsOf(c)));
  const [dueDay, setDueDay] = useState(String(c.rentDueDay));
  const [deposit, setDeposit] = useState(String(Number(c.depositAmount)));
  const [sendInvite, setSendInvite] = useState(true);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ signUrl: string; sent: boolean } | null>(null);
  const [declined, setDeclined] = useState<{ tenantNotified: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const period = useMemo(() => {
    const start = new Date(new Date(c.endDate).getTime() + DAY);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + (Number(months) || 12));
    end.setTime(end.getTime() - DAY);
    return { start, end };
  }, [c.endDate, months]);

  const room = `${c.unit?.property?.name ?? ''} ${c.unit?.unitNumber ?? ''}`.trim();

  async function renew() {
    setBusy(true); setErr('');
    try {
      const { data } = await api.post(`/contracts/${c.id}/renew`, { monthlyRent: rent, months, rentDueDay: dueDay, depositAmount: deposit, sendInvite });
      setResult({ signUrl: data.signUrl, sent: data.sent });
      onDone();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '續約失敗');
    } finally { setBusy(false); }
  }
  async function decline() {
    setBusy(true); setErr('');
    try {
      const { data } = await api.post(`/contracts/${c.id}/decline-renewal`, { notifyTenant: notify });
      setDeclined({ tenantNotified: data.tenantNotified });
      onDone();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '設定失敗');
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-800">續約</h2>
            <p className="text-xs text-gray-400 mt-0.5">{room}・{c.tenant?.name}・到期日 {ymd(new Date(c.endDate))}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>

        {result ? (
          <div className="p-5 space-y-3">
            <div className="bg-green-50 text-green-700 rounded-xl p-3 text-sm">
              已建立續約：{ymd(period.start)}～{ymd(period.end)}，月租 {NT(Number(rent))}。<br />
              {result.signUrl ? (result.sent ? '簽署連結已用 LINE 傳給租客。' : '租客沒綁 LINE，請複製下方連結傳給租客。') : '尚未傳簽署連結，之後可在合約卡片按「邀請簽署」。'}
            </div>
            {result.signUrl && !result.sent && (
              <div className="flex gap-2">
                <input readOnly value={result.signUrl} className="input text-xs flex-1" />
                <button onClick={() => { navigator.clipboard.writeText(result.signUrl); setCopied(true); }} className="btn-primary text-sm flex items-center gap-1">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? '已複製' : '複製'}
                </button>
              </div>
            )}
            <p className="text-xs text-gray-500">新合約會顯示為「待生效（續約）」，起租日當天自動生效：舊約轉為到期、虛擬帳號移到新約、開始產生帳單。</p>
            <button onClick={onClose} className="btn-primary w-full">好</button>
          </div>
        ) : declined ? (
          <div className="p-5 space-y-3">
            <div className="bg-warm rounded-xl p-3 text-sm text-gray-700">
              已設定不續約。行事曆已排好「退租點交」（{ymd(new Date(c.endDate))} 10:00）與「刊登空房」提醒。
              {notify && <><br />{declined.tenantNotified ? '已用 LINE 通知租客。' : '租客沒綁 LINE，請自行告知。'}</>}
            </div>
            <button onClick={onClose} className="btn-primary w-full">好</button>
          </div>
        ) : (
          <>
            <div className="px-5 pt-4 flex gap-1">
              <button onClick={() => setMode('renew')} className={`flex-1 text-sm py-2 rounded-xl flex items-center justify-center gap-1.5 ${mode === 'renew' ? 'bg-brand text-white' : 'bg-gray-50 text-gray-500'}`}><RefreshCw className="w-4 h-4" />續約</button>
              <button onClick={() => setMode('decline')} className={`flex-1 text-sm py-2 rounded-xl flex items-center justify-center gap-1.5 ${mode === 'decline' ? 'bg-red-500 text-white' : 'bg-gray-50 text-gray-500'}`}><DoorOpen className="w-4 h-4" />不續約</button>
            </div>
            {mode === 'renew' ? (
              <div className="p-5 space-y-3">
                <label className="block"><span className="text-xs text-gray-500">新月租金</span>
                  <input type="number" className="input mt-1 text-base" value={rent} onChange={(e) => setRent(e.target.value)} min={1} />
                </label>
                <div className="flex gap-1.5 flex-wrap">
                  {[0, 3, 5].map((p) => {
                    const v = p ? raised(rent0, p) : rent0;
                    return <button key={p} type="button" onClick={() => setRent(String(v))} className={`text-xs px-2.5 py-1 rounded-full border ${Number(rent) === v ? 'bg-brand text-white border-brand' : 'border-gray-200 text-gray-500'}`}>{p ? `調漲 ${p}%・${NT(v)}` : `原租金・${NT(v)}`}</button>;
                  })}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block"><span className="text-xs text-gray-500">租期（月）</span><input type="number" className="input mt-1" value={months} onChange={(e) => setMonths(e.target.value)} min={1} max={60} /></label>
                  <label className="block"><span className="text-xs text-gray-500">繳租日</span><input type="number" className="input mt-1" value={dueDay} onChange={(e) => setDueDay(e.target.value)} min={1} max={31} /></label>
                  <label className="block"><span className="text-xs text-gray-500">押金</span><input type="number" className="input mt-1" value={deposit} onChange={(e) => setDeposit(e.target.value)} min={0} /></label>
                </div>
                <div className="bg-warm rounded-xl p-3 text-sm text-gray-700">新租期：<strong>{ymd(period.start)}～{ymd(period.end)}</strong></div>
                <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={sendInvite} onChange={(e) => setSendInvite(e.target.checked)} />建立後用 LINE 傳簽署連結給租客</label>
                {err && <p className="text-sm text-red-500">{err}</p>}
                <button onClick={renew} disabled={busy} className="btn-primary w-full disabled:opacity-60">{busy ? '建立中...' : '建立續約'}</button>
              </div>
            ) : (
              <div className="p-5 space-y-3">
                <p className="text-sm text-gray-600">租約到期（{ymd(new Date(c.endDate))}）後不再續約。系統會在行事曆排好「退租點交」與「刊登空房」提醒。</p>
                <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />用 LINE 通知租客到期日與點交時間</label>
                {err && <p className="text-sm text-red-500">{err}</p>}
                <button onClick={decline} disabled={busy} className="w-full py-2.5 rounded-xl bg-red-500 text-white text-sm font-medium disabled:opacity-60">{busy ? '處理中...' : '確定不續約'}</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
