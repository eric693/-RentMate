import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, Download, Plus, X, Link2, FileText } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import { ChartCard, Donut, Bars, SERIES, STATUS as SC, money } from '../components/Charts';

// 多間合約（企業承租）總覽：一個房客租多間，各間收租、到期、未繳一頁看完，可批次加簽、匯出合併報表

interface Row {
  id: string; unitId: string; room: string; propertyName: string; unitNumber: string;
  startDate: string; endDate: string; openEnded: boolean; status: string;
  monthlyRent: number; deposit: number; depositPaid: boolean; billingCycle: number; signed: boolean;
  outstanding: number; overdue: number; monthDue: number; monthPaid: number; monthStatus: string | null;
}
interface Data {
  tenant: { id: string; name: string; phone: string; email: string | null; tenantType: string; companyName: string | null; companyTaxId: string | null; lineBound: boolean };
  year: number; month: number; contracts: Row[]; trend: Record<string, any>[]; statusCounts: Record<string, number>;
  summary: { units: number; monthlyRent: number; deposit: number; depositUnpaid: number; outstanding: number; overdue: number; monthDue: number; monthPaid: number; nextEnd: string | null };
}
interface UnitOpt { id: string; unitNumber: string; monthlyRent: number | string; status: string }
interface PropOpt { id: string; name: string; units: UnitOpt[] }

const C_LABEL: Record<string, [string, string]> = {
  ACTIVE: ['生效中', 'bg-green-50 text-green-700'], PENDING: ['待生效', 'bg-blue-50 text-blue-600'],
  EXPIRED: ['已到期', 'bg-gray-100 text-gray-500'], TERMINATED: ['已終止', 'bg-gray-100 text-gray-500'],
};
const R_LABEL: Record<string, string> = { PAID: '已繳', PARTIAL: '部分繳', PENDING: '待繳', OVERDUE: '逾期' };
const d = (v: string) => new Date(v).toLocaleDateString('zh-TW');
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

