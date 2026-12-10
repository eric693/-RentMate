import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, X, Phone, Landmark, Building2, Receipt } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import SearchBox, { matches } from '../components/SearchBox';
import { ChartCard, Donut, Bars, SERIES, STATUS } from '../components/Charts';

export interface Owner {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  idNumber?: string | null;
  address?: string | null;
  bankName?: string | null;
  bankCode?: string | null;
  bankAccount?: string | null;
  accountName?: string | null;
  mode: 'MANAGED' | 'SUBLEASE';
  feeType: 'PERCENT' | 'FIXED';
  feeRate?: string | number | null;
  fixedFee?: string | number | null;
  masterRent?: string | number | null;
  payDay: number;
  contractStart?: string | null;
  contractEnd?: string | null;
  notes?: string | null;
  properties: { id: string; name: string; address: string; unitCount: number }[];
  unitCount: number;
  occupiedCount: number;
}

interface PropertyOption { id: string; name: string; owner?: { id: string; name: string } | null }

export const MODE_LABEL = { MANAGED: '代管', SUBLEASE: '包租' } as const;

export function feeText(o: Pick<Owner, 'mode' | 'feeType' | 'feeRate' | 'fixedFee' | 'masterRent'>) {
  if (o.mode === 'SUBLEASE') return `每月付屋主 NT$${Number(o.masterRent ?? 0).toLocaleString()}`;
  return o.feeType === 'FIXED'
    ? `管理費每月 NT$${Number(o.fixedFee ?? 0).toLocaleString()}`
    : `管理費抽成 ${Number(o.feeRate ?? 0)}%`;
}

const day = (v?: string | null) => (v ? String(v).split('T')[0] : '');

