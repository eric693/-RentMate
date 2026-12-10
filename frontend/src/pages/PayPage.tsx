import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Copy, ImagePlus, Landmark, Send, X, Clock, XCircle, CreditCard, Zap } from 'lucide-react';
import api from '../api/client';

interface Outstanding {
  id: string;
  room?: string;
  contractId?: string;
  year: number;
  month: number;
  dueDate: string;
  remaining: number;
  status: string;
}
interface Report {
  id: string;
  amount: number;
  transferDate: string;
  last5: string | null;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  rejectReason: string | null;
  createdAt: string;
}
interface PayData {
  tenantName: string;
  landlordName: string;
  bankInfo: string;
  room: string | null;
  monthlyRent: number | null;
  rooms?: { contractId: string; room: string; monthlyRent: number; bankInfo: string }[];
  online?: { methods: string[]; test: boolean; prepaid: { unitId: string; room: string; balance: number }[] } | null;
  outstanding: Outstanding[];
  reports: Report[];
}

const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const period = (y: number, m: number) => `${y}/${String(m).padStart(2, '0')}`;
const fmt = (n: number) => `NT$${n.toLocaleString()}`;

const METHOD_LABEL: Record<string, string> = { CREDIT: '信用卡', ATM: 'ATM 轉帳', CVS: '超商代碼' };
const METHOD_HINT: Record<string, string> = { CREDIT: '馬上完成', ATM: '取得一組虛擬帳號，3 天內轉帳', CVS: '取得繳費代碼，到超商機台繳' };

/** 把綠界結帳表單送出（整頁跳到綠界） */
function submitToGateway(action: string, fields: Record<string, string | number>) {
  const form = document.createElement('form');
  form.method = 'POST'; form.action = action; form.style.display = 'none';
  for (const [k, v] of Object.entries(fields)) {
    const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = String(v); form.appendChild(i);
  }
  document.body.appendChild(form); form.submit();
}

const STATUS: Record<Report['status'], { label: string; cls: string; icon: typeof Clock }> = {
  PENDING: { label: '等待確認', cls: 'bg-amber-50 text-amber-700', icon: Clock },
  CONFIRMED: { label: '已入帳', cls: 'bg-green-50 text-green-700', icon: CheckCircle2 },
  REJECTED: { label: '未通過', cls: 'bg-red-50 text-red-600', icon: XCircle },
};

// 手機截圖常有好幾 MB，先縮到長邊 1600px 的 JPEG 再上傳
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('無法讀取圖片')); };
    img.src = url;
  });
}

