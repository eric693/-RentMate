import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import api from '../api/client';

// 公開的繳費收據頁（LINE 收據卡片「下載收據」），可列印或另存 PDF

interface ReceiptData {
  no: string; landlord: string; property: string; address: string; unit: string; tenant: string; period: string; item: string;
  amountDue: number; paid: number; remaining: number; paidDate: string | null; status: string;
  lines: { date: string; amount: number; method: string }[]; notes: string | null; issuedAt: string;
}
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' }) : '—');

export default function Receipt() {
  const { id } = useParams();
  const [q] = useSearchParams();
  const [r, setR] = useState<ReceiptData | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.get(`/receipts/${id}`, { params: { t: q.get('t') } }).then((x) => setR(x.data)).catch((e) => setErr(e.response?.data?.error ?? '收據連結無效'));
  }, [id, q]);

  if (err) return <div className="min-h-screen bg-warm flex items-center justify-center p-6"><div className="card text-center"><h1 className="font-bold text-gray-800 mb-1">無法開啟收據</h1><p className="text-sm text-gray-500">{err}</p></div></div>;
  if (!r) return <div className="min-h-screen bg-warm flex items-center justify-center text-gray-400">載入中...</div>;
  const paidOff = r.remaining <= 0;

  return (
    <div className="min-h-screen bg-warm py-8 px-4 print:bg-white print:p-0">
      <style>{'@media print { @page { size: A4; margin: 16mm } .no-print { display: none !important } }'}</style>
      <div className="max-w-xl mx-auto bg-white rounded-2xl shadow-sm border border-gray-100 p-8 print:shadow-none print:border-0 print:rounded-none">
        <div className="flex items-start justify-between border-b-2 border-gray-800 pb-4 mb-5">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-widest">繳 費 收 據</h1>
            <p className="text-xs text-gray-500 mt-1">收據編號 {r.no}</p>
          </div>
          <div className={`text-sm font-bold px-3 py-1 rounded-lg border-2 ${paidOff ? 'border-green-600 text-green-700' : 'border-amber-500 text-amber-600'}`}>{paidOff ? '已繳清' : '部分繳款'}</div>
        </div>
        <table className="w-full text-sm mb-5">
          <tbody className="[&_td]:py-1.5 [&_td:first-child]:text-gray-500 [&_td:first-child]:w-28">
            <tr><td>承租人</td><td className="font-medium">{r.tenant}</td></tr>
            <tr><td>物件</td><td>{r.property} {r.unit}</td></tr>
            {r.address && <tr><td>地址</td><td>{r.address}</td></tr>}
            <tr><td>期別</td><td>{r.period}</td></tr>
            <tr><td>項目</td><td>{r.item}</td></tr>
          </tbody>
        </table>
        <div className="border border-gray-200 rounded-xl overflow-hidden mb-5">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs"><tr><th className="text-left px-3 py-2">入帳日期</th><th className="text-left px-3 py-2">方式</th><th className="text-right px-3 py-2">金額</th></tr></thead>
            <tbody>
              {r.lines.map((l, i) => <tr key={i} className="border-t border-gray-100"><td className="px-3 py-2">{d(l.date)}</td><td className="px-3 py-2">{l.method}</td><td className="px-3 py-2 text-right">{NT(l.amount)}</td></tr>)}
            </tbody>
          </table>
        </div>
        <div className="space-y-1 text-sm mb-5">
          <div className="flex justify-between"><span className="text-gray-500">本期應繳</span><span>{NT(r.amountDue)}</span></div>
          <div className="flex justify-between text-lg font-bold"><span>已收金額</span><span className="text-green-700">{NT(r.paid)}</span></div>
          {!paidOff && <div className="flex justify-between text-red-600"><span>尚欠</span><span>{NT(r.remaining)}</span></div>}
        </div>
        {r.notes && <p className="text-xs text-gray-500 whitespace-pre-line mb-5">備註：{r.notes}</p>}
        <div className="flex justify-between items-end text-xs text-gray-500 border-t border-gray-100 pt-4">
          <div>出租人：<span className="text-gray-800 font-medium">{r.landlord}</span></div>
          <div>開立日期：{d(r.issuedAt)}</div>
        </div>
        <p className="text-[10px] text-gray-400 mt-4">本收據由 RentMate 依出租人確認之入帳紀錄自動產生。</p>
      </div>
      <div className="max-w-xl mx-auto mt-4 no-print">
        <button onClick={() => window.print()} className="btn-primary w-full flex items-center justify-center gap-2"><Printer className="w-4 h-4" />列印／另存 PDF</button>
      </div>
    </div>
  );
}
