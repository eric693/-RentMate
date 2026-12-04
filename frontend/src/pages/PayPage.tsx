import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Copy, ImagePlus, Landmark, Send, X, Clock, XCircle } from 'lucide-react';
import api from '../api/client';

interface Outstanding {
  id: string;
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
  outstanding: Outstanding[];
  reports: Report[];
}

const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const period = (y: number, m: number) => `${y}/${String(m).padStart(2, '0')}`;
const fmt = (n: number) => `NT$${n.toLocaleString()}`;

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

  return (
    <div className="min-h-screen bg-warm py-6 px-4">
      <div className="max-w-md mx-auto space-y-4">
        <div className="text-center">
          <div className="w-12 h-12 bg-brand rounded-2xl flex items-center justify-center mx-auto mb-2 text-white font-bold text-xl">R</div>
          <h1 className="font-bold text-gray-800 text-lg">{data.tenantName} 您好</h1>
          <p className="text-xs text-gray-500">{data.room ?? '目前沒有租約'}・管理員 {data.landlordName}</p>
        </div>

        {done && (
          <div className="bg-green-50 border border-green-100 text-green-700 rounded-2xl p-4 text-sm flex gap-2">
            <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
            <div>已送出！管理員對帳後會確認入帳{'，'}有綁定 LINE 的話會收到通知。</div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="text-xs text-gray-500">目前應繳</div>
          <div className="text-3xl font-bold text-gray-800 mt-1">{fmt(totalDue)}</div>
          {data.outstanding.length > 0 ? (
            <ul className="mt-3 space-y-1.5">
              {data.outstanding.map((r) => (
                <li key={r.id} className="flex justify-between text-sm">
                  <span className="text-gray-600">
                    {period(r.year, r.month)} 租金
                    <span className="text-xs text-gray-400 ml-1">
                      （{new Date(r.dueDate).toLocaleDateString('zh-TW')} 到期{r.status === 'PARTIAL' ? '，已繳部分' : ''}）
                    </span>
                  </span>
                  <span className="font-medium text-gray-800">{fmt(r.remaining)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-green-600 mt-2">目前沒有未繳帳單 🎉</p>
          )}
        </div>

        {data.bankInfo && (
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
              <Landmark className="w-4 h-4 text-brand" /> 匯款帳戶
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm text-gray-800 bg-warm rounded-xl p-3">{data.bankInfo}</pre>
            <button
              onClick={() => { navigator.clipboard?.writeText(data.bankInfo); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
              className="mt-2 text-xs text-brand flex items-center gap-1"
            >
              <Copy className="w-3.5 h-3.5" /> {copied ? '已複製' : '複製帳戶資料'}
            </button>
          </div>
        )}

        <button
          onClick={() => setShowForm(true)}
          className="w-full bg-brand text-white rounded-2xl py-4 font-bold text-lg flex items-center justify-center gap-2 shadow-sm hover:bg-brand-dark"
        >
          <Send className="w-5 h-5" /> 我已轉帳
        </button>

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
                <option key={r.id} value={r.id}>{period(r.year, r.month)} 租金（{fmt(r.remaining)}）</option>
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
