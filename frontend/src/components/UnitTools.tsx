import { useMemo, useState } from 'react';
import { X, Plus, Trash2, Camera } from 'lucide-react';
import api from '../api/client';
import { Equipment, FeeDefault, FeeSetting, Property, Unit } from '../types';
import { COMMON_EQUIPMENT, EQUIP_CATEGORIES, EQUIP_CONDITIONS, FEE_ITEMS, errMsg, money } from '../lib/lease';
import { fileToDataUrl } from './PropertyFiles';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50 p-4">
      <div className={`bg-white rounded-2xl p-5 w-full ${wide ? 'max-w-3xl' : 'max-w-md'} max-h-[90vh] overflow-y-auto`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-lg">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="關閉"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ── 預設費用（名稱＋每月金額） ─────────────────────────────
export function FeeDefaultsEditor({ value, onChange }: { value: FeeDefault[]; onChange: (v: FeeDefault[]) => void }) {
  const set = (i: number, patch: Partial<FeeDefault>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="space-y-1.5">
      {value.map((f, i) => (
        <div key={i} className="flex gap-1.5 items-center">
          <input className="input flex-1" list="fee-names" value={f.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="費用名稱" />
          <input type="number" min="0" className="input w-28" value={f.amount === 0 && !f.name ? '' : f.amount} onChange={(e) => set(i, { amount: Number(e.target.value) })} placeholder="每月金額" />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg" aria-label="移除"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      <datalist id="fee-names">{FEE_ITEMS.map((n) => <option key={n} value={n} />)}</datalist>
      <button type="button" onClick={() => onChange([...value, { name: '', amount: 0 }])} className="text-xs text-brand hover:underline flex items-center gap-1"><Plus className="w-3 h-3" />新增費用</button>
    </div>
  );
}

// ── 物業：電價、費用負擔 ─────────────────────────────────
export type PropertyExtra = { elecRate: string; elecSummerRate: string; feeSettings: Record<string, FeeSetting> };
export const propertyExtraOf = (p?: Property): PropertyExtra => ({
  elecRate: p?.elecRate != null ? String(Number(p.elecRate)) : '',
  elecSummerRate: p?.elecSummerRate != null ? String(Number(p.elecSummerRate)) : '',
  feeSettings: (p?.feeSettings as Record<string, FeeSetting>) ?? {},
});

const BEARERS: { v: string; l: string }[] = [
  { v: '', l: '未設定' },
  { v: 'LANDLORD', l: '房東負擔' },
  { v: 'TENANT_SELF', l: '房客自行繳費' },
  { v: 'TENANT_ACTUAL', l: '房客負擔・房東代收（照帳單）' },
  { v: 'TENANT_FIXED', l: '房客負擔・房東代收（固定金額）' },
  { v: 'SPLIT', l: '雙方分擔' },
];
const bearerKey = (s?: FeeSetting) => !s ? '' : s.bearer === 'TENANT' ? (s.collect === 'LANDLORD' ? (s.billing === 'FIXED' ? 'TENANT_FIXED' : 'TENANT_ACTUAL') : 'TENANT_SELF') : s.bearer;
const fromKey = (k: string, note = ''): FeeSetting | null => {
  if (!k) return null;
  if (k === 'LANDLORD' || k === 'SPLIT') return { bearer: k, collect: 'SELF', billing: 'ACTUAL', note };
  return { bearer: 'TENANT', collect: k === 'TENANT_SELF' ? 'SELF' : 'LANDLORD', billing: k === 'TENANT_FIXED' ? 'FIXED' : 'ACTUAL', note };
};

export function PropertyExtraFields({ value, onChange }: { value: PropertyExtra; onChange: (v: PropertyExtra) => void }) {
  const setFee = (name: string, k: string, note?: string) => {
    const next = { ...value.feeSettings };
    const s = fromKey(k, note ?? next[name]?.note ?? '');
    if (s) next[name] = s; else delete next[name];
    onChange({ ...value, feeSettings: next });
  };
  return (
    <>
      <div>
        <label className="block text-sm font-medium mb-1">電費每度單價 <span className="text-xs text-gray-400 font-normal">（空白＝用「設定」裡的抄表電價）</span></label>
        <div className="grid grid-cols-2 gap-2">
          <input type="number" step="0.01" min="0" className="input" value={value.elecRate} onChange={(e) => onChange({ ...value, elecRate: e.target.value })} placeholder="非夏月／全年" />
          <input type="number" step="0.01" min="0" className="input" value={value.elecSummerRate} onChange={(e) => onChange({ ...value, elecSummerRate: e.target.value })} placeholder="夏月（6～9 月）" />
        </div>
        <p className="text-xs text-gray-400 mt-1">依法不能超過台電夏月／非夏月的每度平均電價。夏月空白就全年用同一個價錢。</p>
      </div>
      <div>
        <label className="block text-sm font-medium mb-1">各項費用由誰負擔</label>
        <div className="space-y-1.5">
          {FEE_ITEMS.map((name) => {
            const s = value.feeSettings[name];
            const k = bearerKey(s);
            return (
              <div key={name} className="flex gap-1.5 items-center">
                <span className="text-sm w-14 text-gray-600 flex-shrink-0">{name}</span>
                <select className="input flex-1 text-sm" value={k} onChange={(e) => setFee(name, e.target.value)}>
                  {BEARERS.map((b) => <option key={b.v} value={b.v}>{b.l}</option>)}
                </select>
                {k === 'SPLIT' && <input className="input w-28 text-sm" value={s?.note ?? ''} onChange={(e) => setFee(name, k, e.target.value)} placeholder="例：各半" />}
              </div>
            );
          })}
        </div>
        <p className="text-xs text-gray-400 mt-1">房東代收「照帳單」＝代收代付，不算收入；「固定金額」的差額是你的收入。會寫進租約書，新增合約時也會照這個分類。</p>
      </div>
    </>
  );
}

// ── 批次新增房間 ─────────────────────────────────────────
export function BatchAddUnitsModal({ property, onClose, onSaved }: { property: Property; onClose: () => void; onSaved: (n: number) => void }) {
  const [mode, setMode] = useState<'FLOOR' | 'SEQ'>('FLOOR');
  const [f, setF] = useState({ prefix: '', suffix: '', floorFrom: '2', floorTo: '5', roomFrom: '1', roomTo: '4', digits: '2', from: '1', to: '10', floor: '' });
  const [shared, setShared] = useState({ monthlyRent: '', deposit: '', areaPing: '', type: '' });
  const [fees, setFees] = useState<FeeDefault[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // 前端先算預覽（與後端規則相同），送出時後端再檢查一次
  const preview = useMemo(() => {
    const n = (v: string) => (v === '' ? NaN : Number(v));
    const list: string[] = [];
    if (mode === 'SEQ') {
      const a = n(f.from), b = n(f.to), w = Number(f.digits) || 0;
      if (!(a >= 0) || !(b >= a) || b - a > 499) return { list, err: '起訖編號不正確（一次最多 500 間）' };
      for (let i = a; i <= b; i++) list.push(`${f.prefix}${String(i).padStart(w, '0')}${f.suffix}`);
    } else {
      const f1 = n(f.floorFrom), f2 = n(f.floorTo), r1 = n(f.roomFrom), r2 = n(f.roomTo), w = Math.max(Number(f.digits) || 2, 1);
      if (!(f1 >= -10) || !(f2 >= f1) || !(r1 >= 0) || !(r2 >= r1)) return { list, err: '樓層或房號範圍不正確' };
      if ((f2 - f1 + 1) * (r2 - r1 + 1) > 500) return { list, err: '一次最多 500 間' };
      for (let fl = f1; fl <= f2; fl++) for (let r = r1; r <= r2; r++) list.push(`${f.prefix}${fl < 0 ? `B${-fl}` : fl}${String(r).padStart(w, '0')}${f.suffix}`);
    }
    return { list, err: '' };
  }, [mode, f]);
  const existing = new Set(property.units.map((u) => u.unitNumber));
  const fresh = preview.list.filter((n) => !existing.has(n));

  async function submit() {
    setError('');
    if (!(Number(shared.monthlyRent) > 0)) { setError('請填月租金'); return; }
    setSaving(true);
    try {
      const r = await api.post(`/properties/${property.id}/units/batch`, { mode, ...f, shared: { ...shared, feeDefaults: fees } });
      onSaved(r.data.created);
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  }

  const inp = (k: keyof typeof f, ph = '', w = 'w-full') => <input className={`input ${w}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} />;
  return (
    <Modal title={`批次新增房間・${property.name}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-1 bg-gray-100 rounded-xl p-1">
          {([['FLOOR', '樓層 × 房號'], ['SEQ', '連續編號']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setMode(k)} className={`py-1.5 rounded-lg text-sm ${mode === k ? 'bg-white shadow-sm font-medium' : 'text-gray-500'}`}>{l}</button>
          ))}
        </div>
        {mode === 'FLOOR' ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="block text-xs text-gray-500 mb-1">樓層從</label>{inp('floorFrom')}</div>
              <div><label className="block text-xs text-gray-500 mb-1">到</label>{inp('floorTo')}</div>
              <div><label className="block text-xs text-gray-500 mb-1">每層房號從</label>{inp('roomFrom')}</div>
              <div><label className="block text-xs text-gray-500 mb-1">到</label>{inp('roomTo')}</div>
            </div>
            <p className="text-xs text-gray-400">例：3 樓的 1～4 號 → 301、302、303、304。地下室樓層填負數（-1 → B1）。</p>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <div><label className="block text-xs text-gray-500 mb-1">編號從</label>{inp('from')}</div>
            <div><label className="block text-xs text-gray-500 mb-1">到</label>{inp('to')}</div>
            <div><label className="block text-xs text-gray-500 mb-1">樓層（選填）</label>{inp('floor')}</div>
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          <div><label className="block text-xs text-gray-500 mb-1">前綴</label>{inp('prefix', '例：A')}</div>
          <div><label className="block text-xs text-gray-500 mb-1">後綴</label>{inp('suffix', '例：室')}</div>
          <div><label className="block text-xs text-gray-500 mb-1">號碼位數</label>{inp('digits')}</div>
        </div>
        <div className="bg-warm rounded-xl px-3 py-2 text-xs text-gray-600">
          {preview.err ? <span className="text-red-500">{preview.err}</span> : (
            <>
              會建立 <b>{fresh.length}</b> 間：{fresh.slice(0, 12).join('、')}{fresh.length > 12 ? `…（共 ${fresh.length} 間）` : ''}
              {preview.list.length > fresh.length && <div className="text-gray-400 mt-0.5">已經有的 {preview.list.length - fresh.length} 間會跳過</div>}
            </>
          )}
        </div>
        <div className="border-t border-gray-100 pt-3 space-y-2">
          <div className="text-sm font-medium">共同設定</div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="block text-xs text-gray-500 mb-1">月租金 *</label><input type="number" className="input" value={shared.monthlyRent} onChange={(e) => setShared({ ...shared, monthlyRent: e.target.value })} /></div>
            <div><label className="block text-xs text-gray-500 mb-1">押金</label><input type="number" className="input" value={shared.deposit} onChange={(e) => setShared({ ...shared, deposit: e.target.value })} placeholder={shared.monthlyRent ? `例：${Number(shared.monthlyRent) * 2}` : ''} /></div>
            <div><label className="block text-xs text-gray-500 mb-1">坪數</label><input type="number" step="0.1" className="input" value={shared.areaPing} onChange={(e) => setShared({ ...shared, areaPing: e.target.value })} /></div>
            <div><label className="block text-xs text-gray-500 mb-1">類型</label><input className="input" value={shared.type} onChange={(e) => setShared({ ...shared, type: e.target.value })} placeholder="套房、雅房…" /></div>
          </div>
          <div><label className="block text-xs text-gray-500 mb-1">每月預設費用（簽約時自動帶入）</label><FeeDefaultsEditor value={fees} onChange={setFees} /></div>
        </div>
        {error && <div className="text-sm text-red-500">{error}</div>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button type="button" onClick={submit} disabled={saving || !!preview.err || fresh.length === 0} className="btn-primary flex-1 disabled:opacity-50">{saving ? '建立中…' : `建立 ${fresh.length} 間`}</button>
        </div>
      </div>
    </Modal>
  );
}

// ── 批次編輯（表格） ─────────────────────────────────────
type Row = { id: string; unitNumber: string; floor: string; type: string; monthlyRent: string; deposit: string; areaPing: string };
const rowOf = (u: Unit): Row => ({
  id: u.id, unitNumber: u.unitNumber, floor: u.floor != null ? String(u.floor) : '', type: u.type ?? '',
  monthlyRent: String(Number(u.monthlyRent)), deposit: u.deposit != null ? String(Number(u.deposit)) : '', areaPing: u.areaPing != null ? String(Number(u.areaPing)) : '',
});

export function BatchEditUnitsModal({ property, onClose, onSaved }: { property: Property; onClose: () => void; onSaved: () => void }) {
  const orig = useMemo(() => Object.fromEntries(property.units.map((u) => [u.id, rowOf(u)])), [property]);
  const [rows, setRows] = useState<Row[]>(property.units.map(rowOf));
  const [picked, setPicked] = useState<Set<string>>(new Set(property.units.map((u) => u.id)));
  const [adj, setAdj] = useState({ mode: 'PCT', value: '' });
  const [keepRatio, setKeepRatio] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (id: string, k: keyof Row, v: string) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, [k]: v } : r)));
  // 月租整欄加減或調幾 %；押金原本是幾個月租金就跟著調
  function applyRent() {
    const v = Number(adj.value);
    if (!v) return;
    setRows((rs) => rs.map((r) => {
      if (!picked.has(r.id)) return r;
      const old = Number(r.monthlyRent);
      const next = Math.max(0, Math.round(adj.mode === 'PCT' ? old * (1 + v / 100) : old + v));
      const months = old > 0 && r.deposit ? Number(r.deposit) / old : null;
      const deposit = keepRatio && months && Number.isInteger(Math.round(months * 100) / 100) ? String(Math.round(next * months)) : r.deposit;
      return { ...r, monthlyRent: String(next), deposit };
    }));
  }
  const changed = rows.filter((r) => JSON.stringify(r) !== JSON.stringify(orig[r.id]));

  async function save() {
    setSaving(true); setError('');
    try {
      await api.put(`/properties/${property.id}/units/batch`, {
        units: changed.map((r) => {
          const o = orig[r.id];
          const out: Record<string, unknown> = { id: r.id };
          (['unitNumber', 'floor', 'type', 'monthlyRent', 'deposit', 'areaPing'] as const).forEach((k) => { if (r[k] !== o[k]) out[k] = r[k]; });
          return out;
        }),
      });
      onSaved();
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  }

  const cell = (r: Row, k: keyof Row, w: string, type = 'text') => (
    <td className="px-1 py-1">
      <input type={type} className={`input py-1 px-2 text-sm ${w} ${r[k] !== orig[r.id][k] ? 'border-amber-400 bg-amber-50' : ''}`} value={r[k]} onChange={(e) => set(r.id, k, e.target.value)}
        title={r[k] !== orig[r.id][k] ? `原本：${orig[r.id][k] || '（空白）'}` : undefined} />
    </td>
  );
  return (
    <Modal title={`批次編輯房間・${property.name}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2 mb-3 text-sm bg-warm rounded-xl px-3 py-2">
        <span>勾選的房間月租</span>
        <select className="input w-auto py-1 text-sm" value={adj.mode} onChange={(e) => setAdj({ ...adj, mode: e.target.value })}>
          <option value="PCT">調整 %</option>
          <option value="ADD">加減金額</option>
        </select>
        <input type="number" className="input w-24 py-1 text-sm" value={adj.value} onChange={(e) => setAdj({ ...adj, value: e.target.value })} placeholder={adj.mode === 'PCT' ? '例：3' : '例：500'} />
        <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={keepRatio} onChange={(e) => setKeepRatio(e.target.checked)} />押金照原本月數跟著調</label>
        <button type="button" onClick={applyRent} className="btn-secondary text-xs py-1">套用</button>
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm min-w-[640px] w-full">
          <thead>
            <tr className="text-xs text-gray-400 text-left">
              <th className="px-1"><input type="checkbox" checked={picked.size === rows.length} onChange={(e) => setPicked(new Set(e.target.checked ? rows.map((r) => r.id) : []))} aria-label="全選" /></th>
              <th className="px-1">房號</th><th className="px-1">樓層</th><th className="px-1">類型</th><th className="px-1">月租</th><th className="px-1">押金</th><th className="px-1">坪數</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-1"><input type="checkbox" checked={picked.has(r.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(r.id); else n.delete(r.id); setPicked(n); }} aria-label={`選 ${r.unitNumber}`} /></td>
                {cell(r, 'unitNumber', 'w-24')}{cell(r, 'floor', 'w-16', 'number')}{cell(r, 'type', 'w-24')}
                {cell(r, 'monthlyRent', 'w-24', 'number')}{cell(r, 'deposit', 'w-24', 'number')}{cell(r, 'areaPing', 'w-20', 'number')}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-400 mt-2">改過的格子會標黃色，滑鼠移上去可以看原本的值。改房間月租不影響已經簽好的合約。</p>
      {error && <div className="text-sm text-red-500 mt-2">{error}</div>}
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
        <button type="button" onClick={save} disabled={saving || changed.length === 0} className="btn-primary flex-1 disabled:opacity-50">{saving ? '儲存中…' : `儲存 ${changed.length} 間`}</button>
      </div>
    </Modal>
  );
}

// ── 設備清單 ─────────────────────────────────────────────
const newId = () => Math.random().toString(36).slice(2, 12);

export function EquipmentModal({ unit, locked, onClose, onSaved }: { unit: Unit; locked?: boolean; onClose: () => void; onSaved: () => void }) {
  const [list, setList] = useState<Equipment[]>(unit.equipment ?? []);
  const [cat, setCat] = useState('家電');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const set = (id: string, patch: Partial<Equipment>) => setList((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const add = (name: string, category = cat) => setList((l) => [...l, { id: newId(), name, category, qty: 1, condition: '正常', photos: [], note: '' }]);

  async function addPhoto(e: Equipment, files: FileList | null) {
    if (!files?.length) return;
    setUploading(e.id); setError('');
    try {
      const paths: string[] = [];
      for (const f of Array.from(files).slice(0, 5 - e.photos.length)) {
        const r = await api.post(`/units/${unit.id}/equipment-photo`, { image: await fileToDataUrl(f) });
        paths.push(r.data.path);
      }
      set(e.id, { photos: [...e.photos, ...paths].slice(0, 5) });
    } catch (err) { setError(errMsg(err, '照片上傳失敗')); } finally { setUploading(null); }
  }
  async function save() {
    setSaving(true); setError('');
    try { await api.put(`/units/${unit.id}`, { equipment: list }); onSaved(); } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  }
  const have = new Set(list.map((e) => e.name));
  return (
    <Modal title={`設備清單・${unit.unitNumber}`} onClose={onClose} wide>
      {locked && <div className="text-xs bg-amber-50 text-amber-700 rounded-xl px-3 py-2 mb-3">這間目前有租約。設備清單會帶入租約書與點交，改了請記得跟房客確認。</div>}
      <div className="mb-3">
        <div className="flex gap-1 flex-wrap mb-2">
          {EQUIP_CATEGORIES.map((c) => <button key={c} type="button" onClick={() => setCat(c)} className={`text-xs px-2.5 py-1 rounded-lg border ${cat === c ? 'bg-brand text-white border-brand' : 'border-gray-200 text-gray-600'}`}>{c}</button>)}
        </div>
        <div className="flex gap-1 flex-wrap">
          {(COMMON_EQUIPMENT[cat] ?? []).map((n) => (
            <button key={n} type="button" disabled={have.has(n)} onClick={() => add(n)} className="text-xs px-2 py-1 rounded-lg bg-gray-50 border border-gray-100 hover:border-brand disabled:opacity-40">+ {n}</button>
          ))}
          <button type="button" onClick={() => add('', cat)} className="text-xs px-2 py-1 rounded-lg border border-dashed border-gray-300 text-gray-500">+ 自訂</button>
        </div>
      </div>
      {list.length === 0 ? <div className="text-center text-sm text-gray-400 py-6">還沒有設備，從上面點選常見設備或自訂</div> : (
        <div className="space-y-2">
          {list.map((e) => (
            <div key={e.id} className="border border-gray-100 rounded-xl p-2.5">
              <div className="flex gap-1.5 flex-wrap items-center">
                <input className="input flex-1 min-w-[8rem] py-1 text-sm" value={e.name} onChange={(x) => set(e.id, { name: x.target.value })} placeholder="設備名稱" />
                <select className="input w-auto py-1 text-sm" value={e.category} onChange={(x) => set(e.id, { category: x.target.value })}>{EQUIP_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                <input type="number" min="0" className="input w-16 py-1 text-sm" value={e.qty} onChange={(x) => set(e.id, { qty: Number(x.target.value) })} aria-label="數量" />
                <select className="input w-auto py-1 text-sm" value={e.condition} onChange={(x) => set(e.id, { condition: x.target.value })}>{EQUIP_CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
                <button type="button" onClick={() => setList((l) => l.filter((x) => x.id !== e.id))} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg" aria-label="移除"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              <div className="flex gap-1.5 items-center mt-1.5 flex-wrap">
                {e.photos.map((p) => (
                  <div key={p} className="relative">
                    <a href={`/api${p}`} target="_blank" rel="noreferrer"><img src={`/api${p}`} alt="" className="w-12 h-12 object-cover rounded-lg border" /></a>
                    <button type="button" onClick={() => set(e.id, { photos: e.photos.filter((x) => x !== p) })} className="absolute -top-1 -right-1 bg-white rounded-full shadow text-red-400" aria-label="刪除照片"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                {e.photos.length < 5 && (
                  <label className="w-12 h-12 border border-dashed border-gray-300 rounded-lg flex items-center justify-center cursor-pointer text-gray-400 hover:border-brand">
                    {uploading === e.id ? <span className="text-[10px]">上傳中</span> : <Camera className="w-4 h-4" />}
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(x) => addPhoto(e, x.target.files)} />
                  </label>
                )}
                <input className="input flex-1 min-w-[8rem] py-1 text-xs" value={e.note} onChange={(x) => set(e.id, { note: x.target.value })} placeholder="備註（品牌、位置…）" />
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <div className="text-sm text-red-500 mt-2">{error}</div>}
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
        <button type="button" onClick={save} disabled={saving || !!uploading} className="btn-primary flex-1 disabled:opacity-50">{saving ? '儲存中…' : '儲存設備清單'}</button>
      </div>
    </Modal>
  );
}

// ── 套用到其他房間 ─────────────────────────────────────
export function ApplySettingsModal({ unit, property, onClose, onSaved }: { unit: Unit; property: Property; onClose: () => void; onSaved: (n: number) => void }) {
  const others = property.units.filter((u) => u.id !== unit.id);
  const [fields, setFields] = useState<Set<string>>(new Set(['equipment', 'fees']));
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [targets, setTargets] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const toggle = (s: Set<string>, v: string, on: boolean) => { const n = new Set(s); if (on) n.add(v); else n.delete(v); return n; };
  const equip = unit.equipment ?? [];
  const fees = unit.feeDefaults ?? [];

  async function submit() {
    setSaving(true); setError('');
    try {
      const r = await api.post(`/units/${unit.id}/apply`, { targets: [...targets], fields: [...fields], equipmentMode: mode });
      onSaved(r.data.applied);
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  }
  return (
    <Modal title={`把 ${unit.unitNumber} 的設定套用到其他房間`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div>
          <div className="font-medium mb-1">1. 要套用哪些設定</div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={fields.has('equipment')} onChange={(e) => setFields(toggle(fields, 'equipment', e.target.checked))} />設備（{equip.length} 項）</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={fields.has('fees')} onChange={(e) => setFields(toggle(fields, 'fees', e.target.checked))} />預設費用（{fees.length ? fees.map((f) => `${f.name} ${money(f.amount)}`).join('、') : '沒有'}）</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={fields.has('rent')} onChange={(e) => setFields(toggle(fields, 'rent', e.target.checked))} />月租金、押金（{money(unit.monthlyRent)}{unit.deposit ? `・押金 ${money(unit.deposit)}` : ''}）</label>
          <p className="text-xs text-gray-400 mt-1">不影響已經建好的租約。</p>
        </div>
        {fields.has('equipment') && (
          <div>
            <div className="font-medium mb-1">2. 已經有設備的房間</div>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} />只補上沒有的（原本的設備和照片都留著）</label>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />整份換成這間的（同名設備的點交照片會保留）</label>
          </div>
        )}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="font-medium">{fields.has('equipment') ? '3' : '2'}. 套用到哪些房間</span>
            <button type="button" className="text-xs text-brand" onClick={() => setTargets(targets.size === others.length ? new Set() : new Set(others.map((u) => u.id)))}>{targets.size === others.length ? '全不選' : '全選'}</button>
          </div>
          {others.length === 0 ? <div className="text-gray-400 text-xs">這棟沒有其他房間。</div> : (
            <div className="grid grid-cols-3 gap-1 max-h-48 overflow-y-auto">
              {others.map((u) => (
                <label key={u.id} className="flex items-center gap-1.5 text-xs border border-gray-100 rounded-lg px-2 py-1.5">
                  <input type="checkbox" checked={targets.has(u.id)} onChange={(e) => setTargets(toggle(targets, u.id, e.target.checked))} />{u.unitNumber}
                </label>
              ))}
            </div>
          )}
        </div>
        {error && <div className="text-red-500">{error}</div>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button type="button" onClick={submit} disabled={saving || !targets.size || !fields.size} className="btn-primary flex-1 disabled:opacity-50">{saving ? '套用中…' : `套用到 ${targets.size} 間`}</button>
        </div>
      </div>
    </Modal>
  );
}
