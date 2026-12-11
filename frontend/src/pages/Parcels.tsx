import { useEffect, useMemo, useState } from 'react';
import { Package, Search, Plus, X, Check, Undo2, Send, Trash2, CornerUpLeft, Snowflake, Mail } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';

// 包裹代收：櫃台登記 → 自動 LINE 通知房客 → 領取／退回

interface Parcel {
  id: string; unitId: string | null; tenantId: string | null; recipient: string; kind: string; carrier: string | null; trackingNo: string | null; note: string | null;
  status: 'WAITING' | 'PICKED_UP' | 'RETURNED'; receivedAt: string; notifiedAt: string | null; pickedUpAt: string | null; pickedUpBy: string | null; returnedAt: string | null;
  room: string | null; tenantName: string | null; tenantPhone: string | null; lineBound: boolean;
}
interface UnitOpt { id: string; label: string; tenant: string | null }

const KINDS: Record<string, string> = { PACKAGE: '包裹', REGISTERED: '掛號信', COLD: '冷藏', MAIL: '信件', OTHER: '其他' };
const CARRIERS = ['黑貓', '新竹物流', '郵局', '7-11', '全家', '蝦皮', '嘉里', '宅配通', '順豐'];
const TABS = [['WAITING', '待領取'], ['PICKED_UP', '已領取'], ['RETURNED', '已退回'], ['', '全部']] as const;
const t = (s: string) => new Date(s).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const daysAgo = (s: string) => Math.floor((Date.now() - new Date(s).getTime()) / 864e5);

export default function Parcels() {
  const [tab, setTab] = useState<string>('WAITING');
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ list: Parcel[]; counts: Record<string, number> } | null>(null);
  const [units, setUnits] = useState<UnitOpt[]>([]);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };

  const load = () => api.get('/parcels', { params: { status: tab || undefined, q: q || undefined } }).then((r) => setData(r.data)).catch(() => {});
  useEffect(() => { const h = setTimeout(load, 200); return () => clearTimeout(h); }, [tab, q]);
  useEffect(() => {
    Promise.all([api.get('/properties'), api.get('/contracts')]).then(([p, c]) => {
      const active = new Map<string, string>();
      for (const x of c.data) if (x.status === 'ACTIVE') active.set(x.unitId, x.tenant?.name);
      setUnits(p.data.flatMap((pp: any) => (pp.units ?? []).map((u: any) => ({ id: u.id, label: `${pp.name} ${u.unitNumber}`, tenant: active.get(u.id) ?? null }))));
    }).catch(() => {});
  }, []);

  async function act(fn: () => Promise<string | null>) {
    try { const m = await fn(); if (m) flash(m); load(); } catch { /* api client 已提示 */ }
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-gray-800">包裹代收</h1>
          <p className="text-sm text-gray-500 mt-1">管理室代收包裹時登記一下，系統會用 LINE 通知房客；放超過 3 天沒領會每 3 天再提醒一次（可在「設定 → LINE 自動通知」關閉）。</p>
        </div>
        <button onClick={() => setAdding(true)} className="btn-primary text-sm flex items-center gap-1.5"><Plus className="w-4 h-4" />登記包裹</button>
      </div>

      <HowTo module="parcels" />

      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100">
          {TABS.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}>
              {l}{k && data?.counts[k] ? ` ${data.counts[k]}` : ''}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[180px]"><Search className="w-4 h-4 text-gray-300 absolute left-2.5 top-2.5" /><input className="input h-9 text-sm pl-8" placeholder="收件人、房號、單號、物流" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>

      {!data ? <div className="text-gray-400 text-sm py-10 text-center">載入中...</div> : data.list.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-12 text-center text-sm text-gray-400">{tab === 'WAITING' ? '目前沒有待領取的包裹' : '沒有紀錄'}</div>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {data.list.map((p) => {
            const old = p.status === 'WAITING' ? daysAgo(p.receivedAt) : 0;
            return (
              <div key={p.id} className="bg-white rounded-2xl border border-gray-100 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-gray-800 flex items-center gap-1.5">
                      {p.kind === 'COLD' ? <Snowflake className="w-4 h-4 text-sky-500" /> : p.kind === 'REGISTERED' || p.kind === 'MAIL' ? <Mail className="w-4 h-4 text-amber-500" /> : <Package className="w-4 h-4 text-gray-400" />}
                      {p.room ?? '（未指定房間）'}・{p.recipient}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">{KINDS[p.kind]}{p.carrier && `・${p.carrier}`}{p.trackingNo && ` ${p.trackingNo}`}</div>
                    {p.note && <div className="text-xs text-gray-400 mt-0.5">{p.note}</div>}
                  </div>
                  <div className="text-right text-xs text-gray-400 flex-shrink-0">
                    <div>{t(p.receivedAt)} 到</div>
                    {old >= 3 && <div className="text-red-500 font-medium">已放 {old} 天</div>}
                  </div>
                </div>
                <div className="text-xs mt-2 text-gray-500">
                  {p.status === 'WAITING' && (p.notifiedAt ? <span className="text-green-600">已 LINE 通知</span> : p.tenantId ? (p.lineBound ? '尚未通知' : '房客沒綁 LINE，請電話通知' + (p.tenantPhone ? `（${p.tenantPhone}）` : '')) : '沒有對應房客，不會通知')}
                  {p.status === 'PICKED_UP' && `${t(p.pickedUpAt!)} 由 ${p.pickedUpBy ?? p.recipient} 領取`}
                  {p.status === 'RETURNED' && `${t(p.returnedAt!)} 已退回`}
                </div>
                <div className="flex gap-1.5 mt-3 flex-wrap">
                  {p.status === 'WAITING' ? (
                    <>
                      <button onClick={() => act(async () => {
                        const by = prompt('領取人（本人直接按確定）：', p.recipient);
                        if (by === null) return null;
                        await api.post(`/parcels/${p.id}/pickup`, { by });
                        return '已標記領取';
                      })} className="btn-primary text-xs px-3 py-1.5 flex items-center gap-1"><Check className="w-3.5 h-3.5" />領取</button>
                      {p.tenantId && p.lineBound && <button onClick={() => act(async () => { const { data: d } = await api.post(`/parcels/${p.id}/notify`); return d.sent ? '已再次通知' : '通知沒送出（可能關閉了包裹通知）'; })} className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1"><Send className="w-3.5 h-3.5" />再通知</button>}
                      <button onClick={() => act(async () => {
                        const note = prompt('退回原因（例：拒收、查無此人）：', '');
                        if (note === null) return null;
                        await api.post(`/parcels/${p.id}/return`, { note });
                        return '已標記退回';
                      })} className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1"><CornerUpLeft className="w-3.5 h-3.5" />退回</button>
                    </>
                  ) : (
                    <button onClick={() => act(async () => { await api.post(`/parcels/${p.id}/undo`); return '已改回待領取'; })} className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1"><Undo2 className="w-3.5 h-3.5" />改回待領取</button>
                  )}
                  <button onClick={() => act(async () => { if (!confirm('刪除這筆登記？')) return null; await api.delete(`/parcels/${p.id}`); return '已刪除'; })} className="text-xs text-gray-300 hover:text-red-500 px-2 ml-auto"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {adding && <AddParcel units={units} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); flash(m); load(); }} />}
      {toast && <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg z-[60]">{toast}</div>}
    </div>
  );
}