export default function TenantOverview() {
  const { id } = useParams<{ id: string }>();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [showEnded, setShowEnded] = useState(false);
  const [batch, setBatch] = useState(false);
  const [toast, setToast] = useState('');
  const [from, setFrom] = useState(ym(now.getFullYear(), 1));
  const [to, setTo] = useState(ym(now.getFullYear(), now.getMonth() + 1));

  function flash(m: string) { setToast(m); setTimeout(() => setToast(''), 3000); }
  function load() {
    api.get(`/tenants/${id}/overview`, { params: { year, month } })
      .then((r) => setData(r.data)).catch((e) => setError(e?.response?.data?.error ?? '載入失敗'));
  }
  useEffect(load, [id, year, month]);

  async function exportReport() {
    try {
      const r = await api.get(`/tenants/${id}/report`, { params: { from, to }, responseType: 'blob' });
      const cd = String(r.headers['content-disposition'] ?? '');
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.data); a.download = m ? decodeURIComponent(m[1]) : '合併報表.xlsx'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { flash('期間不正確（最多 36 個月）'); }
  }
  async function copyPayLink() {
    const { data: r } = await api.get(`/tenants/${id}/pay-link`);
    await navigator.clipboard?.writeText(r.url);
    flash('已複製付款連結，房客打開可看到所有房間的帳單');
  }

  if (error) return <div className="p-6 text-sm text-red-500">{error}</div>;
  if (!data) return <div className="p-6 text-sm text-gray-400">載入中...</div>;
  const t = data.tenant, s = data.summary;
  const title = t.tenantType === 'COMPANY' && t.companyName ? t.companyName : t.name;
  const rows = data.contracts.filter((c) => showEnded || c.status === 'ACTIVE' || c.status === 'PENDING');
  const live = data.contracts.filter((c) => c.status === 'ACTIVE' || c.status === 'PENDING');
  const perRoom = live.map((c) => ({ name: c.room, 已收: c.monthPaid, 未收: Math.max(0, c.monthDue - c.monthPaid) }));
  const sc = data.statusCounts;
  const statusSlices = [
    { name: '已繳', value: sc.PAID ?? 0 }, { name: '部分繳', value: sc.PARTIAL ?? 0 },
    { name: '待繳', value: sc.PENDING ?? 0 }, { name: '逾期', value: sc.OVERDUE ?? 0 },
  ];
  const byProp = Object.entries(live.reduce<Record<string, number>>((m, c) => { m[c.propertyName] = (m[c.propertyName] ?? 0) + c.monthlyRent; return m; }, {}))
    .map(([name, value]) => ({ name, value }));

  return (
    <div className="p-4 md:p-6 max-w-6xl space-y-4">
      {toast && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg">{toast}</div>}
      <Link to="/tenants" className="text-xs text-gray-500 flex items-center gap-1 hover:text-brand"><ArrowLeft className="w-3.5 h-3.5" />回租客</Link>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-gray-800 flex items-center gap-2"><Building2 className="w-5 h-5 text-brand" />{title}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {t.companyTaxId && <>統編 {t.companyTaxId}・</>}聯絡人 {t.name} {t.phone}{t.lineBound && '・已綁 LINE'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={copyPayLink} className="btn-secondary text-sm flex items-center gap-1.5"><Link2 className="w-4 h-4" />付款連結</button>
          <button onClick={() => setBatch(true)} className="btn-primary text-sm flex items-center gap-1.5"><Plus className="w-4 h-4" />一次加簽多間</button>
        </div>
      </div>

      <HowTo module="corporate" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="承租中" value={`${s.units} 間`} sub={`月租合計 ${money(s.monthlyRent)}`} />
        <Tile label={`${data.month} 月收租`} value={`${money(s.monthPaid)}`} sub={`應收 ${money(s.monthDue)}`} tone={s.monthPaid >= s.monthDue ? 'text-green-600' : 'text-gray-800'} />
        <Tile label="目前未繳" value={money(s.outstanding)} sub={s.overdue ? `逾期 ${s.overdue} 筆` : '沒有逾期'} tone={s.overdue ? 'text-red-500' : 'text-gray-800'} />
        <Tile label="押金" value={money(s.deposit)} sub={s.depositUnpaid ? `未收 ${money(s.depositUnpaid)}` : '已收齊'} />
      </div>

      {live.length > 0 && (
        <div className="grid lg:grid-cols-3 gap-3" data-testid="corp-charts">
          <ChartCard title="近 12 個月" sub="所有房間合計的應收與實收" className="lg:col-span-2">
            <Bars data={data.trend} xKey="month" keys={['應收', '實收']} colors={[SC.neutral, SERIES[0]]} height={220} />
          </ChartCard>
          <ChartCard title={`${data.month} 月帳單`} sub="各間繳費狀態">
            <Donut data={statusSlices} colors={[SC.good, SC.warning, SC.neutral, SC.critical]} center={`${statusSlices[0].value}/${statusSlices.reduce((a, b) => a + b.value, 0)}`} />
          </ChartCard>
          <ChartCard title={`${data.month} 月各間收租`} sub="已收／未收" className="lg:col-span-2">
            <Bars data={perRoom} xKey="name" keys={['已收', '未收']} colors={[SC.good, SC.critical]} stacked vertical height={140} />
          </ChartCard>
          <ChartCard title="月租分佈" sub="依物業">
            <Donut data={byProp} format={money} center={`${byProp.length} 棟`} />
          </ChartCard>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="input text-sm py-1.5 w-24" aria-label="年">
          {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => <option key={y} value={y}>{y} 年</option>)}
        </select>
        <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="input text-sm py-1.5 w-20" aria-label="月">
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m} 月</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-gray-500 ml-1">
          <input type="checkbox" className="accent-brand" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} />顯示已結束的合約
        </label>
        <div className="ml-auto flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-gray-500">合併報表</span>
          <input type="month" className="input w-auto py-1 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="從" />
          <span className="text-xs text-gray-400">～</span>
          <input type="month" className="input w-auto py-1 text-xs" value={to} onChange={(e) => setTo(e.target.value)} aria-label="到" />
          <button onClick={exportReport} className="btn-secondary text-xs flex items-center gap-1"><Download className="w-3.5 h-3.5" />Excel</button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 text-center py-14 text-gray-400 text-sm">還沒有合約，按「一次加簽多間」開始</div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 border-b border-gray-100">
                <th className="px-4 py-2.5 text-left font-medium">房間</th>
                <th className="px-2 py-2.5 text-left font-medium">租期</th>
                <th className="px-2 py-2.5 text-right font-medium">月租</th>
                <th className="px-2 py-2.5 text-right font-medium">{data.month} 月</th>
                <th className="px-2 py-2.5 text-right font-medium">未繳</th>
                <th className="px-2 py-2.5 text-center font-medium">合約</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const [cl, cc] = C_LABEL[c.status] ?? [c.status, 'bg-gray-100 text-gray-500'];
                return (
                  <tr key={c.id} className="border-b border-gray-50 last:border-0" data-room={c.room}>
                    <td className="px-4 py-2.5 font-medium text-gray-800 whitespace-nowrap">{c.room}</td>
                    <td className="px-2 py-2.5 text-xs text-gray-500 whitespace-nowrap">{d(c.startDate)} ～ {c.openEnded ? '不定期' : d(c.endDate)}</td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap">{money(c.monthlyRent)}</td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap">
                      {c.monthStatus ? <><span className={c.monthStatus === 'OVERDUE' ? 'text-red-500' : c.monthStatus === 'PAID' ? 'text-green-600' : 'text-gray-600'}>{R_LABEL[c.monthStatus]}</span><div className="text-xs text-gray-400">{money(c.monthPaid)} / {money(c.monthDue)}</div></> : <span className="text-xs text-gray-300">—</span>}
                    </td>
                    <td className={`px-2 py-2.5 text-right whitespace-nowrap ${c.outstanding ? 'text-red-500 font-medium' : 'text-gray-300'}`}>{c.outstanding ? money(c.outstanding) : '—'}</td>
                    <td className="px-2 py-2.5 text-center"><span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${cc}`}>{cl}</span>{!c.signed && c.status !== 'EXPIRED' && c.status !== 'TERMINATED' && <div className="text-xs text-orange-500 mt-0.5">未簽署</div>}</td>
                    <td className="px-4 py-2.5 text-right"><Link to={`/contracts?q=${encodeURIComponent(c.unitNumber)}`} className="text-xs text-brand flex items-center gap-1 justify-end"><FileText className="w-3.5 h-3.5" />合約</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {batch && <BatchModal tenantId={t.id} tenantLabel={title} onClose={() => setBatch(false)} onDone={(n) => { setBatch(false); flash(`已建立 ${n} 份合約，帳單已排好`); load(); }} />}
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

/** 一次加簽多間：選房間、每間月租／押金可各自改，其他條件共用 */
export function BatchModal({ tenantId, tenantLabel, onClose, onDone }: { tenantId: string; tenantLabel: string; onClose: () => void; onDone: (n: number) => void }) {
  const [props, setProps] = useState<PropOpt[]>([]);
  const [picked, setPicked] = useState<Record<string, { rent: string; deposit: string }>>({});
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ startDate: today, endDate: '', openEnded: false, rentDueDay: '5', depositPaid: false, notes: '' });
  const [onlyVacant, setOnlyVacant] = useState(true);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.get('/properties').then((r) => setProps(r.data)); }, []);

  const toggle = (u: UnitOpt) => setPicked((p) => {
    const n = { ...p };
    if (n[u.id]) delete n[u.id]; else n[u.id] = { rent: String(Number(u.monthlyRent) || ''), deposit: String((Number(u.monthlyRent) || 0) * 2 || '') };
    return n;
  });
  const ids = Object.keys(picked);
  const total = ids.reduce((s, k) => s + (Number(picked[k].rent) || 0), 0);
  const unitName = (uid: string) => { for (const p of props) { const u = p.units.find((x) => x.id === uid); if (u) return `${p.name} ${u.unitNumber}`; } return uid; };

  async function submit() {
    setErr('');
    if (!ids.length) return setErr('請至少選一間房');
    if (!f.openEnded && !f.endDate) return setErr('請填到期日，或勾選不定期');
    setSaving(true);
    try {
      const r = await api.post('/contracts/batch', {
        tenantId, startDate: f.startDate, endDate: f.endDate, openEnded: f.openEnded, rentDueDay: f.rentDueDay, depositPaid: f.depositPaid, notes: f.notes,
        units: ids.map((k) => ({ unitId: k, monthlyRent: picked[k].rent, depositAmount: picked[k].deposit })),
      });
      onDone(r.data.created);
    } catch (e: any) { setErr(e?.response?.data?.error ?? '建立失敗'); }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-xl max-h-[92vh] flex flex-col" data-testid="batch-modal">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800">一次加簽多間・{tenantLabel}</h2>
          <button onClick={onClose} aria-label="關閉"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block text-xs text-gray-500">起租日<input type="date" className="input mt-1" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
            <label className="block text-xs text-gray-500">到期日<input type="date" className="input mt-1" value={f.endDate} disabled={f.openEnded} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></label>
            <label className="block text-xs text-gray-500">每月繳租日<input type="number" min={1} max={31} className="input mt-1" value={f.rentDueDay} onChange={(e) => setF({ ...f, rentDueDay: e.target.value })} /></label>
            <div className="flex flex-col justify-end gap-1 text-xs text-gray-600 pb-1">
              <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" checked={f.openEnded} onChange={(e) => setF({ ...f, openEnded: e.target.checked })} />不定期</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" checked={f.depositPaid} onChange={(e) => setF({ ...f, depositPaid: e.target.checked })} />押金已收</label>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs text-gray-500">選房間（已選 {ids.length} 間，月租合計 {money(total)}）</span>
              <label className="flex items-center gap-1.5 text-xs text-gray-500"><input type="checkbox" className="accent-brand" checked={onlyVacant} onChange={(e) => setOnlyVacant(e.target.checked)} />只顯示空房</label>
            </div>
            <div className="space-y-3 max-h-64 overflow-y-auto border border-gray-100 rounded-xl p-3">
              {props.map((p) => {
                const us = p.units.filter((u) => !onlyVacant || u.status === 'VACANT' || picked[u.id]);
                if (!us.length) return null;
                return (
                  <div key={p.id}>
                    <div className="text-xs font-semibold text-gray-600 mb-1">{p.name}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {us.map((u) => (
                        <button type="button" key={u.id} onClick={() => toggle(u)} data-unit={`${p.name} ${u.unitNumber}`}
                          className={`text-xs px-2.5 py-1 rounded-lg border ${picked[u.id] ? 'border-brand bg-brand text-white' : 'border-gray-200 text-gray-600 hover:border-brand'}`}>
                          {u.unitNumber}{u.status !== 'VACANT' && <span className="opacity-70">（{u.status === 'OCCUPIED' ? '出租中' : '其他'}）</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {props.every((p) => !p.units.some((u) => !onlyVacant || u.status === 'VACANT')) && <div className="text-xs text-gray-400 text-center py-4">沒有空房</div>}
            </div>
          </div>
          {ids.length > 0 && (
            <div className="border border-gray-100 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead><tr className="bg-warm text-gray-500"><th className="text-left px-3 py-1.5 font-medium">房間</th><th className="text-right px-3 py-1.5 font-medium">月租</th><th className="text-right px-3 py-1.5 font-medium">押金</th></tr></thead>
                <tbody>
                  {ids.map((k) => (
                    <tr key={k} className="border-t border-gray-50">
                      <td className="px-3 py-1.5 text-gray-700">{unitName(k)}</td>
                      <td className="px-3 py-1"><input type="number" min={1} className="input py-1 text-xs text-right w-28 ml-auto" value={picked[k].rent} onChange={(e) => setPicked({ ...picked, [k]: { ...picked[k], rent: e.target.value } })} aria-label={`${unitName(k)} 月租`} /></td>
                      <td className="px-3 py-1"><input type="number" min={0} className="input py-1 text-xs text-right w-28 ml-auto" value={picked[k].deposit} onChange={(e) => setPicked({ ...picked, [k]: { ...picked[k], deposit: e.target.value } })} aria-label={`${unitName(k)} 押金`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <label className="block text-xs text-gray-500">備註（每份合約都會帶）<input className="input mt-1" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
          <p className="text-xs text-gray-400">每間各自一份合約、各自出帳單；租約書可到「合約」逐份產生或送簽。</p>
          {err && <p className="text-sm text-red-500">{err}</p>}
        </div>
        <div className="flex gap-2 px-5 py-4 border-t border-gray-100">
          <button onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button onClick={submit} disabled={saving} className="btn-primary flex-1 disabled:opacity-50">{saving ? '建立中…' : `建立 ${ids.length} 份合約`}</button>
        </div>
      </div>
    </div>
  );
}
