import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Settings as SettingsIcon } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import SearchBox, { matches } from '../components/SearchBox';
import { ChartCard, Donut, Bars, SERIES, STATUS as SC, money } from '../components/Charts';

// 線上繳費紀錄：房客用綠界付款的每一筆，含付款方式圓餅圖、每月長條圖

interface Order {
  id: string; tradeNo: string; ecpayTradeNo: string | null; tenant: string; room: string; purpose: 'RENT' | 'PREPAID';
  amount: number; method: string; status: string; mode: string; createdAt: string; paidAt: string | null;
  vAccount: string | null; bankCode: string | null; paymentNo: string | null; expireAt: string | null; message: string | null; bills: number;
}
interface Data {
  orders: Order[]; summary: { paidAmount: number; paidCount: number; waiting: number; failed: number };
  byMethod: { name: string; value: number; count: number }[]; byStatus: { key: string; value: number }[]; trend: Record<string, any>[];
}
const METHOD: Record<string, string> = { CREDIT: '信用卡', ATM: 'ATM', CVS: '超商' };
const STATUS: Record<string, [string, string]> = {
  PAID: ['已付款', 'bg-green-50 text-green-700'], WAITING: ['等待繳費', 'bg-amber-50 text-amber-700'],
  CREATED: ['未完成', 'bg-gray-100 text-gray-500'], FAILED: ['失敗', 'bg-red-50 text-red-600'], EXPIRED: ['已過期', 'bg-gray-100 text-gray-400'],
};
const STATUS_COLOR: Record<string, string> = { PAID: SC.good, WAITING: SC.warning, CREATED: SC.neutral, FAILED: SC.critical, EXPIRED: '#d1d5db' };

