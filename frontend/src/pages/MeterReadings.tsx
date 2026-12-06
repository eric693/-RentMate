import { useEffect, useState } from 'react';
import { Gauge, Check, X, Pencil } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';

// 抄表紀錄：租客在 LINE 回報的電表度數，確認後電費併入下個月租金單

interface Reading {
  id: string; period: string; status: 'PENDING' | 'CONFIRMED' | 'REJECTED'; room: string; tenant: string;
  reading: number; prevReading: number | null; kwh: number | null; unitPrice: number | null; amount: number | null;
  photo: string | null; createdAt: string; confirmedAt: string | null;
}
interface UnitRow { id: string; room: string; tenant: string; contractId?: string; lastReading: number | null; lineBound: boolean }

const STATUS = { PENDING: ['待確認', 'bg-amber-50 text-amber-700'], CONFIRMED: ['已確認', 'bg-green-50 text-green-700'], REJECTED: ['已退回', 'bg-gray-100 text-gray-500'] } as const;
const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;

export default function MeterReadings() {
  const [rows, setRows] = useState<Reading[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [tab, setTab] = useState<'PENDING' | 'ALL'>('PENDING');
  const [edit, setEdit] = useState<{ id: string; v: string } | null>(null);
  const [manual, setManual] = useState<{ unitId: string; v: string }>({ unitId: '', v: '' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const { data } = await api.get('/meter-readings');
    setRows(data.readings);
    setUnits(data.units);
  }
  useEffect(() => { load(); }, []);

  async function act(id: string, fn: () => Promise<any>, ok: (d: any) => string) {
    setBusy(id); setErr(''); setMsg('');
    try {
      const { data } = await fn();
      setMsg(ok(data));
      await load();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '操作失敗');
    } finally { setBusy(null); }
  }

  const list = tab === 'PENDING' ? rows.filter((r) => r.status === 'PENDING') : rows;
  const pending = rows.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="px-6 py-6 max-w-5xl">
      <div className="flex items-center gap-2 mb-1"><Gauge className="w-5 h-5 text-brand" /><h1 className="text-xl font-bold text-gray-800">抄表紀錄</h1></div>
      <p className="text-xs text-gray-400 mb-4">租客在 LINE 回報電表度數，確認後依用量 × 電價把電費併入下個月租金單。電價、抄表日在「設定 → 通知設定 → LINE 自動通知」。</p>
      <HowTo module="meters" />

      {msg && <p className="text-sm text-green-600 mb-2">{msg}</p>}
      {err && <p className="text-sm text-red-500 mb-2">{err}</p>}

      <div className="flex gap-1 bg-white rounded-xl p-1 shadow-sm border border-gray-100 w-fit mb-3">
        {(['PENDING', 'ALL'] as const).map((k) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${tab === k ? 'bg-brand text-white' : 'text-gray-500'}`}>
            {k === 'PENDING' ? `待確認 (${pending})` : `全部 (${rows.length})`}
          </button>
        ))}
      </div>

      <div className="space-y-2 mb-8">
        {list.length === 0 && <div className="bg-white rounded-2xl border border-gray-100 text-center py-10 text-sm text-gray-400">{tab === 'PENDING' ? '沒有待確認的抄表' : '還沒有抄表紀錄'}</div>}
        {list.map((r) => (
          <div key={r.id} className="card flex gap-3 items-start">
            {r.photo ? <a href={`/api${r.photo}`} target="_blank" rel="noreferrer"><img src={`/api${r.photo}`} alt="電表照片" className="w-16 h-16 object-cover rounded-lg border border-gray-100" /></a>
              : <div className="w-16 h-16 rounded-lg bg-gray-50 flex items-center justify-center text-[10px] text-gray-300">無照片</div>}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm">{r.room}</span>
                <span className="text-xs text-gray-400">{r.tenant}・{r.period}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
              </div>
              <div className="text-sm text-gray-600 mt-1">
                {r.prevReading != null ? <>{r.prevReading} → <strong>{r.reading}</strong> 度・用電 {r.kwh} 度 × {r.unitPrice ?? '—'} 元 = <strong>{r.amount != null ? NT(r.amount) : '—'}</strong></>
                  : <>度數 <strong>{r.reading}</strong>（第一次回報，作為起始度數，不計費）</>}
              </div>
              {edit?.id === r.id && (
                <div className="flex gap-2 mt-2">
                  <input type="number" step="0.1" className="input w-36 text-sm" value={edit.v} onChange={(e) => setEdit({ id: r.id, v: e.target.value })} autoFocus />
                  <button onClick={() => act(r.id, () => api.put(`/meter-readings/${r.id}`, { reading: edit.v }), () => '已修改度數').then(() => setEdit(null))} className="btn-primary text-xs">儲存</button>
                  <button onClick={() => setEdit(null)} className="btn-secondary text-xs">取消</button>
                </div>
              )}
            </div>
            {r.status === 'PENDING' && edit?.id !== r.id && (
              <div className="flex flex-col gap-1.5 flex-shrink-0">
                <button disabled={busy === r.id} onClick={() => act(r.id, () => api.post(`/meter-readings/${r.id}/confirm`), (d) => (d.amount > 0 ? `已確認，電費 ${NT(d.amount)} 併入 ${d.month} 帳單${d.tenantNotified ? '並通知租客' : ''}` : '已確認起始度數'))}
                  className="btn-primary text-xs flex items-center gap-1 disabled:opacity-50"><Check className="w-3.5 h-3.5" />確認</button>
                <button onClick={() => setEdit({ id: r.id, v: String(r.reading) })} className="btn-secondary text-xs flex items-center gap-1"><Pencil className="w-3.5 h-3.5" />改度數</button>
                <button disabled={busy === r.id} onClick={() => confirm('退回這筆抄表？') && act(r.id, () => api.post(`/meter-readings/${r.id}/reject`), () => '已退回')}
                  className="text-xs text-red-400 hover:text-red-600 flex items-center gap-1 justify-center"><X className="w-3.5 h-3.5" />退回</button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="card">
        <div className="font-semibold text-gray-700 text-sm mb-1">自己登錄度數</div>
        <p className="text-xs text-gray-400 mb-3">租客沒綁 LINE 或您現場抄表時，直接在這裡輸入；登錄後一樣要按「確認」才會計費。</p>
        <div className="flex gap-2 flex-wrap items-end">
          <label className="block"><span className="text-xs text-gray-500">房間</span>
            <select className="input mt-1" value={manual.unitId} onChange={(e) => setManual({ ...manual, unitId: e.target.value })}>
              <option value="">選擇房間</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.room}・{u.tenant}{u.lastReading != null ? `（上次 ${u.lastReading}）` : '（尚無起始度數）'}</option>)}
            </select></label>
          <label className="block"><span className="text-xs text-gray-500">本次度數</span><input type="number" step="0.1" className="input mt-1 w-36" value={manual.v} onChange={(e) => setManual({ ...manual, v: e.target.value })} /></label>
          <button disabled={!manual.unitId || !manual.v || busy === 'manual'} onClick={() => act('manual', () => api.post('/meter-readings', { unitId: manual.unitId, reading: manual.v }), () => '已登錄，請在上方確認').then(() => setManual({ unitId: '', v: '' }))}
            className="btn-primary text-sm disabled:opacity-50">登錄</button>
        </div>
      </div>
    </div>
  );
}