export default function PayPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PayData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [payOnline, setPayOnline] = useState<null | 'RENT' | { unitId: string; room: string }>(null);
  const orderNo = new URLSearchParams(window.location.search).get('order');

  function load() {
    api.get(`/pay/${token}`)
      .then((r) => setData(r.data))
      .catch((e) => setError(e.response?.data?.error ?? '連結無效，請向管理員索取新的付款連結'))
      .finally(() => setLoading(false));
  }
  useEffect(load, [token]);

  if (loading) {
    return <div className="min-h-screen bg-warm flex items-center justify-center text-gray-400 text-sm">載入中...</div>;
  }
  if (error || !data) {
    return (
      <div className="min-h-screen bg-warm flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-8 max-w-sm w-full text-center shadow-sm border border-gray-100">
          <AlertCircle className="w-12 h-12 text-red-400 mx-auto mb-3" />
          <h2 className="font-bold text-gray-800 text-lg mb-2">連結無效</h2>
          <p className="text-gray-500 text-sm">{error}</p>
        </div>
      </div>
    );
  }

  const totalDue = data.outstanding.reduce((s, r) => s + r.remaining, 0);
  const online = data.online ?? null;
  const rooms = data.rooms ?? [];
  const multi = rooms.length > 1;
  // 每間房的收款帳戶一樣就只顯示一次；不一樣（各自的虛擬帳號）就分房間列
  const accounts = multi && new Set(rooms.map((r) => r.bankInfo)).size > 1
    ? rooms.filter((r) => r.bankInfo).map((r) => ({ label: r.room, text: r.bankInfo }))
    : data.bankInfo ? [{ label: '', text: data.bankInfo }] : [];
  const byRoom = rooms.map((rm) => ({ ...rm, items: data.outstanding.filter((o) => o.contractId === rm.contractId) }));

  return (
    <div className="min-h-screen bg-warm py-6 px-4">
      <div className="max-w-md mx-auto space-y-4">
        <div className="text-center">
          <div className="w-12 h-12 bg-brand rounded-2xl flex items-center justify-center mx-auto mb-2 text-white font-bold text-xl">R</div>
          <h1 className="font-bold text-gray-800 text-lg">{data.tenantName} 您好</h1>
          <p className="text-xs text-gray-500">{multi ? `承租 ${rooms.length} 間` : data.room ?? '目前沒有租約'}・管理員 {data.landlordName}</p>
        </div>

        {orderNo && <OrderResult token={token!} tradeNo={orderNo} onPaid={load} />}

        {done && (
          <div className="bg-green-50 border border-green-100 text-green-700 rounded-2xl p-4 text-sm flex gap-2">
            <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
            <div>已送出！管理員對帳後會確認入帳{'，'}有綁定 LINE 的話會收到通知。</div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="text-xs text-gray-500">目前應繳</div>
          <div className="text-3xl font-bold text-gray-800 mt-1">{fmt(totalDue)}</div>
          {multi && (
            <div className="mt-3 space-y-1" data-testid="pay-rooms">
              {byRoom.map((rm) => {
                const due = rm.items.reduce((s, r) => s + r.remaining, 0);
                return (
                  <div key={rm.contractId} className="flex items-center justify-between text-xs bg-warm rounded-lg px-3 py-1.5">
                    <span className="text-gray-700 font-medium">{rm.room}<span className="text-gray-400 font-normal ml-1">月租 {fmt(rm.monthlyRent)}</span></span>
                    <span className={due ? 'text-gray-800 font-semibold' : 'text-green-600'}>{due ? fmt(due) : '已繳清'}</span>
                  </div>
                );
              })}
            </div>
          )}
          {data.outstanding.length > 0 ? (
            <ul className="mt-3 space-y-1.5">
              {data.outstanding.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 text-sm">
                  <span className="text-gray-600 min-w-0">
                    {multi && <span className="text-gray-800 font-medium mr-1">{r.room}</span>}
                    {period(r.year, r.month)} 租金
                    <span className={`text-xs text-gray-400 ${multi ? 'block' : 'ml-1'}`}>
                      （{new Date(r.dueDate).toLocaleDateString('zh-TW')} 到期{r.status === 'PARTIAL' ? '，已繳部分' : ''}）
                    </span>
                  </span>
                  <span className="font-medium text-gray-800 whitespace-nowrap shrink-0">{fmt(r.remaining)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-green-600 mt-2">目前沒有未繳帳單 🎉</p>
          )}
        </div>

        {accounts.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
              <Landmark className="w-4 h-4 text-brand" /> 匯款帳戶{accounts.length > 1 && <span className="text-xs font-normal text-gray-400">（每間房各自的帳號）</span>}
            </div>
            <div className="space-y-2">
              {accounts.map((a, i) => (
                <div key={i}>
                  {a.label && <div className="text-xs text-gray-500 mb-0.5">{a.label}</div>}
                  <pre className="whitespace-pre-wrap font-sans text-sm text-gray-800 bg-warm rounded-xl p-3">{a.text}</pre>
                  <button
                    onClick={() => { navigator.clipboard?.writeText(a.text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
                    className="mt-1 text-xs text-brand flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> {copied ? '已複製' : '複製帳戶資料'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {online && data.outstanding.length > 0 && (
          <button
            onClick={() => setPayOnline('RENT')}
            data-testid="pay-online"
            className="w-full bg-brand text-white rounded-2xl py-4 font-bold text-lg flex items-center justify-center gap-2 shadow-sm hover:bg-brand-dark"
          >
            <CreditCard className="w-5 h-5" /> 線上繳費
            <span className="text-xs font-normal opacity-80">（{online.methods.map((m) => METHOD_LABEL[m]).join('／')}）</span>
          </button>
        )}

        <button
          onClick={() => setShowForm(true)}
          className={online && data.outstanding.length > 0
            ? 'w-full bg-white text-brand border border-brand/30 rounded-2xl py-3 font-semibold flex items-center justify-center gap-2 hover:bg-brand/5'
            : 'w-full bg-brand text-white rounded-2xl py-4 font-bold text-lg flex items-center justify-center gap-2 shadow-sm hover:bg-brand-dark'}
        >
          <Send className="w-5 h-5" /> 我已轉帳{online && data.outstanding.length > 0 && <span className="text-xs font-normal">（自己轉帳後回報）</span>}
        </button>

        {online && online.prepaid.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-5" data-testid="prepaid-topup">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2"><Zap className="w-4 h-4 text-amber-500" /> 預付電費</div>
            <div className="space-y-2">
              {online.prepaid.map((p) => (
                <div key={p.unitId} className="flex items-center justify-between bg-warm rounded-xl px-3 py-2">
                  <div>
                    {online.prepaid.length > 1 && <div className="text-xs text-gray-500">{p.room}</div>}
                    <div className="text-sm">餘額 <span className={`font-bold ${p.balance < 200 ? 'text-red-500' : 'text-gray-800'}`}>{fmt(Math.round(p.balance))}</span></div>
                  </div>
                  <button onClick={() => setPayOnline({ unitId: p.unitId, room: p.room })} className="btn-primary text-sm">線上儲值</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {data.reports.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <div className="text-sm font-semibold text-gray-700 mb-2">我的回報紀錄</div>
            <ul className="divide-y divide-gray-50">
              {data.reports.map((r) => {
                const s = STATUS[r.status];
                return (
                  <li key={r.id} className="py-2 flex items-center gap-3">
                    <div className="flex-1">
                      <div className="text-sm font-medium text-gray-800">{fmt(r.amount)}</div>
                      <div className="text-xs text-gray-400">
                        {new Date(r.transferDate).toLocaleDateString('zh-TW')} 轉帳{r.last5 ? `・末五碼 ${r.last5}` : ''}
                      </div>
                      {r.status === 'REJECTED' && r.rejectReason && <div className="text-xs text-red-500">{r.rejectReason}</div>}
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full flex items-center gap-1 ${s.cls}`}>
                      <s.icon className="w-3 h-3" />{s.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {payOnline && online && (
        <OnlinePayModal
          token={token!}
          online={online}
          outstanding={data.outstanding}
          target={payOnline}
          multi={multi}
          onClose={() => setPayOnline(null)}
        />
      )}

      {showForm && (
        <ReportForm
          token={token!}
          outstanding={data.outstanding}
          onClose={() => setShowForm(false)}
          onDone={() => { setShowForm(false); setDone(true); load(); window.scrollTo(0, 0); }}
        />
      )}
    </div>
  );
}

function ReportForm({ token, outstanding, onClose, onDone }: {
  token: string;
  outstanding: Outstanding[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [rentRecordId, setRentRecordId] = useState(outstanding[0]?.id ?? '');
  const [amount, setAmount] = useState(outstanding[0] ? String(outstanding[0].remaining) : '');
  const [transferDate, setTransferDate] = useState(todayStr());
  const [last5, setLast5] = useState('');
  const [note, setNote] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);

  async function pickImage(file?: File) {
    if (!file) return;
    try { setScreenshot(await shrinkImage(file)); } catch { setErr('無法讀取這張圖片，請換一張'); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (!(Number(amount) > 0)) return setErr('請填寫轉帳金額');
    if (last5 && !/^\d{5}$/.test(last5)) return setErr('帳號末五碼請填 5 位數字');
    setSending(true);
    try {
      await api.post(`/pay/${token}/report`, {
        rentRecordId: rentRecordId || undefined,
        amount: Number(amount),
        transferDate,
        last5,
        note,
        screenshot,
      });
      onDone();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '送出失敗，請稍後再試');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center">
      <form onSubmit={submit} className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-800">回報已轉帳</h2>
          <button type="button" onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>

        {outstanding.length > 0 && (
          <label className="block">
            <span className="text-xs text-gray-500">繳哪一期</span>
            <select
              className="input mt-1"
              value={rentRecordId}
              onChange={(e) => {
                setRentRecordId(e.target.value);
                const r = outstanding.find((o) => o.id === e.target.value);
                if (r) setAmount(String(r.remaining));
              }}
            >
              {outstanding.map((r) => (
                <option key={r.id} value={r.id}>{r.room && new Set(outstanding.map((o) => o.room)).size > 1 ? `${r.room} ` : ''}{period(r.year, r.month)} 租金（{fmt(r.remaining)}）</option>
              ))}
            </select>
          </label>
        )}

        <label className="block">
          <span className="text-xs text-gray-500">轉帳金額 *</span>
          <input className="input mt-1" type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label className="block">
          <span className="text-xs text-gray-500">轉帳日期 *</span>
          <input className="input mt-1" type="date" max={todayStr()} value={transferDate} onChange={(e) => setTransferDate(e.target.value)} required />
        </label>
        <label className="block">
          <span className="text-xs text-gray-500">您的轉出帳號末五碼（方便管理員對帳）</span>
          <input className="input mt-1" inputMode="numeric" maxLength={5} placeholder="例：12345" value={last5} onChange={(e) => setLast5(e.target.value.replace(/\D/g, ''))} />
        </label>

        <div>
          <span className="text-xs text-gray-500">轉帳截圖（選填）</span>
          {screenshot ? (
            <div className="relative mt-1">
              <img src={screenshot} alt="轉帳截圖" className="rounded-xl max-h-48 mx-auto" />
              <button type="button" onClick={() => setScreenshot(null)} className="absolute top-1 right-1 bg-black/50 text-white rounded-full p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <label className="mt-1 flex items-center justify-center gap-2 border-2 border-dashed border-gray-200 rounded-xl py-4 text-sm text-gray-500 cursor-pointer hover:border-brand">
              <ImagePlus className="w-5 h-5" /> 上傳截圖
              <input type="file" accept="image/*" className="hidden" onChange={(e) => pickImage(e.target.files?.[0])} />
            </label>
          )}
        </div>

        <label className="block">
          <span className="text-xs text-gray-500">備註（選填）</span>
          <input className="input mt-1" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {err && <p className="text-sm text-red-500">{err}</p>}
        <button type="submit" disabled={sending} className="btn-primary w-full py-3 disabled:opacity-60">
          {sending ? '送出中...' : '送出回報'}
        </button>
      </form>
    </div>
  );
}

function OnlinePayModal({ token, online, outstanding, target, multi, onClose }: {
  token: string;
  online: NonNullable<PayData['online']>;
  outstanding: Outstanding[];
  target: 'RENT' | { unitId: string; room: string };
  multi: boolean;
  onClose: () => void;
}) {
  const rent = target === 'RENT';
  // 預設勾已到期和 7 天內到期的；都還沒到就勾最早那筆
  const [picked, setPicked] = useState<string[]>(() => {
    const soon = outstanding.filter((o) => new Date(o.dueDate).getTime() <= Date.now() + 7 * 86400_000).map((o) => o.id);
    return soon.length ? soon : outstanding.slice(0, 1).map((o) => o.id);
  });
  const [method, setMethod] = useState(online.methods[0]);
  const [topup, setTopup] = useState('1000');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const amount = rent ? outstanding.filter((o) => picked.includes(o.id)).reduce((s, o) => s + o.remaining, 0) : Number(topup) || 0;

  async function go() {
    setErr('');
    if (rent && !picked.length) return setErr('請至少選一筆帳單');
    setSending(true);
    try {
      const body = rent ? { purpose: 'RENT', method, rentRecordIds: picked } : { purpose: 'PREPAID', method, unitId: (target as { unitId: string }).unitId, amount: Number(topup) };
      const r = await api.post(`/pay/${token}/online`, body);
      submitToGateway(r.data.action, r.data.fields);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '無法建立付款，請稍後再試');
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto" data-testid="online-modal">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-800">{rent ? '線上繳費' : `預付電費儲值${multi ? `・${(target as { room: string }).room}` : ''}`}</h2>
          <button type="button" onClick={onClose} className="text-gray-400" aria-label="關閉"><X className="w-5 h-5" /></button>
        </div>
        {online.test && <div className="text-xs bg-amber-50 text-amber-700 rounded-lg px-3 py-2">目前是測試環境，不會真的扣款。</div>}

        {rent ? (
          <div>
            <div className="text-xs text-gray-500 mb-1.5">要繳的帳單</div>
            <div className="space-y-1.5">
              {outstanding.map((o) => (
                <label key={o.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${picked.includes(o.id) ? 'border-brand bg-brand/5' : 'border-gray-200'}`}>
                  <input type="checkbox" className="accent-brand" checked={picked.includes(o.id)} onChange={() => setPicked((p) => p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id])} />
                  <span className="flex-1 text-gray-700">{multi && o.room ? `${o.room} ` : ''}{period(o.year, o.month)} 租金{o.status === 'OVERDUE' && <span className="text-xs text-red-500 ml-1">逾期</span>}</span>
                  <span className="font-medium text-gray-800">{fmt(o.remaining)}</span>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <div className="text-xs text-gray-500 mb-1.5">儲值金額</div>
            <div className="grid grid-cols-4 gap-2">
              {['500', '1000', '2000', '3000'].map((v) => (
                <button key={v} type="button" onClick={() => setTopup(v)} className={`rounded-xl border py-2 text-sm ${topup === v ? 'border-brand bg-brand/5 text-brand font-semibold' : 'border-gray-200 text-gray-600'}`}>{Number(v).toLocaleString()}</button>
              ))}
            </div>
            <input className="input mt-2" type="number" inputMode="numeric" min={100} max={20000} value={topup} onChange={(e) => setTopup(e.target.value)} aria-label="儲值金額" />
          </div>
        )}

        <div>
          <div className="text-xs text-gray-500 mb-1.5">付款方式</div>
          <div className="space-y-1.5">
            {online.methods.map((m) => (
              <label key={m} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${method === m ? 'border-brand bg-brand/5' : 'border-gray-200'}`}>
                <input type="radio" name="method" className="accent-brand" checked={method === m} onChange={() => setMethod(m)} />
                <span className="text-sm font-medium text-gray-800">{METHOD_LABEL[m]}</span>
                <span className="text-xs text-gray-400 ml-auto">{METHOD_HINT[m]}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-gray-100 pt-3">
          <span className="text-sm text-gray-500">合計</span>
          <span className="text-2xl font-bold text-gray-800">{fmt(amount)}</span>
        </div>
        {err && <p className="text-sm text-red-500">{err}</p>}
        <button onClick={go} disabled={sending || amount <= 0} className="btn-primary w-full py-3 disabled:opacity-60">
          {sending ? '前往付款頁…' : `前往綠界付款 ${fmt(amount)}`}
        </button>
        <p className="text-xs text-gray-400 text-center">付款由綠界科技處理，本系統不會經手您的卡號。付款成功會自動入帳。</p>
      </div>
    </div>
  );
}

/** 從綠界回來（?order=）：查付款結果；ATM／超商顯示帳號或代碼 */
function OrderResult({ token, tradeNo, onPaid }: { token: string; tradeNo: string; onPaid: () => void }) {
  const [o, setO] = useState<any>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let stop = false;
    api.get(`/pay/${token}/online/${tradeNo}`).then((r) => {
      if (stop) return;
      setO(r.data);
      if (r.data.status === 'PAID') onPaid();
      else if (tries < 8 && (r.data.status === 'CREATED' || r.data.status === 'WAITING')) setTimeout(() => !stop && setTries((t) => t + 1), 4000);
    }).catch(() => setO({ status: 'NOTFOUND' }));
    return () => { stop = true; };
  }, [tries]);

  if (!o) return <div className="bg-white rounded-2xl border border-gray-100 p-4 text-sm text-gray-500">查詢付款結果中…</div>;
  if (o.status === 'PAID') return (
    <div className="bg-green-50 border border-green-100 text-green-700 rounded-2xl p-4 text-sm flex gap-2" data-testid="order-result">
      <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
      <div>付款成功 {fmt(o.amount)}，已自動入帳{o.purpose === 'PREPAID' ? '（電費儲值）' : ''}。謝謝！</div>
    </div>
  );
  if (o.status === 'WAITING') return (
    <div className="bg-amber-50 border border-amber-100 text-amber-800 rounded-2xl p-4 text-sm space-y-1" data-testid="order-result">
      <div className="font-semibold">請在期限內完成繳費 {fmt(o.amount)}</div>
      {o.vAccount && <div>銀行代碼 <b>{o.bankCode}</b>　虛擬帳號 <b className="tracking-wider">{o.vAccount}</b></div>}
      {o.paymentNo && <div>超商繳費代碼 <b className="tracking-wider">{o.paymentNo}</b></div>}
      {o.expireAt && <div className="text-xs">繳費期限：{new Date(o.expireAt).toLocaleString('zh-TW')}</div>}
      <div className="text-xs">繳完後系統會自動入帳，不用再回報。</div>
    </div>
  );
  if (o.status === 'FAILED') return (
    <div className="bg-red-50 border border-red-100 text-red-600 rounded-2xl p-4 text-sm" data-testid="order-result">付款沒有成功{o.message ? `：${o.message}` : ''}，可以再試一次或改用其他方式。</div>
  );
  if (o.status === 'NOTFOUND') return null;
  return <div className="bg-white rounded-2xl border border-gray-100 p-4 text-sm text-gray-500" data-testid="order-result">付款尚未完成。如果已經付款，稍等一下重新整理這頁。</div>;
}
