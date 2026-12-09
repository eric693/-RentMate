import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import api from '../api/client';

// 公開的發票明細頁（LINE 傳給房客的連結）。不是財政部格式的證明聯；
// 存在載具的發票可到財政部電子發票整合服務平台查詢。

interface Proof {
  invoiceNo: string; invoiceDate: string; randomNum: string | null; status: 'ISSUED' | 'VOID'; kind: string; test: boolean; period: string | null;
  seller: { name: string; ubn: string }; buyer: { name: string; ubn: string | null };
  carrier: string | null; carrierNum: string | null; loveCode: string | null;
  items: { name: string; qty: number; unitPrice: number; amount: number }[]; untaxed: number; tax: number; total: number;
  allowances: { no: string | null; amount: number; date: string }[];
}
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const d = (s: string) => new Date(s).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });

export default function EInvoiceProof() {
  const { id } = useParams();
  const [q] = useSearchParams();
  const [p, setP] = useState<Proof | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api.get(`/einvoice-proof/${id}`, { params: { t: q.get('t') } }).then((r) => setP(r.data)).catch((e) => setErr(e.response?.data?.error ?? '連結無效'));
  }, [id, q]);

  if (err) return <div className="min-h-screen bg-warm flex items-center justify-center p-6"><div className="card text-center"><h1 className="font-bold text-gray-800 mb-1">無法開啟發票</h1><p className="text-sm text-gray-500">{err}</p></div></div>;
  if (!p) return <div className="min-h-screen bg-warm flex items-center justify-center text-gray-400">載入中...</div>;

  return (
    <div className="min-h-screen bg-warm py-8 px-4 print:bg-white print:p-0">
      <style>{'@media print { @page { size: A4; margin: 16mm } .no-print { display: none !important } }'}</style>
      <div className="max-w-md mx-auto bg-white rounded-2xl shadow-sm border border-gray-100 p-6 print:shadow-none print:border-0">
        {p.test && <div className="bg-amber-50 text-amber-700 text-xs rounded-lg px-3 py-2 mb-4">測試發票，不具法律效力</div>}
        {p.status === 'VOID' && <div className="bg-red-50 text-red-600 text-sm font-semibold rounded-lg px-3 py-2 mb-4">這張發票已作廢</div>}
        <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
          <div className="text-sm text-gray-600">{p.seller.name}</div>
          <h1 className="text-xl font-bold text-gray-900 tracking-widest mt-1">電子發票</h1>
          {p.period && <div className="text-sm text-gray-600 mt-1">{p.period}</div>}
          <div className={`text-2xl font-bold font-mono mt-1 ${p.status === 'VOID' ? 'line-through text-gray-400' : ''}`}>{p.invoiceNo.slice(0, 2)}-{p.invoiceNo.slice(2)}</div>
        </div>
        <table className="w-full text-sm mb-4">
          <tbody className="[&_td]:py-1 [&_td:first-child]:text-gray-500 [&_td:first-child]:w-24">
            <tr><td>開立時間</td><td>{d(p.invoiceDate)}</td></tr>
            {p.randomNum && <tr><td>隨機碼</td><td className="font-mono">{p.randomNum}</td></tr>}
            <tr><td>賣方</td><td>{p.seller.name}（統編 {p.seller.ubn}）</td></tr>
            <tr><td>買方</td><td>{p.buyer.name}{p.buyer.ubn && `（統編 ${p.buyer.ubn}）`}</td></tr>
            {(p.carrier || p.loveCode) && <tr><td>{p.loveCode ? '捐贈' : '載具'}</td><td>{p.loveCode ? `愛心碼 ${p.loveCode}` : `${p.carrier} ${p.carrierNum ?? ''}`}</td></tr>}
          </tbody>
        </table>
        <div className="border border-gray-200 rounded-xl overflow-hidden mb-4 text-sm">
          {p.items.map((it, i) => (
            <div key={i} className="flex justify-between px-3 py-2 border-b border-gray-100 last:border-0"><span>{it.name}{it.qty > 1 && ` ×${it.qty}`}</span><span>{NT(it.amount)}</span></div>
          ))}
        </div>
        <div className="space-y-1 text-sm">
          {p.buyer.ubn && <><div className="flex justify-between"><span className="text-gray-500">銷售額</span><span>{NT(p.untaxed)}</span></div><div className="flex justify-between"><span className="text-gray-500">營業稅</span><span>{NT(p.tax)}</span></div></>}
          <div className="flex justify-between text-lg font-bold"><span>總計</span><span>{NT(p.total)}</span></div>
          {p.allowances.map((a, i) => <div key={i} className="flex justify-between text-gray-500"><span>折讓 {a.no ?? ''}</span><span>−{NT(a.amount)}</span></div>)}
        </div>
        <p className="text-[11px] text-gray-400 mt-5 leading-relaxed">本頁為發票明細，非電子發票證明聯。存入載具的發票可至財政部電子發票整合服務平台查詢；公司發票的證明聯由出租人另行寄送。</p>
      </div>
      <div className="max-w-md mx-auto mt-4 no-print">
        <button onClick={() => window.print()} className="btn-primary w-full flex items-center justify-center gap-2"><Printer className="w-4 h-4" />列印／另存 PDF</button>
      </div>
    </div>
  );
}