export default function Owners() {
  const [owners, setOwners] = useState<Owner[]>([]);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'ALL' | 'MANAGED' | 'SUBLEASE'>('ALL');
  const [editing, setEditing] = useState<Owner | 'new' | null>(null);

  function load() {
    setLoading(true);
    Promise.all([api.get('/owners'), api.get('/properties')])
      .then(([o, p]) => { setOwners(o.data); setProperties(p.data); })
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  async function remove(o: Owner) {
    if (!confirm(`確定刪除屋主「${o.name}」？\n名下物業會保留（改為未指定屋主），這位屋主的結算紀錄會一併刪除。`)) return;
    try { await api.delete(`/owners/${o.id}`); }
    catch (e: any) {
      if (!e?.response?.data?.needForce || !confirm(e.response.data.error)) { if (!e?.response?.data?.needForce) alert(e?.response?.data?.error ?? '刪除失敗'); return; }
      await api.delete(`/owners/${o.id}`, { params: { force: 1 } });
    }
    load();
  }

  const shown = owners.filter((o) =>
    (mode === 'ALL' || o.mode === mode)
    && matches(search, o.name, o.phone, o.email, o.bankAccount, o.address, ...o.properties.map((p) => `${p.name} ${p.address}`)));
  const managed = owners.filter((o) => o.mode === 'MANAGED').length;
  const occ = owners.reduce((s, o) => s + o.occupiedCount, 0);
  const total = owners.reduce((s, o) => s + o.unitCount, 0);
  const perOwner = owners.map((o) => ({ name: o.name, 出租中: o.occupiedCount, 空房: o.unitCount - o.occupiedCount }));

  return (
    <div className="p-4 md:p-6 max-w-5xl">
      <div className="page-header items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-800">屋主管理</h1>
          <p className="text-xs text-gray-400 mt-0.5">委託給我們的屋主、合作模式（代管／包租）與撥款帳戶</p>
        </div>
        <div className="flex gap-2">
          <Link to="/owners/statements" className="btn-secondary text-sm flex items-center gap-1.5">
            <Receipt className="w-4 h-4" />對帳與撥款
          </Link>
          <button onClick={() => setEditing('new')} className="btn-primary text-sm flex items-center gap-1.5">
            <Plus className="w-4 h-4" />新增屋主
          </button>
        </div>
      </div>

      <HowTo module="owners" />

      <div className="grid grid-cols-3 gap-3 mb-5">
        <Stat label="委託屋主" value={`${owners.length} 位`} />
        <Stat label="代管 / 包租" value={`${managed} / ${owners.length - managed}`} />
        <Stat
          label="管理房間（出租中）"
          value={`${total} 間`}
          sub={`出租 ${occ} 間`}
        />
      </div>

      {owners.length > 0 && (
        <div className="grid md:grid-cols-3 gap-3 mb-5" data-testid="owner-list-charts">
          <ChartCard title="合作模式" sub="代管／包租 屋主數">
            <Donut data={[{ name: '代管', value: managed }, { name: '包租', value: owners.length - managed }]} colors={[SERIES[0], SERIES[1]]} center={`${owners.length} 位`} />
          </ChartCard>
          <ChartCard title="各屋主房間" sub="出租中／空房" className="md:col-span-2">
            <Bars data={perOwner} xKey="name" keys={['出租中', '空房']} colors={[STATUS.good, STATUS.neutral]} format={(v) => String(v)} tipFormat={(v) => `${v} 間`} stacked vertical height={Math.max(120, perOwner.length * 34)} />
          </ChartCard>
        </div>
      )}

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100">
          {([['ALL', '全部'], ['MANAGED', '代管'], ['SUBLEASE', '包租']] as const).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setMode(k)}
              className={`px-3 py-1 rounded-lg text-xs font-medium ${mode === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {l}
            </button>
          ))}
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="搜尋屋主、電話、物業、帳號" />
      </div>

      {loading ? (
        <div className="text-center text-gray-400 py-16 text-sm">載入中...</div>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 text-center py-16 text-gray-400 text-sm">
          {owners.length === 0 ? '還沒有屋主，按右上角「新增屋主」開始' : '沒有符合條件的屋主'}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {shown.map((o) => (
            <div key={o.id} className="bg-white rounded-2xl border border-gray-100 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-800">{o.name}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${o.mode === 'MANAGED' ? 'bg-brand/10 text-brand' : 'bg-blue-50 text-blue-600'}`}>
                      {MODE_LABEL[o.mode]}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 mt-1">{feeText(o)}・每月 {o.payDay} 號撥款</div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => setEditing(o)} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="編輯">
                    <Pencil className="w-4 h-4 text-gray-500" />
                  </button>
                  <button onClick={() => remove(o)} className="p-1.5 rounded-lg hover:bg-red-50" aria-label="刪除">
                    <Trash2 className="w-4 h-4 text-red-400" />
                  </button>
                </div>
              </div>
              <div className="mt-3 space-y-1 text-xs text-gray-500">
                <div className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-gray-400" />
                  <a href={`tel:${o.phone}`} className="text-brand">{o.phone}</a>
                  {o.email && <span>・{o.email}</span>}
                </div>
                {(o.bankName || o.bankAccount) && (
                  <div className="flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5 text-gray-400" />{[o.bankName, o.bankCode, o.bankAccount, o.accountName && `戶名 ${o.accountName}`].filter(Boolean).join(' ')}
                  </div>
                )}
                <div className="flex items-start gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                  {o.properties.length === 0 ? (
                    <span className="text-orange-500">還沒指定物業（按編輯勾選）</span>
                  ) : (
                    <span>{o.properties.map((p) => `${p.name}（${p.unitCount} 間）`).join('、')}・出租 {o.occupiedCount}/{o.unitCount}</span>
                  )}
                </div>
                {o.contractEnd && (
                  <div className={new Date(o.contractEnd) < new Date() ? 'text-red-500' : ''}>
                    委託期間 {day(o.contractStart) || '—'} ～ {day(o.contractEnd)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <OwnerForm
          owner={editing === 'new' ? undefined : editing}
          properties={properties}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className="text-xs text-gray-400 mb-1">{label}</div>
      <div className="text-lg font-bold text-gray-800">{value}</div>
      {sub && <div className="text-xs text-gray-400">{sub}</div>}
    </div>
  );
}

function OwnerForm({ owner, properties, onClose, onSaved }: {
  owner?: Owner; properties: PropertyOption[]; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({
    name: owner?.name ?? '',
    phone: owner?.phone ?? '',
    email: owner?.email ?? '',
    idNumber: owner?.idNumber ?? '',
    address: owner?.address ?? '',
    bankName: owner?.bankName ?? '',
    bankCode: owner?.bankCode ?? '',
    bankAccount: owner?.bankAccount ?? '',
    accountName: owner?.accountName ?? '',
    mode: owner?.mode ?? 'MANAGED',
    feeType: owner?.feeType ?? 'PERCENT',
    feeRate: owner?.feeRate != null ? String(owner.feeRate) : '10',
    fixedFee: owner?.fixedFee != null ? String(owner.fixedFee) : '',
    masterRent: owner?.masterRent != null ? String(owner.masterRent) : '',
    payDay: String(owner?.payDay ?? 10),
    contractStart: day(owner?.contractStart),
    contractEnd: day(owner?.contractEnd),
    notes: owner?.notes ?? '',
  });
  const [propertyIds, setPropertyIds] = useState<string[]>(owner?.properties.map((p) => p.id) ?? []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const body = { ...f, propertyIds };
      if (owner) await api.put(`/owners/${owner.id}`, body);
      else await api.post('/owners', body);
      onSaved();
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } }).response?.data?.error ?? '儲存失敗');
    } finally {
      setSaving(false);
    }
  }

  const field = (label: string, k: keyof typeof f, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-xs text-gray-500">{label}
      <input className="input mt-1" value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} />
    </label>
  );

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-lg shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white">
          <h2 className="font-semibold text-gray-800">{owner ? '編輯屋主' : '新增屋主'}</h2>
          <button type="button" onClick={onClose} aria-label="關閉"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            {field('姓名／公司名稱 *', 'name', { required: true })}
            {field('電話 *', 'phone', { required: true, type: 'tel' })}
            {field('Email', 'email', { type: 'email' })}
            {field('身分證字號／統編', 'idNumber')}
            <div className="sm:col-span-2">{field('通訊地址', 'address')}</div>
          </div>

          <div>
            <div className="text-xs text-gray-500 mb-1.5">合作模式</div>
            <div className="grid grid-cols-2 gap-2">
              {([['MANAGED', '代管', '代收租金，扣管理費和屋主負擔的費用後撥款'], ['SUBLEASE', '包租', '每月付屋主固定租金，房間由我們轉租']] as const).map(([k, l, desc]) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => set('mode', k)}
                  className={`text-left rounded-xl border p-3 ${f.mode === k ? 'border-brand bg-brand/5' : 'border-gray-200'}`}
                >
                  <div className="text-sm font-semibold text-gray-800">{l}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{desc}</div>
                </button>
              ))}
            </div>
          </div>

          {f.mode === 'MANAGED' ? (
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-xs text-gray-500">管理費計算
                <select className="input mt-1" value={f.feeType} onChange={(e) => set('feeType', e.target.value)}>
                  <option value="PERCENT">依實收租金抽成 %</option>
                  <option value="FIXED">每月固定金額</option>
                </select>
              </label>
              {f.feeType === 'PERCENT'
                ? field('抽成比例（%）', 'feeRate', { type: 'number', step: '0.1', min: 0, max: 100, required: true })
                : field('每月固定管理費（元）', 'fixedFee', { type: 'number', min: 0, required: true })}
            </div>
          ) : (
            field('每月付給屋主的租金（元）*', 'masterRent', { type: 'number', min: 1, required: true })
          )}

          <div className="grid sm:grid-cols-3 gap-3">
            {field('每月撥款日', 'payDay', { type: 'number', min: 1, max: 31 })}
            {field('委託起日', 'contractStart', { type: 'date' })}
            {field('委託迄日', 'contractEnd', { type: 'date' })}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {field('撥款銀行', 'bankName', { placeholder: '例：台灣銀行' })}
            {field('銀行代碼', 'bankCode', { placeholder: '例：004', inputMode: 'numeric' })}
            {field('撥款帳號', 'bankAccount', { inputMode: 'numeric' })}
            {field('戶名', 'accountName', { placeholder: '空白＝屋主姓名' })}
          </div>

          <div>
            <div className="text-xs text-gray-500 mb-1.5">管理的物業</div>
            {properties.length === 0 ? (
              <div className="text-xs text-gray-400">還沒有物業，先到「物業」新增後再回來勾選。</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {properties.map((p) => {
                  const taken = p.owner && p.owner.id !== owner?.id;
                  return (
                    <label key={p.id} className="flex items-center gap-2 text-sm text-gray-700 bg-warm rounded-lg px-3 py-2">
                      <input
                        type="checkbox"
                        className="accent-brand"
                        checked={propertyIds.includes(p.id)}
                        onChange={() => setPropertyIds((ids) => ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id])}
                      />
                      <span className="truncate">{p.name}</span>
                      {taken && <span className="text-xs text-orange-500 shrink-0">（目前屬於 {p.owner!.name}）</span>}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <label className="block text-xs text-gray-500">備註
            <textarea className="input mt-1" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
          {error && <div className="text-xs text-red-500">{error}</div>}
        </div>
        <div className="flex gap-2 px-5 pb-5">
          <button type="button" onClick={onClose} className="flex-1 text-sm border border-gray-200 rounded-xl py-2">取消</button>
          <button type="submit" disabled={saving} className="flex-1 text-sm bg-brand text-white rounded-xl py-2 font-medium disabled:opacity-50">
            {saving ? '儲存中…' : '儲存'}
          </button>
        </div>
      </form>
    </div>
  );
}
