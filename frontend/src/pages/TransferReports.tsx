import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Clock, Image as ImageIcon, Phone, X } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';

export interface TransferReport {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantPhone: string;
  room: string;
  amount: number;
  transferDate: string;
  last5: string | null;
  screenshot: string | null;
  note: string | null;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  rejectReason: string | null;
  handledAt: string | null;
  createdAt: string;
  rentRecord: { id: string; year: number; month: number; amount: number; paidAmount: number; status: string } | null;
}

type Tab = 'PENDING' | 'CONFIRMED' | 'REJECTED';
const TABS: { key: Tab; label: string; icon: typeof Clock }[] = [
  { key: 'PENDING', label: '待確認', icon: Clock },
  { key: 'CONFIRMED', label: '已入帳', icon: CheckCircle2 },
  { key: 'REJECTED', label: '已退回', icon: XCircle },
];

const fmt = (n: number) => `NT$${n.toLocaleString()}`;
const period = (y: number, m: number) => `${y}/${String(m).padStart(2, '0')}`;
const day = (s: string) => new Date(s).toLocaleDateString('zh-TW');

/** 確認入帳／退回，給本頁與房租鈴共用 */
export async function confirmReport(r: TransferReport): Promise<string | null> {
  if (!r.rentRecord) {
    alert('這筆回報沒有對應的未繳租金單，請先到「租金管理」建立該期帳單，或直接在租金單上手動入帳。');
    return null;
  }
  const left = r.rentRecord.amount - r.rentRecord.paidAmount;
  if (!confirm(`確認已在存摺看到這筆款項？\n\n${r.room} ${r.tenantName}\n入帳 ${fmt(r.amount)} → ${period(r.rentRecord.year, r.rentRecord.month)} 租金（尚欠 ${fmt(left)}）`)) return null;
  const { data } = await api.post(`/transfer-reports/${r.id}/confirm`);
  return `已入帳${data.rentStatus === 'PAID' ? '，本期已繳清' : '（部分繳款）'}${data.lineSent ? '，已 LINE 通知租客' : '（租客未綁 LINE，未通知）'}`;
}

export async function rejectReport(r: TransferReport): Promise<string | null> {
  const reason = prompt(`退回 ${r.tenantName} 的轉帳回報 ${fmt(r.amount)}。\n原因（會通知租客）：`, '查無此筆入帳');
  if (reason === null) return null;
  const { data } = await api.post(`/transfer-reports/${r.id}/reject`, { reason });
  return `已退回${data.lineSent ? '，已 LINE 通知租客' : ''}`;
}

export default function TransferReports() {
  const [tab, setTab] = useState<Tab>('PENDING');
  const [list, setList] = useState<TransferReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [preview, setPreview] = useState<string | null>(null);

  function load() {
    setLoading(true);
    api.get(`/transfer-reports?status=${tab}`).then((r) => setList(r.data)).finally(() => setLoading(false));
  }
  useEffect(load, [tab]);

  async function run(fn: () => Promise<string | null>) {
    try {
      const msg = await fn();
      if (!msg) return;
      setToast(msg);
      setTimeout(() => setToast(''), 3500);
      load();
      window.dispatchEvent(new Event('transfers:refresh'));
    } catch { /* api client 已顯示錯誤 */ }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-gray-800">轉帳回報</h1>
        <p className="text-sm text-gray-500 mt-1">
          租客轉帳後在付款連結按「我已轉帳」，會出現在這裡。對過存摺後按「確認入帳」，該期租金自動標成已繳並 LINE 通知租客。
          付款連結在「租客」頁每位租客卡片上的「付款連結」按鈕。
        </p>
      </div>

      <HowTo module="transfers" />

      <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100 w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium ${tab === t.key ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}
          >
            <t.icon className="w-4 h-4" />{t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-gray-400 text-sm py-10 text-center">載入中...</div>
      ) : list.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-12 text-center text-sm text-gray-400">
          {tab === 'PENDING' ? '目前沒有待確認的轉帳回報' : '沒有紀錄'}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-gray-100 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-gray-800">{r.room || '（無現行合約）'} {r.tenantName}</div>
                  <a href={`tel:${r.tenantPhone}`} className="text-xs text-brand flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3" />{r.tenantPhone}
                  </a>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-gray-800">{fmt(r.amount)}</div>
                  <div className="text-xs text-gray-400">{day(r.transferDate)} 轉帳</div>
                </div>
              </div>

              <div className="mt-3 text-sm space-y-1 bg-warm rounded-xl px-3 py-2">
                <div className="flex justify-between"><span className="text-gray-500">末五碼</span><span className="font-mono font-semibold">{r.last5 ?? '—'}</span></div>
                <div className="flex justify-between">
                  <span className="text-gray-500">對應期別</span>
                  <span>
                    {r.rentRecord
                      ? `${period(r.rentRecord.year, r.rentRecord.month)}（應繳 ${fmt(r.rentRecord.amount)}，已繳 ${fmt(r.rentRecord.paidAmount)}）`
                      : <span className="text-orange-500">無未繳帳單</span>}
                  </span>
                </div>
                {r.note && <div className="flex justify-between gap-3"><span className="text-gray-500 flex-shrink-0">備註</span><span className="text-right">{r.note}</span></div>}
                <div className="flex justify-between text-xs text-gray-400"><span>回報時間</span><span>{new Date(r.createdAt).toLocaleString('zh-TW')}</span></div>
                {r.status === 'REJECTED' && r.rejectReason && <div className="text-xs text-red-500">退回原因：{r.rejectReason}</div>}
              </div>

              <div className="flex gap-2 mt-3">
                {r.screenshot && (
                  <button onClick={() => setPreview(r.screenshot)} className="flex items-center gap-1 text-xs px-3 py-2 border border-gray-200 rounded-lg text-gray-600 hover:border-brand hover:text-brand">
                    <ImageIcon className="w-3.5 h-3.5" />看截圖
                  </button>
                )}
                {r.status === 'PENDING' && (
                  <>
                    <button onClick={() => run(() => rejectReport(r))} className="text-xs px-3 py-2 border border-red-100 rounded-lg text-red-500 hover:bg-red-50">
                      查無款項，退回
                    </button>
                    <button onClick={() => run(() => confirmReport(r))} className="flex-1 text-sm bg-brand text-white rounded-lg py-2 font-medium hover:bg-brand-dark">
                      確認入帳
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <img src={preview} alt="轉帳截圖" className="max-h-full max-w-full rounded-xl" />
          <button className="absolute top-4 right-4 text-white"><X className="w-6 h-6" /></button>
        </div>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl z-50">{toast}</div>}
    </div>
  );
}
