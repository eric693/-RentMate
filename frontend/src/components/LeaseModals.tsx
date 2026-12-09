import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../api/client';
import { CoTenant, Contract, ContractFee, ContractNote, Subsidy } from '../types';
import { FEE_ITEMS, SUBSIDY_STATUS, errMsg, money } from '../lib/lease';
import { Modal } from './UnitTools';

const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const roomOf = (c: Contract) => `${c.unit?.property?.name ?? ''} ${c.unit?.unitNumber ?? ''}・${c.tenant?.name ?? ''}`;

// ── 合約附加欄位：固定費用、其他承租人、租金補貼 ─────────────────
export function FeesEditor({ value, onChange }: { value: ContractFee[]; onChange: (v: ContractFee[]) => void }) {
  const set = (i: number, p: Partial<ContractFee>) => onChange(value.map((f, j) => (j === i ? { ...f, ...p } : f)));
  return (
    <div className="space-y-1.5">
      {value.map((f, i) => (
        <div key={i} className="flex gap-1.5 items-center">
          <input className="input flex-1 py-1.5 text-sm" list="contract-fee-names" value={f.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="費用名稱" />
          <input type="number" min="0" className="input w-24 py-1.5 text-sm" value={f.amount || ''} onChange={(e) => set(i, { amount: Number(e.target.value) })} placeholder="每月" />
          <select className="input w-auto py-1.5 text-xs" value={f.kind} onChange={(e) => set(i, { kind: e.target.value as ContractFee['kind'] })} title="代收代付：照帳單跟房客收，不算你的收入">
            <option value="INCOME">算收入</option>
            <option value="PASS">代收代付</option>
          </select>
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg" aria-label="移除"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      <datalist id="contract-fee-names">{FEE_ITEMS.map((n) => <option key={n} value={n} />)}</datalist>
      <button type="button" onClick={() => onChange([...value, { name: '', amount: 0, kind: 'INCOME' }])} className="text-xs text-brand hover:underline flex items-center gap-1"><Plus className="w-3 h-3" />新增費用</button>
    </div>
  );
}

export function CoTenantsEditor({ value, onChange }: { value: CoTenant[]; onChange: (v: CoTenant[]) => void }) {
  const set = (i: number, p: Partial<CoTenant>) => onChange(value.map((t, j) => (j === i ? { ...t, ...p } : t)));
  return (
    <div className="space-y-2">
      {value.length === 0 && <div className="text-xs text-gray-400">沒有其他承租人。</div>}
      {value.map((t, i) => (
        <div key={i} className="border border-gray-100 rounded-xl p-2 space-y-1.5">
          <div className="flex gap-1.5">
            <input className="input flex-1 py-1.5 text-sm" value={t.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="姓名" />
            <input className="input w-24 py-1.5 text-sm" value={t.relation} onChange={(e) => set(i, { relation: e.target.value })} placeholder="關係" />
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg" aria-label="移除"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
          <div className="flex gap-1.5 items-center">
            <input className="input flex-1 py-1.5 text-sm" value={t.phone} onChange={(e) => set(i, { phone: e.target.value })} placeholder="電話" />
            <input className="input flex-1 py-1.5 text-sm" value={t.idNumber} onChange={(e) => set(i, { idNumber: e.target.value })} placeholder="身分證字號" />
            <select className="input w-auto py-1.5 text-xs" value={t.signer ? '1' : '0'} onChange={(e) => set(i, { signer: e.target.value === '1' })}>
              <option value="1">簽約人</option>
              <option value="0">非簽約人</option>
            </select>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { name: '', phone: '', idNumber: '', relation: '', signer: true }])} className="text-xs text-brand hover:underline flex items-center gap-1"><Plus className="w-3 h-3" />新增其他承租人</button>
    </div>
  );
}

export const emptySubsidy = (): Subsidy => ({ status: 'NONE', amount: null, start: null, end: null, payout: 'TENANT', disclose: false, note: '' });

export function SubsidyEditor({ value, onChange }: { value: Subsidy; onChange: (v: Subsidy) => void }) {
  const set = (p: Partial<Subsidy>) => onChange({ ...value, ...p });
  return (
    <div className="space-y-1.5">
      <div className="flex gap-1.5">
        <select className="input flex-1 py-1.5 text-sm" value={value.status} onChange={(e) => set({ status: e.target.value })}>
          {Object.entries(SUBSIDY_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input type="number" min="0" className="input w-28 py-1.5 text-sm" value={value.amount ?? ''} onChange={(e) => set({ amount: e.target.value === '' ? null : Number(e.target.value) })} placeholder="每月補貼" />
      </div>
      {value.status !== 'NONE' && (
        <>
          <div className="grid grid-cols-2 gap-1.5">
            <input type="date" className="input py-1.5 text-sm" value={value.start ?? ''} onChange={(e) => set({ start: e.target.value || null })} aria-label="補貼起日" />
            <input type="date" className="input py-1.5 text-sm" value={value.end ?? ''} onChange={(e) => set({ end: e.target.value || null })} aria-label="補貼迄日" />
          </div>
          <div className="flex gap-1.5 items-center">
            <select className="input w-auto py-1.5 text-xs" value={value.payout} onChange={(e) => set({ payout: e.target.value })}>
              <option value="TENANT">撥給房客</option>
              <option value="LANDLORD">撥給房東</option>
            </select>
            <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={value.disclose} onChange={(e) => set({ disclose: e.target.checked })} />出租人同意報稅揭露</label>
          </div>
          <input className="input py-1.5 text-sm" value={value.note} onChange={(e) => set({ note: e.target.value })} placeholder="備註（例：300 億租金補貼）" />
          <p className="text-xs text-gray-400" data-testid="subsidy-hint">
            {value.payout === 'LANDLORD'
              ? value.status === 'APPROVED' && Number(value.amount) > 0
                ? `已核定、撥給房東：補貼期間每月帳單自動少收 ${Number(value.amount).toLocaleString()} 元（政府撥的錢仍算你的租金收入）。`
                : '撥給房東：狀態改成「已核定」並填每月金額後，補貼期間的帳單會自動扣掉補貼。'
              : '撥給房客：房客照原價繳租，帳單不扣。'}
          </p>
        </>
      )}
    </div>
  );
}

// ── 提前解約 ─────────────────────────────────────────────
interface PlanRow { recordId: string; label: string; action: 'delete' | 'update' | 'keep'; oldAmount: number; newAmount: number; paid: number; toCredit: number; reason: string }

export function TerminateModal({ contract, onClose, onDone }: { contract: Contract; onClose: () => void; onDone: (msg: string) => void }) {
  const [form, setForm] = useState({ moveOutDate: today(), lastBill: 'PRORATE', penalty: '', note: '' });
  const [plan, setPlan] = useState<{ rows: PlanRow[]; errors: string[]; credit: number } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setError('');
    const t = setTimeout(async () => {
      try {
        const r = await api.post(`/contracts/${contract.id}/terminate`, { ...form, preview: true });
        setPlan(r.data);
      } catch (e) { setPlan(null); setError(errMsg(e)); }
    }, 250);
    return () => clearTimeout(t);
  }, [form.moveOutDate, form.lastBill, form.penalty]);

  async function submit() {
    if (!confirm(`確定 ${roomOf(contract)} 在 ${form.moveOutDate} 提前退租？`)) return;
    setSaving(true); setError('');
    try {
      const r = await api.post(`/contracts/${contract.id}/terminate`, form);
      onDone(r.data.credit > 0 ? `已辦理提前解約，房客還有預繳餘額 ${money(r.data.credit)}，可在「預繳餘額」退還` : '已辦理提前解約');
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  }
  const changes = plan?.rows.filter((r) => r.action !== 'keep') ?? [];
  return (
    <Modal title="提前解約" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="bg-warm rounded-xl px-3 py-2 text-gray-600">{roomOf(contract)}</div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="block text-xs text-gray-500 mb-1">退租日</label><input type="date" className="input" value={form.moveOutDate} onChange={(e) => setForm({ ...form, moveOutDate: e.target.value })} /></div>
          <div><label className="block text-xs text-gray-500 mb-1">違約金（選填）</label><input type="number" min="0" className="input" value={form.penalty} onChange={(e) => setForm({ ...form, penalty: e.target.value })} placeholder="0" /></div>
        </div>
        <div>
          <div className="text-xs text-gray-500 mb-1">退租那個月的租金怎麼收</div>
          {([['FULL', '整個月照收'], ['PRORATE', '按住的天數計算'], ['NONE', '退租當月不收']] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2"><input type="radio" checked={form.lastBill === k} onChange={() => setForm({ ...form, lastBill: k })} />{l}</label>
          ))}
        </div>
        <div><label className="block text-xs text-gray-500 mb-1">原因／備註</label><input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="例：工作調動" /></div>
        {plan && (
          <div className="border border-gray-100 rounded-xl p-3 space-y-1">
            <div className="text-xs font-medium text-gray-600 mb-1">帳單會這樣調整</div>
            {changes.length === 0 && !Number(form.penalty) ? <div className="text-xs text-gray-400">沒有帳單需要調整。</div> : changes.map((r) => (
              <div key={r.recordId} className="text-xs border-b border-gray-50 last:border-0 pb-1">
                <div className="flex justify-between gap-2">
                  <span className="font-medium text-gray-700">{r.label}</span>
                  <span className="whitespace-nowrap">{r.action === 'delete' ? '刪除' : `${money(r.oldAmount)} → ${money(r.newAmount)}`}</span>
                </div>
                <div className="text-gray-400">{r.reason}{r.toCredit > 0 && <span className="text-green-600">・已收的 {money(r.toCredit)} 轉預繳</span>}</div>
              </div>
            ))}
            {Number(form.penalty) > 0 && <div className="text-xs">最後一期加違約金 {money(Number(form.penalty))}</div>}
            {plan.credit > 0 && <div className="text-xs text-green-700 pt-1">轉進預繳餘額 {money(plan.credit)}，會先抵還沒繳的帳單，剩下的可以退給房客。</div>}
            {plan.errors.map((e) => <div key={e} className="text-xs text-red-500">{e}</div>)}
          </div>
        )}
        <p className="text-xs text-gray-400">退租日之前合約照常生效，隔天自動轉「已終止」。押金請另外用「辦理退押」結算。</p>
        {error && <div className="text-red-500 whitespace-pre-line">{error}</div>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button type="button" onClick={submit} disabled={saving || !plan || plan.errors.length > 0} className="btn-primary flex-1 bg-red-500 hover:bg-red-600 disabled:opacity-50">{saving ? '處理中…' : '確定解約'}</button>
        </div>
      </div>
    </Modal>
  );
}

// ── 預繳餘額 ─────────────────────────────────────────────
const KIND: Record<string, string> = { OVERPAY: '多收轉入', APPLY: '抵扣帳單', REFUND: '退還房客', ADJUST: '手動調整', TERMINATE: '解約轉入', REBILL: '重算轉入' };

export function CreditModal({ contract, onClose, onChanged }: { contract: Contract; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ balance: number; entries: { id: string; amount: number; kind: string; note: string | null; createdAt: string }[] } | null>(null);
  const [form, setForm] = useState({ action: 'refund', amount: '', note: '' });
  const [error, setError] = useState('');
  const load = () => api.get(`/contracts/${contract.id}/credit`).then((r) => setData(r.data)).catch((e) => setError(errMsg(e)));
  useEffect(() => { load(); }, []);
  async function submit() {
    setError('');
    const amt = Number(form.amount);
    if (!amt) { setError('請填金額'); return; }
    try {
      await api.post(`/contracts/${contract.id}/credit`, { action: form.action === 'add' ? 'adjust' : form.action, amount: form.action === 'deduct' ? -amt : amt, note: form.note });
      setForm({ ...form, amount: '', note: '' });
      await load(); onChanged();
    } catch (e) { setError(errMsg(e)); }
  }
  return (
    <Modal title="預繳餘額" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="bg-warm rounded-xl px-3 py-2 flex justify-between items-center">
          <span className="text-gray-600">{roomOf(contract)}</span>
          <span className="text-lg font-bold text-brand">{data ? money(data.balance) : '…'}</span>
        </div>
        <p className="text-xs text-gray-400">房客多付的錢會記在這裡，之後有沒繳清的帳單（含續約前的舊約）會自動先抵。</p>
        <div className="border border-gray-100 rounded-xl p-3 space-y-2">
          <div className="flex gap-1.5">
            <select className="input w-auto py-1.5 text-sm" value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
              <option value="refund">退還房客</option>
              <option value="add">手動加入</option>
              <option value="deduct">手動扣除</option>
            </select>
            <input type="number" min="0" className="input flex-1 py-1.5 text-sm" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="金額" />
          </div>
          <input className="input py-1.5 text-sm" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="備註（選填）" />
          <button type="button" onClick={submit} className="btn-primary w-full text-sm">確定</button>
        </div>
        {error && <div className="text-red-500">{error}</div>}
        <div>
          <div className="text-xs font-medium text-gray-500 mb-1">紀錄</div>
          {!data?.entries.length ? <div className="text-xs text-gray-400">還沒有紀錄。</div> : (
            <div className="divide-y divide-gray-50 max-h-60 overflow-y-auto">
              {data.entries.map((e) => (
                <div key={e.id} className="flex justify-between py-1.5 text-xs gap-2">
                  <span>{new Date(e.createdAt).toLocaleDateString('zh-TW')}・{KIND[e.kind] ?? e.kind}{e.note ? `・${e.note}` : ''}</span>
                  <span className={e.amount > 0 ? 'text-green-600' : 'text-gray-600'}>{e.amount > 0 ? '+' : ''}{money(e.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ── 批次補登已繳 ─────────────────────────────────────────
export function BackfillModal({ contract, onClose, onDone }: { contract?: Contract; onClose: () => void; onDone: (msg: string) => void }) {
  const lastMonthEnd = (() => { const d = new Date(); d.setDate(0); return new Date(d.getTime() + 8 * 3600e3).toISOString().slice(0, 10); })();
  const [form, setForm] = useState({ through: lastMonthEnd, sameDay: false, paidDate: today(), note: '' });
  const [preview, setPreview] = useState<{ count: number; total: number; rows: { id: string; label: string; tenant: string; unit: string; add: number }[] } | null>(null);
  const [error, setError] = useState('');
  const body = () => ({ contractId: contract?.id, through: form.through, paidDate: form.sameDay ? form.paidDate : undefined, note: form.note });
  useEffect(() => {
    setError('');
    api.post('/rent-records/backfill', { ...body(), preview: true }).then((r) => setPreview(r.data)).catch((e) => { setPreview(null); setError(errMsg(e)); });
  }, [form.through]);
  async function submit() {
    if (!preview?.count) return;
    if (!confirm(`確定把 ${preview.count} 張帳單（共 ${money(preview.total)}）記成已收？不會傳收據給房客。`)) return;
    try {
      const r = await api.post('/rent-records/backfill', body());
      onDone(`已補登 ${r.data.count} 張，共 ${money(r.data.total)}`);
    } catch (e) { setError(errMsg(e)); }
  }
  return (
    <Modal title="批次補登已繳" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-gray-500">把「應繳日在截止日以前」還沒繳清的帳單一次記成已收，適合接手前就收過的舊帳。{contract ? '' : '範圍：所有合約。'}</p>
        {contract && <div className="bg-warm rounded-xl px-3 py-2 text-gray-600">{roomOf(contract)}</div>}
        <div>
          <label className="block text-xs text-gray-500 mb-1">截止日期（含）</label>
          <div className="flex gap-1.5">
            <input type="date" className="input flex-1" value={form.through} onChange={(e) => setForm({ ...form, through: e.target.value })} />
            <button type="button" className="btn-secondary text-xs" onClick={() => setForm({ ...form, through: lastMonthEnd })}>上月底</button>
            <button type="button" className="btn-secondary text-xs" onClick={() => setForm({ ...form, through: `${new Date().getFullYear()}-01-01` })}>今年初</button>
          </div>
        </div>
        <div>
          <div className="text-xs text-gray-500 mb-1">收款日期</div>
          <label className="flex items-center gap-2"><input type="radio" checked={!form.sameDay} onChange={() => setForm({ ...form, sameDay: false })} />各期的應繳日</label>
          <label className="flex items-center gap-2"><input type="radio" checked={form.sameDay} onChange={() => setForm({ ...form, sameDay: true })} />全部用同一天 {form.sameDay && <input type="date" className="input w-auto py-1 ml-1" value={form.paidDate} onChange={(e) => setForm({ ...form, paidDate: e.target.value })} />}</label>
        </div>
        <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="備註（選填，例：接手前已收）" />
        {preview && (
          <div className="border border-gray-100 rounded-xl p-3">
            <div className="text-xs font-medium mb-1">將處理 {preview.count} 張，共 {money(preview.total)}</div>
            <div className="max-h-40 overflow-y-auto space-y-0.5">
              {preview.rows.map((r) => <div key={r.id} className="flex justify-between text-xs text-gray-600"><span>{r.label}・{r.unit} {r.tenant}</span><span>{money(r.add)}</span></div>)}
            </div>
            {preview.count === 0 && <div className="text-xs text-gray-400">截止日以前的帳單都已經繳清了。</div>}
          </div>
        )}
        {error && <div className="text-red-500">{error}</div>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button type="button" onClick={submit} disabled={!preview?.count} className="btn-primary flex-1 disabled:opacity-50">確認補登</button>
        </div>
      </div>
    </Modal>
  );
}

// ── 租約備註紀錄 ─────────────────────────────────────────
export function NotesModal({ contract, onClose, onChanged }: { contract: Contract; onClose: () => void; onChanged: () => void }) {
  const [log, setLog] = useState<ContractNote[]>(contract.noteLog ?? []);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  async function add() {
    if (!text.trim()) return;
    try { const r = await api.post(`/contracts/${contract.id}/notes`, { text }); setLog(r.data); setText(''); onChanged(); } catch (e) { setError(errMsg(e)); }
  }
  async function remove(id: string) {
    if (!confirm('刪除這則備註？')) return;
    try { const r = await api.delete(`/contracts/${contract.id}/notes/${id}`); setLog(r.data); onChanged(); } catch (e) { setError(errMsg(e)); }
  }
  return (
    <Modal title="租約備註紀錄" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="bg-warm rounded-xl px-3 py-2 text-gray-600">{roomOf(contract)}</div>
        <div className="flex gap-1.5">
          <input className="input flex-1" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} placeholder="例：房客來電更新聯絡電話" />
          <button type="button" onClick={add} className="btn-primary text-sm">新增</button>
        </div>
        {error && <div className="text-red-500">{error}</div>}
        {log.length === 0 ? <div className="text-xs text-gray-400">還沒有備註。只有你和員工看得到，房客看不到。</div> : (
          <div className="space-y-1.5 max-h-80 overflow-y-auto">
            {log.map((n) => (
              <div key={n.id} className="border border-gray-100 rounded-xl px-3 py-2">
                <div className="flex justify-between text-xs text-gray-400"><span>{new Date(n.at).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })}{n.by ? `・${n.by}` : ''}</span>
                  <button type="button" onClick={() => remove(n.id)} className="text-red-400 hover:underline">刪除</button></div>
                <div className="text-gray-700 mt-0.5 whitespace-pre-wrap">{n.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