export default function OnlineOrders() {
  const [data, setData] = useState<Data | null>(null);
  const [days, setDays] = useState(90);
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  function load() { api.get('/online-orders', { params: { days } }).then((r) => setData(r.data)); }
  useEffect(load, [days]);

  async function sync(o: Order) {
    try { const r = await api.post(`/online-orders/${o.id}/sync`); setToast(r.data.status === 'PAID' ? '綠界顯示已付款，已入帳' : '綠界顯示尚未付款'); load(); }
    catch (e: any) { setToast(e?.response?.data?.error ?? '查詢失敗'); }
    setTimeout(() => setToast(''), 3000);
  }

  if (!data) return <div className="p-6 text-sm text-gray-400">載入中...</div>;
  const s = data.summary;
  const shown = data.orders.filter((o) => (filter === 'ALL' || o.status === filter) && matches(search, o.tenant, o.room, o.tradeNo, o.ecpayTradeNo, o.amount));
  const statusSlices = data.byStatus.filter((x) => x.value > 0).map((x) => ({ name: STATUS[x.key][0], value: x.value, key: x.key }));

  return (
    <div className="p-4 md:p-6 max-w-6xl space-y-4">
      {toast && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg">{toast}</div>}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-gray-800">線上繳費</h1>
          <p className="text-sm text-gray-500 mt-0.5">房客用信用卡、ATM、超商代碼線上付款的紀錄，付款成功已自動入帳。</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="input text-sm py-1.5 w-28" aria-label="期間">
            <option value={30}>近 30 天</option><option value={90}>近 90 天</option><option value={366}>近一年</option>
          </select>
          <Link to="/settings" className="btn-secondary text-sm flex items-center gap-1.5"><SettingsIcon className="w-4 h-4" />金流設定</Link>
        </div>
      </div>

      <HowTo module="onlinepay" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="線上收款" value={money(s.paidAmount)} sub={`${s.paidCount} 筆`} tone="text-brand" />
        <Tile label="等待繳費" value={`${s.waiting} 筆`} sub="ATM／超商已取號" />
        <Tile label="失敗" value={`${s.failed} 筆`} sub="刷卡授權失敗等" tone={s.failed ? 'text-red-500' : undefined} />
        <Tile label="平均每筆" value={s.paidCount ? money(Math.round(s.paidAmount / s.paidCount)) : '—'} />
      </div>

      {data.orders.length > 0 && (
        <div className="grid lg:grid-cols-3 gap-3" data-testid="online-charts">
          <ChartCard title="近 6 個月線上收款" sub="依付款方式" className="lg:col-span-2">
            <Bars data={data.trend} xKey="month" keys={['信用卡', 'ATM 轉帳', '超商代碼']} colors={[SERIES[0], SERIES[1], SERIES[2]]} stacked height={220} />
          </ChartCard>
          <ChartCard title="付款方式" sub="已付款金額">
            <Donut data={data.byMethod} colors={[SERIES[0], SERIES[1], SERIES[2]]} format={money} center={money(s.paidAmount)} />
          </ChartCard>
          <ChartCard title="訂單狀態" sub="這段期間所有訂單">
            <Donut data={statusSlices} colors={statusSlices.map((x) => STATUS_COLOR[x.key])} center={`${data.orders.length} 筆`} />
          </ChartCard>
          <ChartCard title="各付款方式筆數" className="lg:col-span-2">
            <Bars data={data.byMethod.map((m) => ({ name: m.name, 筆數: m.count }))} xKey="name" keys={['筆數']} colors={[SERIES[3]]} vertical format={(v) => String(v)} tipFormat={(v) => `${v} 筆`} height={120} />
          </ChartCard>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100 flex-wrap">
          {[['ALL', '全部'], ['PAID', '已付款'], ['WAITING', '等待繳費'], ['CREATED', '未完成'], ['FAILED', '失敗']].map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1 rounded-lg text-xs font-medium ${filter === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}>{l}</button>
          ))}
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="搜尋房客、房間、訂單編號" />
      </div>

      {shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 text-center py-14 text-gray-400 text-sm">
          {data.orders.length === 0 ? <>還沒有線上繳費。到 <Link to="/settings" className="text-brand underline">設定</Link> 開啟後，房客付款連結就會出現「線上繳費」。</> : '沒有符合條件的紀錄'}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 border-b border-gray-100">
                <th className="px-4 py-2.5 text-left font-medium">時間</th>
                <th className="px-2 py-2.5 text-left font-medium">房客／房間</th>
                <th className="px-2 py-2.5 text-left font-medium">內容</th>
                <th className="px-2 py-2.5 text-left font-medium">方式</th>
                <th className="px-2 py-2.5 text-right font-medium">金額</th>
                <th className="px-2 py-2.5 text-center font-medium">狀態</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => {
                const [l, c] = STATUS[o.status] ?? [o.status, 'bg-gray-100 text-gray-500'];
                return (
                  <tr key={o.id} className="border-b border-gray-50 last:border-0 align-top">
                    <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{new Date(o.paidAt ?? o.createdAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })}<div className="text-gray-300">{o.tradeNo}</div></td>
                    <td className="px-2 py-2.5"><div className="text-gray-800">{o.tenant}</div><div className="text-xs text-gray-400">{o.room}</div></td>
                    <td className="px-2 py-2.5 text-xs text-gray-600">{o.purpose === 'PREPAID' ? '預付電費儲值' : `繳租 ${o.bills} 筆帳單`}{o.mode === 'TEST' && <span className="ml-1 text-amber-600">（測試）</span>}{o.message && <div className="text-gray-400">{o.message}</div>}</td>
                    <td className="px-2 py-2.5 text-xs text-gray-600 whitespace-nowrap">{METHOD[o.method] ?? o.method}{o.vAccount && <div className="text-gray-400">{o.bankCode} {o.vAccount}</div>}{o.paymentNo && <div className="text-gray-400">代碼 {o.paymentNo}</div>}</td>
                    <td className="px-2 py-2.5 text-right font-semibold text-gray-800 whitespace-nowrap">{money(o.amount)}</td>
                    <td className="px-2 py-2.5 text-center"><span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${c}`}>{l}</span>{o.status === 'WAITING' && o.expireAt && <div className="text-xs text-gray-400 mt-0.5">{new Date(o.expireAt).toLocaleDateString('zh-TW')} 前</div>}</td>
                    <td className="px-4 py-2.5 text-right">
                      {(o.status === 'CREATED' || o.status === 'WAITING') && <button onClick={() => sync(o)} title="向綠界查詢這筆是否已付款" className="text-xs text-brand flex items-center gap-1 ml-auto"><RefreshCw className="w-3.5 h-3.5" />查詢</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className="text-xs text-gray-400 mb-1">{label}</div>
      <div className={`text-lg font-bold ${tone ?? 'text-gray-800'}`}>{value}</div>
      {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
    </div>
  );
}
