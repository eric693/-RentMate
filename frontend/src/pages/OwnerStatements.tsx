import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, X, Printer, CheckCircle2, Banknote, RotateCcw, Trash2, FileText, Download, Users, FileSpreadsheet } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import SearchBox, { matches } from '../components/SearchBox';
import { ChartCard, Donut, Bars, SERIES, STATUS as SC, money } from '../components/Charts';
import { MODE_LABEL, feeText } from './Owners';

// 屋主對帳與撥款：每月結算（業主報表）、撥款清冊、屋主明細，附趨勢與各屋主長條圖

interface RentLine { property: string; unit: string; tenant: string; period: string; due: number; paid: number; pass: number; subsidy: number; status: string; dueDate: string }
interface ExpenseLine { date: string; property: string | null; unit: string | null; category: string; description: string | null; amount: number }
interface Row {
  owner: {
    id: string; name: string; phone: string; bankName?: string | null; bankCode?: string | null; bankAccount?: string | null; accountName?: string | null; payDay: number;
    mode: 'MANAGED' | 'SUBLEASE'; feeType: 'PERCENT' | 'FIXED'; feeRate?: string | null; fixedFee?: string | null; masterRent?: string | null;
  };
  statementId: string | null; status: 'NOT_SAVED' | 'DRAFT' | 'CONFIRMED' | 'PAID'; paidAt: string | null; note: string | null;
  mode: 'MANAGED' | 'SUBLEASE'; rentDue: number; rentCollected: number; managementFee: number; masterRent: number; ownerExpenses: number;
  adjustment: number; payable: number; companyIncome: number;
  details: { rents: RentLine[]; expenses: ExpenseLine[]; unpaid?: number; subsidy?: number };
}
interface Data {
  year: number; month: number; rows: Row[];
  summary: { owners: number; rentDue: number; rentCollected: number; payable: number; companyIncome: number; ownerExpenses: number; unpaidPayouts: number; paidAmount: number };
}

const STATUS: Record<Row['status'], [string, string]> = {
  NOT_SAVED: ['試算（未存檔）', 'bg-gray-100 text-gray-500'],
  DRAFT: ['試算', 'bg-gray-100 text-gray-600'],
  CONFIRMED: ['已確認', 'bg-blue-50 text-blue-600'],
  PAID: ['已撥款', 'bg-green-50 text-green-700'],
};
const RENT_STATUS: Record<string, string> = { PAID: '已繳', PARTIAL: '部分繳', PENDING: '待繳', OVERDUE: '逾期' };
const errMsg = (e: any) => e?.response?.data?.error ?? '操作失敗';