function AddParcel({ units, onClose, onDone }: { units: UnitOpt[]; onClose: () => void; onDone: (m: string) => void }) {
  const [unitQ, setUnitQ] = useState('');
  const [f, setF] = useState({ unitId: '', recipient: '', kind: 'PACKAGE', carrier: '', trackingNo: '', note: '', count: 1 });
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const matched = useMemo(() => (unitQ ? units.filter((u) => `${u.label} ${u.tenant ?? ''}`.toLowerCase().includes(unitQ.toLowerCase())).slice(0, 8) : []), [unitQ, units]);
  const unit = units.find((u) => u.id === f.unitId);

  async function submit() {
    setBusy(true); setErr('');
    const one = { unitId: f.unitId || undefined, recipient: f.recipient || undefined, kind: f.kind, carrier: f.carrier, trackingNo: f.trackingNo, note: f.note };
    try {
      const { data } = await api.post('/parcels', { items: Array.from({ length: Math.max(1, Math.min(20, f.count)) }, () => one), notify });
      onDone(`已登記 ${data.ids.length} 件${data.notified ? '，已 LINE 通知房客' : ''}`);
    } catch (e: any) { setErr(e.response?.data?.error ?? '登記失敗'); } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="font-bold text-gray-800">登記包裹</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-3">
          <label className="block"><span className="text-xs text-gray-500">房間（輸入房號或房客名字）</span>
            {unit ? (
              <div className="flex items-center justify-between input mt-1"><span>{unit.label}{unit.tenant && `・${unit.tenant}`}</span><button onClick={() => setF({ ...f, unitId: '' })} className="text-gray-400"><X className="w-4 h-4" /></button></div>
            ) : (
              <>
                <input className="input mt-1" autoFocus value={unitQ} onChange={(e) => setUnitQ(e.target.value)} placeholder="例：101、王小明" />
                {matched.length > 0 && (
                  <div className="border border-gray-100 rounded-xl mt-1 divide-y divide-gray-50">
                    {matched.map((u) => <button key={u.id} type="button" onClick={() => { setF({ ...f, unitId: u.id }); setUnitQ(''); }} className="block w-full text-left px-3 py-2 text-sm hover:bg-gray-50">{u.label}<span className="text-gray-400">{u.tenant ? `・${u.tenant}` : '・空房'}</span></button>)}
                  </div>
                )}
              </>
            )}
          </label>
          <label className="block"><span className="text-xs text-gray-500">收件人{unit?.tenant ? `（留白 = ${unit.tenant}）` : ''}</span>
            <input className="input mt-1" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} /></label>
          <div className="flex gap-1 flex-wrap">
            {Object.entries(KINDS).map(([k, l]) => <button key={k} type="button" onClick={() => setF({ ...f, kind: k })} className={`text-xs px-3 py-1.5 rounded-full border ${f.kind === k ? 'bg-brand text-white border-brand' : 'border-gray-200 text-gray-500'}`}>{l}</button>)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-xs text-gray-500">物流</span>
              <input className="input mt-1" list="carriers" value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} />
              <datalist id="carriers">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist></label>
            <label className="block"><span className="text-xs text-gray-500">單號（選填）</span>
              <input className="input mt-1" value={f.trackingNo} onChange={(e) => setF({ ...f, trackingNo: e.target.value })} /></label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block col-span-2"><span className="text-xs text-gray-500">備註（選填）</span>
              <input className="input mt-1" placeholder="例：放在 B1 冰箱" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
            <label className="block"><span className="text-xs text-gray-500">件數</span>
              <input type="number" min={1} max={20} className="input mt-1" value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) || 1 })} /></label>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" className="accent-brand" checked={notify} onChange={(e) => setNotify(e.target.checked)} />用 LINE 通知房客</label>
          {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}
          <button disabled={busy || (!f.unitId && !f.recipient.trim())} onClick={submit} className="btn-primary w-full disabled:opacity-50">{busy ? '登記中…' : '登記'}</button>
        </div>
      </div>
    </div>
  );
}