async function download(url: string, params: Record<string, unknown>, fallback: string) {
  const r = await api.get(url, { params, responseType: 'blob' });
  const cd = String(r.headers['content-disposition'] ?? '');
  const m = cd.match(/filename\*=UTF-8''([^;]+)/);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(r.data);
  a.download = m ? decodeURIComponent(m[1]) : fallback;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function OwnerStatements() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<Data | null>(null);
  const [trend, setTrend] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  const [detail, setDetail] = useState<Row | null>(null);
  const [toast, setToast] = useState('');

  function flash(m: string) { setToast(m); setTimeout(() => setToast(''), 3000); }
  async function load() {
    setLoading(true);
    const [d, t] = await Promise.all([api.get('/owner-statements', { params: { year, month } }), api.get('/owner-statements/trend', { params: { months: 6 } })]);
    setData(d.data); setTrend(t.data);
    setDetail((cur) => (cur ? d.data.rows.find((r: Row) => r.owner.id === cur.owner.id) ?? null : null));
    setLoading(false);
  }
  useEffect(() => { load(); }, [year, month]);

  async function generate(ownerId?: string) {
    setBusy(true);
    try {
      const r = await api.post('/owner-statements/generate', { year, month, ownerId });
      flash(`已存檔 ${r.data.saved} 位${r.data.skipped ? `，${r.data.skipped} 位已確認／已撥款不重算` : ''}`);
      await load();
    } catch (e) { flash(errMsg(e)); }
    setBusy(false);
  }
  async function ensureSaved(row: Row) {
    if (row.statementId) return row.statementId;
    await api.post('/owner-statements/generate', { year, month, ownerId: row.owner.id });
    const r = await api.get('/owner-statements', { params: { year, month } });
    return r.data.rows.find((x: Row) => x.owner.id === row.owner.id)?.statementId as string;
  }
  async function setRowStatus(row: Row, next: 'DRAFT' | 'CONFIRMED' | 'PAID') {
    try {
      const id = await ensureSaved(row);
      let body: Record<string, unknown> = { status: next };
      if (next === 'PAID') {
        if (row.status !== 'CONFIRMED') await api.put(`/owner-statements/${id}`, { status: 'CONFIRMED' });
        const d = prompt('撥款日期（YYYY-MM-DD）', new Date().toISOString().slice(0, 10));
        if (!d) { await load(); return; }
        body = { status: 'PAID', paidAt: d };
      }
      await api.put(`/owner-statements/${id}`, body);
      flash(next === 'PAID' ? '已標記撥款' : next === 'CONFIRMED' ? '已確認金額（之後不會再重算）' : '已退回試算');
      await load();
    } catch (e) { flash(errMsg(e)); }
  }
  async function remove(row: Row) {
    if (!row.statementId || !confirm(`刪除 ${row.owner.name} 這個月的結算存檔？（會回到即時試算）`)) return;
    try { await api.delete(`/owner-statements/${row.statementId}`); await load(); } catch (e) { flash(errMsg(e)); }
  }

  const rows = (data?.rows ?? []).filter((r) =>
    (status === 'ALL' || (status === 'PAID' ? r.status === 'PAID' : r.status !== 'PAID'))
    && matches(search, r.owner.name, r.owner.phone, r.owner.bankAccount, ...r.details.rents.map((x) => `${x.property} ${x.unit} ${x.tenant}`)));
  const s = data?.summary;
  const all = data?.rows ?? [];
  const statusSlices = [
    { name: '已撥款', value: all.filter((r) => r.status === 'PAID').length },
    { name: '已確認待撥', value: all.filter((r) => r.status === 'CONFIRMED').length },
    { name: '試算中', value: all.filter((r) => r.status === 'DRAFT' || r.status === 'NOT_SAVED').length },
  ];
  const perOwner = all.map((r) => ({ name: r.owner.name, 撥給屋主: Math.max(0, r.payable), 我方收入: Math.max(0, r.companyIncome), 屋主負擔費用: r.ownerExpenses }));

  return (
    <div className="p-4 md:p-6 max-w-6xl space-y-4">
      {toast && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg">{toast}</div>}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-gray-800">屋主對帳與撥款</h1>
          <p className="text-sm text-gray-500 mt-0.5">{year} 年 {month} 月：代收租金、抽成、屋主負擔的費用、該撥給屋主多少。</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link to="/owners" className="btn-secondary text-sm flex items-center gap-1.5"><Users className="w-4 h-4" />屋主資料</Link>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="input text-sm py-1.5 w-24" aria-label="年">
            {[now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => <option key={y} value={y}>{y} 年</option>)}
          </select>
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="input text-sm py-1.5 w-20" aria-label="月">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m} 月</option>)}
          </select>
          <button onClick={() => download('/owner-statements/payouts', { year, month }, '撥款清冊.xlsx').catch(() => flash('匯出失敗'))} className="btn-secondary text-sm flex items-center gap-1.5">
            <Download className="w-4 h-4" />撥款清冊
          </button>
          <button onClick={() => generate()} disabled={busy} className="btn-primary text-sm flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />存檔本月結算
          </button>
        </div>
      </div>

      <HowTo module="statements" />

      {s && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Tile label="本月代收租金" value={money(s.rentCollected)} sub={`應收 ${money(s.rentDue)}（不含代收代付）`} />
          <Tile label="應撥給屋主" value={money(s.payable)} tone="text-orange-600" sub={`${s.unpaidPayouts} 位還沒撥款`} />
          <Tile label="我方收入" value={money(s.companyIncome)} tone="text-brand" sub="抽成＋包租價差" />
          <Tile label="屋主負擔費用" value={money(s.ownerExpenses)} sub={`${s.owners} 位屋主`} />
        </div>
      )}

      {s && s.owners > 0 && (
        <div className="grid lg:grid-cols-3 gap-3" data-testid="owner-charts">
          <ChartCard title="近 6 個月" sub="實收租金、撥給屋主、我方收入" className="lg:col-span-2">
            <Bars data={trend} xKey="month" keys={['實收租金', '撥給屋主', '我方收入']} colors={[SERIES[0], SERIES[1], SERIES[2]]} height={220} />
          </ChartCard>
          <ChartCard title="本月撥款進度" sub={`已撥 ${money(s.paidAmount)}`}>
            <Donut data={statusSlices} colors={[SC.good, SERIES[0], SC.neutral]} center={`${statusSlices[0].value}/${all.length}`} />
          </ChartCard>
          <ChartCard title="各屋主本月" sub="撥給屋主／我方收入／屋主負擔費用" className="lg:col-span-3">
            <Bars data={perOwner} xKey="name" keys={['撥給屋主', '我方收入', '屋主負擔費用']} colors={[SERIES[1], SERIES[2], SERIES[4]]} vertical height={160} />
          </ChartCard>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100">
          {([['ALL', '全部'], ['UNPAID', '還沒撥款'], ['PAID', '已撥款']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setStatus(k)} className={`px-3 py-1 rounded-lg text-xs font-medium ${status === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}>{l}</button>
          ))}
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="搜尋屋主、帳號、房號、房客" />
      </div>

      {loading ? (
        <div className="text-center text-gray-400 py-16 text-sm">載入中...</div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 text-center py-16 text-gray-400 text-sm">
          {all.length === 0 ? <>還沒有屋主，請先到 <Link to="/owners" className="text-brand underline">屋主資料</Link> 新增，並指定他的物業</> : '沒有符合條件的結算'}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 border-b border-gray-100">
                <th className="px-4 py-2.5 text-left font-medium">屋主</th>
                <th className="px-2 py-2.5 text-right font-medium">實收租金</th>
                <th className="px-2 py-2.5 text-right font-medium">抽成／包租金</th>
                <th className="px-2 py-2.5 text-right font-medium">屋主負擔</th>
                <th className="px-2 py-2.5 text-right font-medium">應撥屋主</th>
                <th className="px-2 py-2.5 text-right font-medium">我方收入</th>
                <th className="px-2 py-2.5 text-center font-medium">狀態</th>
                <th className="px-4 py-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const [label, cls] = STATUS[r.status];
                return (
                  <tr key={r.owner.id} className="border-b border-gray-50 last:border-0 align-top" data-owner={r.owner.name}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-800 flex items-center gap-1.5">{r.owner.name}<span className="text-xs text-gray-400 font-normal">{MODE_LABEL[r.mode]}</span></div>
                      <div className="text-xs text-gray-400">{feeText({ ...r.owner, masterRent: r.masterRent })}・{r.owner.payDay} 號撥款</div>
                    </td>
                    <td className="px-2 py-3 text-right whitespace-nowrap">
                      {money(r.rentCollected)}
                      {r.rentCollected < r.rentDue && <div className="text-xs text-red-400">應收 {money(r.rentDue)}</div>}
                    </td>
                    <td className="px-2 py-3 text-right whitespace-nowrap text-gray-600">{money(r.mode === 'MANAGED' ? r.managementFee : r.masterRent)}</td>
                    <td className="px-2 py-3 text-right whitespace-nowrap text-gray-600">{r.ownerExpenses ? `−${money(r.ownerExpenses)}` : '—'}</td>
                    <td className={`px-2 py-3 text-right whitespace-nowrap font-bold ${r.payable < 0 ? 'text-red-500' : 'text-gray-800'}`}>
                      {money(r.payable)}
                      {!!r.adjustment && <div className="text-xs font-normal text-gray-400">含調整 {r.adjustment > 0 ? '+' : ''}{money(r.adjustment)}</div>}
                    </td>
                    <td className={`px-2 py-3 text-right whitespace-nowrap ${r.companyIncome < 0 ? 'text-red-500' : 'text-brand'}`}>{money(r.companyIncome)}</td>
                    <td className="px-2 py-3 text-center">
                      <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${cls}`}>{label}</span>
                      {r.paidAt && <div className="text-xs text-gray-400 mt-0.5">{new Date(r.paidAt).toLocaleDateString('zh-TW')}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1 flex-wrap">
                        <IconBtn title="明細、調整、列印" onClick={() => setDetail(r)}><FileText className="w-3.5 h-3.5" /></IconBtn>
                        <IconBtn title="下載業主報表（Excel）" onClick={() => download(`/owners/${r.owner.id}/report`, { year, month }, '業主報表.xlsx').catch(() => flash('匯出失敗'))}><FileSpreadsheet className="w-3.5 h-3.5 text-green-600" /></IconBtn>
                        {r.status !== 'PAID' && r.status !== 'CONFIRMED' && <IconBtn title="確認金額" onClick={() => setRowStatus(r, 'CONFIRMED')}><CheckCircle2 className="w-3.5 h-3.5 text-blue-500" /></IconBtn>}
                        {r.status !== 'PAID' && <IconBtn title="標記已撥款" onClick={() => setRowStatus(r, 'PAID')}><Banknote className="w-3.5 h-3.5 text-green-600" /></IconBtn>}
                        {(r.status === 'CONFIRMED' || r.status === 'PAID') && (
                          <IconBtn title={r.status === 'PAID' ? '改回已確認' : '退回試算（可重算、調整）'} onClick={() => setRowStatus(r, r.status === 'PAID' ? 'CONFIRMED' : 'DRAFT')}><RotateCcw className="w-3.5 h-3.5" /></IconBtn>
                        )}
                        {r.statementId && r.status !== 'PAID' && <IconBtn title="刪除存檔" onClick={() => remove(r)}><Trash2 className="w-3.5 h-3.5 text-red-400" /></IconBtn>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {detail && <DetailModal row={detail} year={year} month={month} onClose={() => setDetail(null)} onChanged={async (m) => { flash(m); await load(); }} ensureSaved={ensureSaved} />}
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

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return <button title={title} aria-label={title} onClick={onClick} className="p-1.5 rounded-lg border border-gray-100 hover:bg-gray-50 text-gray-500">{children}</button>;
}

/** 結算明細：調整、備註、列印對帳單、下載屋主明細（多個月） */
function DetailModal({ row, year, month, onClose, onChanged, ensureSaved }: {
  row: Row; year: number; month: number; onClose: () => void; onChanged: (msg: string) => Promise<void>; ensureSaved: (r: Row) => Promise<string>;
}) {
  const [adj, setAdj] = useState(String(row.adjustment || ''));
  const [note, setNote] = useState(row.note ?? '');
  const [err, setErr] = useState('');
  const ymd = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
  const [from, setFrom] = useState(ymd(month <= 6 ? year - 1 : year, ((month + 5) % 12) + 1));
  const [to, setTo] = useState(ymd(year, month));
  const editable = row.status === 'DRAFT' || row.status === 'NOT_SAVED';
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

  async function saveAdj() {
    setErr('');
    try {
      const id = await ensureSaved(row);
      await api.put(`/owner-statements/${id}`, { adjustment: Number(adj || 0), note });
      await onChanged('已更新調整與備註');
    } catch (e) { setErr(errMsg(e)); }
  }

  function print() {
    const w = window.open('', '_blank');
    if (!w) return;
    const rents = row.details.rents.map((x) => `<tr><td>${esc(x.property)} ${esc(x.unit)}</td><td>${esc(x.tenant)}</td><td>${esc(x.period)}</td><td class="r">${money(x.due)}</td><td class="r">${money(x.paid)}</td><td>${esc(RENT_STATUS[x.status] ?? x.status)}</td></tr>`).join('');
    const exps = row.details.expenses.map((x) => `<tr><td>${esc(x.date)}</td><td>${esc(x.property)} ${esc(x.unit)}</td><td>${esc(x.category)} ${esc(x.description)}</td><td class="r">${money(x.amount)}</td></tr>`).join('');
    const bank = [row.owner.bankName, row.owner.bankCode, row.owner.bankAccount, row.owner.accountName].filter(Boolean).map(esc).join(' ');
    w.document.write(`<!doctype html><html lang="zh-TW"><head><meta charset="utf-8"><title>${esc(row.owner.name)} ${year}年${month}月 業主報表</title>
<style>body{font-family:"Noto Sans TC",sans-serif;color:#222;padding:32px;max-width:760px;margin:auto}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{border-bottom:1px solid #ddd;padding:6px 4px;text-align:left}.r{text-align:right}.sum td{font-weight:bold;border-top:2px solid #222}.muted{color:#777;font-size:12px}</style></head><body>
<h1>業主報表　${year} 年 ${month} 月</h1><div class="muted">屋主：${esc(row.owner.name)}（${MODE_LABEL[row.mode]}）　撥款帳戶：${bank || '—'}</div>
<h2>結算</h2><table>
<tr><td>這期實收租金</td><td class="r">${money(row.rentCollected)}</td></tr>
${row.mode === 'MANAGED' ? `<tr><td>減：${esc(feeText({ ...row.owner, masterRent: row.masterRent }))}</td><td class="r">−${money(row.managementFee)}</td></tr>` : `<tr><td>包租租金</td><td class="r">${money(row.masterRent)}</td></tr>`}
<tr><td>減：屋主負擔費用</td><td class="r">−${money(row.ownerExpenses)}</td></tr>
${row.adjustment ? `<tr><td>調整${row.note ? `（${esc(row.note)}）` : ''}</td><td class="r">${row.adjustment > 0 ? '+' : '−'}${money(Math.abs(row.adjustment))}</td></tr>` : ''}
<tr class="sum"><td>應撥給屋主</td><td class="r">${money(row.payable)}</td></tr></table>
<h2>屋主明細</h2><table><tr><th>房間</th><th>房客</th><th>帳期</th><th class="r">應收</th><th class="r">實收</th><th>狀態</th></tr>${rents || '<tr><td colspan="6">這個月沒有帳單</td></tr>'}</table>
<h2>屋主負擔費用</h2><table><tr><th>日期</th><th>物業／房間</th><th>項目</th><th class="r">金額</th></tr>${exps || '<tr><td colspan="4">無</td></tr>'}</table>
<p class="muted">代收代付的費用（例如代收的大樓管理費）不計入租金，也不抽成。列印日期：${new Date().toLocaleDateString('zh-TW')}</p>
<script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
          <h2 className="font-semibold text-gray-800">{row.owner.name}・{year} 年 {month} 月</h2>
          <div className="flex items-center gap-2">
            <button onClick={print} className="btn-secondary text-xs flex items-center gap-1"><Printer className="w-3.5 h-3.5" />列印業主報表</button>
            <button onClick={onClose} aria-label="關閉"><X className="w-5 h-5 text-gray-400" /></button>
          </div>
        </div>
        <div className="p-5 space-y-5 text-sm">
          <div className="bg-warm rounded-xl p-4 space-y-1.5">
            <Line label="這期實收租金" value={money(row.rentCollected)} />
            {row.mode === 'MANAGED'
              ? <Line label={`減：${feeText({ ...row.owner, masterRent: row.masterRent })}`} value={`−${money(row.managementFee)}`} />
              : <Line label="包租租金（我方付屋主）" value={money(row.masterRent)} />}
            <Line label="減：屋主負擔費用" value={`−${money(row.ownerExpenses)}`} />
            {!!row.adjustment && <Line label="調整" value={`${row.adjustment > 0 ? '+' : '−'}${money(Math.abs(row.adjustment))}`} />}
            <div className="border-t border-gray-200 pt-1.5"><Line label="應撥給屋主" value={money(row.payable)} bold /></div>
            <Line label="我方收入" value={money(row.companyIncome)} />
            {!!row.details.subsidy && <p className="text-xs text-purple-700 pt-1">這期有政府租金補貼 {money(row.details.subsidy)} 直接撥給出租人，不在上面的金額裡。</p>}
          </div>

          <div className="border border-gray-100 rounded-xl p-3 space-y-2">
            <div className="text-xs font-semibold text-gray-600">手動調整與備註</div>
            <div className="flex gap-2 items-center">
              <input type="number" className="input w-36 py-1.5 text-sm" value={adj} onChange={(e) => setAdj(e.target.value)} disabled={!editable} placeholder="0" aria-label="調整金額" />
              <input className="input flex-1 py-1.5 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="說明，例：代墊修繕費退還" />
              <button onClick={saveAdj} className="btn-primary text-xs whitespace-nowrap">儲存</button>
            </div>
            <p className="text-xs text-gray-400">{editable ? '正數加給屋主、負數從撥款扣掉。' : '已確認的結算不能調整金額，要調請先「退回試算」；備註可以改。'}</p>
            {err && <p className="text-xs text-red-600">{err}</p>}
          </div>

          <div>
            <div className="font-semibold text-gray-700 mb-2">屋主明細</div>
            {row.details.rents.length === 0 ? <div className="text-gray-400 text-xs">這個月沒有帳單</div> : (
              <table className="w-full text-xs">
                <tbody>
                  {row.details.rents.map((x, i) => (
                    <tr key={i} className="border-b border-gray-50">
                      <td className="py-1.5">{x.property} {x.unit}</td>
                      <td className="py-1.5 text-gray-500">{x.tenant}</td>
                      <td className="py-1.5 text-gray-400">{x.period}</td>
                      <td className="py-1.5 text-right">{money(x.paid)} / {money(x.due)}</td>
                      <td className={`py-1.5 text-right ${x.status === 'OVERDUE' ? 'text-red-500' : 'text-gray-500'}`}>{RENT_STATUS[x.status] ?? x.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div>
            <div className="font-semibold text-gray-700 mb-2">屋主負擔費用</div>
            {row.details.expenses.length === 0 ? <div className="text-gray-400 text-xs">無（在「支出記錄」把支出設成「屋主負擔」才會列入）</div> : (
              <table className="w-full text-xs">
                <tbody>
                  {row.details.expenses.map((x, i) => (
                    <tr key={i} className="border-b border-gray-50">
                      <td className="py-1.5">{x.date}</td>
                      <td className="py-1.5 text-gray-500">{x.property} {x.unit}</td>
                      <td className="py-1.5">{x.category} {x.description}</td>
                      <td className="py-1.5 text-right">{money(x.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="border-t border-gray-100 pt-4 flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-500">下載多個月的屋主明細：</span>
            <input type="month" className="input w-auto py-1 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="從" />
            <span className="text-xs text-gray-400">～</span>
            <input type="month" className="input w-auto py-1 text-xs" value={to} onChange={(e) => setTo(e.target.value)} aria-label="到" />
            <button onClick={() => download(`/owners/${row.owner.id}/ledger`, { from, to }, '屋主明細.xlsx').catch(() => setErr('期間不正確（最多 36 個月）'))} className="btn-secondary text-xs flex items-center gap-1"><Download className="w-3.5 h-3.5" />Excel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return <div className={`flex justify-between gap-3 ${bold ? 'font-bold text-gray-800' : 'text-gray-600'}`}><span>{label}</span><span className="whitespace-nowrap">{value}</span></div>;
}
