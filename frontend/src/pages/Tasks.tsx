import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, X, CheckCircle2, Circle, Repeat, Trash2, AlertTriangle, Wrench, FileText, Wallet, ArrowRightLeft, RotateCcw, ChevronRight } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import { ChartCard, Donut, Bars, STATUS, SERIES } from '../components/Charts';

// 任務管理：待辦、指派、週期任務；右側彙整系統待辦（報修、續約、逾期帳單、轉帳回報）

interface Task {
  id: string; title: string; notes: string | null; dueDate: string; priority: 'NORMAL' | 'HIGH'; status: 'OPEN' | 'DONE';
  repeat: string; repeatEvery: number; repeatUntil: string | null; seriesId: string | null;
  propertyId: string | null; unitId: string | null; propertyName: string | null; unitNumber: string | null;
  assigneeId: string | null; assigneeName: string | null; doneAt: string | null; doneByName: string | null; overdue: boolean;
}
interface SysItem { kind: string; id: string; title: string; sub: string; date: string; to: string; urgent: boolean }
interface Person { id: string; name: string; me: boolean }
interface Prop { id: string; name: string; units: { id: string; unitNumber: string }[] }

const REPEATS: [string, string][] = [['NONE', '不重複'], ['DAILY', '每天'], ['WEEKLY', '每週'], ['MONTHLY', '每月'], ['QUARTERLY', '每季'], ['YEARLY', '每年']];
const UNIT_WORD: Record<string, string> = { DAILY: '天', WEEKLY: '週', MONTHLY: '個月', QUARTERLY: '季', YEARLY: '年' };
const repeatLabel = (t: Pick<Task, 'repeat' | 'repeatEvery'>) => (t.repeat === 'NONE' ? '' : t.repeatEvery > 1 ? `每 ${t.repeatEvery} ${UNIT_WORD[t.repeat]}` : REPEATS.find((r) => r[0] === t.repeat)?.[1] ?? '');
const SYS_ICON: Record<string, typeof Wrench> = { REPAIR: Wrench, RENEWAL: FileText, OVERDUE: Wallet, TRANSFER: ArrowRightLeft };
const errMsg = (e: any) => e?.response?.data?.error ?? '操作失敗，請再試一次';
const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const wd = (s: string) => WD[new Date(`${s}T00:00:00Z`).getUTCDay()];

export default function Tasks() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'OPEN' | 'DONE'>('OPEN');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [done, setDone] = useState<Task[]>([]);
  const [system, setSystem] = useState<SysItem[]>([]);
  const [today, setToday] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [who, setWho] = useState('');
  const [prop, setProp] = useState('');
  const [editing, setEditing] = useState<Partial<Task> | null>(null);
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    const [b, d] = await Promise.all([api.get('/tasks/board'), api.get('/tasks', { params: { status: 'DONE' } })]);
    setTasks(b.data.tasks); setSystem(b.data.system); setToday(b.data.today); setDone(d.data);
    setLoading(false);
  }
  useEffect(() => {
    load();
    api.get('/tasks/people').then((r) => setPeople(r.data));
    api.get('/properties').then((r) => setProps(r.data)).catch(() => {});
  }, []);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); } }, [toast]);

  const me = people.find((p) => p.me)?.id;
  const match = (t: Task) => (!who || (who === 'me' ? t.assigneeId === me : who === 'none' ? !t.assigneeId : t.assigneeId === who)) && (!prop || t.propertyId === prop);
  const open = tasks.filter(match);
  const groups = useMemo(() => {
    if (!today) return [];
    const week = addDays(today, 7);
    return [
      { key: 'overdue', label: '已逾期', items: open.filter((t) => t.dueDate < today), tone: 'text-red-600' },
      { key: 'today', label: '今天', items: open.filter((t) => t.dueDate === today), tone: 'text-brand' },
      { key: 'week', label: '7 天內', items: open.filter((t) => t.dueDate > today && t.dueDate <= week), tone: 'text-gray-700' },
      { key: 'later', label: '之後', items: open.filter((t) => t.dueDate > week), tone: 'text-gray-500' },
    ];
  }, [open, today]);

  // ── 圖表資料 ──
  const statusSlices = groups.map((g) => ({ name: g.label, value: g.items.length }));
  const byPerson = useMemo(() => {
    const m = new Map<string, { name: string; 已逾期: number; 未到期: number }>();
    for (const t of open) {
      const k = t.assigneeName ?? '未指派';
      const row = m.get(k) ?? { name: k, 已逾期: 0, 未到期: 0 };
      if (t.dueDate < today) row.已逾期++; else row.未到期++;
      m.set(k, row);
    }
    return [...m.values()].sort((a, b) => b.已逾期 + b.未到期 - (a.已逾期 + a.未到期));
  }, [open, today]);
  const weekly = useMemo(() => {
    if (!today) return [];
    const out: { week: string; 完成: number }[] = [];
    for (let i = 7; i >= 0; i--) {
      const start = addDays(today, -i * 7 - 6); const end = addDays(today, -i * 7);
      out.push({ week: i === 0 ? '本週' : md(start), 完成: done.filter((t) => t.doneAt && t.doneAt.slice(0, 10) >= start && t.doneAt.slice(0, 10) <= end).length });
    }
    return out;
  }, [done, today]);

  async function complete(t: Task) {
    try {
      const r = await api.post(`/tasks/${t.id}/complete`);
      setToast(r.data.next ? `已完成，下一次排在 ${md(r.data.next.dueDate)}` : '已完成');
      load();
    } catch (e) { setToast(errMsg(e)); }
  }
  async function reopen(t: Task) {
    try { await api.post(`/tasks/${t.id}/reopen`); setToast('已改回未完成'); load(); } catch (e) { setToast(errMsg(e)); }
  }

  const Row = ({ t }: { t: Task }) => (
    <li className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50/60" data-task={t.title}>
      <button onClick={() => (t.status === 'OPEN' ? complete(t) : reopen(t))} title={t.status === 'OPEN' ? '標記完成' : '改回未完成'} className="mt-0.5 text-gray-300 hover:text-brand flex-shrink-0">
        {t.status === 'DONE' ? <CheckCircle2 className="w-5 h-5 text-brand" /> : <Circle className="w-5 h-5" />}
      </button>
      <button onClick={() => setEditing(t)} className="flex-1 min-w-0 text-left">
        <div className={`text-sm ${t.status === 'DONE' ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
          {t.priority === 'HIGH' && <span className="text-xs bg-red-50 text-red-600 rounded px-1.5 py-0.5 mr-1.5 no-underline">急</span>}{t.title}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-400 mt-0.5">
          <span className={t.overdue ? 'text-red-500 font-medium' : ''}>{md(t.dueDate)}（{wd(t.dueDate)}）{t.overdue ? '・逾期' : ''}</span>
          {repeatLabel(t) && <span className="flex items-center gap-0.5"><Repeat className="w-3 h-3" />{repeatLabel(t)}</span>}
          {t.propertyName && <span>{t.propertyName}{t.unitNumber ? ` ${t.unitNumber}` : ''}</span>}
          <span>{t.assigneeName ?? '未指派'}</span>
          {t.status === 'DONE' && t.doneAt && <span>完成於 {new Date(t.doneAt).toLocaleDateString('zh-TW')}{t.doneByName ? `・${t.doneByName}` : ''}</span>}
        </div>
      </button>
    </li>
  );

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-6xl">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-800">任務管理</h1>
          <p className="text-sm text-gray-500 mt-0.5">待辦、指派給同事、每月固定要做的事自動排下一次。</p>
        </div>
        <button onClick={() => setEditing({ dueDate: today, repeat: 'NONE', repeatEvery: 1, priority: 'NORMAL', assigneeId: me ?? null })} className="btn-primary flex items-center gap-1.5 text-sm">
          <Plus className="w-4 h-4" />新增任務
        </button>
      </div>

      <HowTo module="tasks" />

      <div className="grid md:grid-cols-3 gap-3" data-testid="task-charts">
        <ChartCard title="待辦分布" sub={`共 ${open.length} 項未完成`}>
          <Donut data={statusSlices} colors={[STATUS.critical, SERIES[0], SERIES[2], STATUS.neutral]} center={String(open.length)} horizontal />
        </ChartCard>
        <ChartCard title="各負責人的待辦" sub="已逾期／未到期">
          <Bars data={byPerson} xKey="name" keys={['已逾期', '未到期']} colors={[STATUS.critical, SERIES[0]]} stacked vertical height={150} tipFormat={(v) => `${v} 項`} format={(v) => String(v)} />
        </ChartCard>
        <ChartCard title="近 8 週完成數" sub="每週完成幾項任務">
          <Bars data={weekly} xKey="week" keys={['完成']} colors={[SERIES[2]]} height={170} tipFormat={(v) => `${v} 項`} format={(v) => String(v)} />
        </ChartCard>
      </div>

      <div className="grid lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-gray-100">
            <div className="flex bg-gray-50 rounded-lg p-0.5 text-sm">
              {(['OPEN', 'DONE'] as const).map((k) => (
                <button key={k} onClick={() => setTab(k)} className={`px-3 py-1 rounded-md ${tab === k ? 'bg-white shadow-sm text-gray-800' : 'text-gray-500'}`}>
                  {k === 'OPEN' ? `待辦 ${open.length}` : '已完成'}
                </button>
              ))}
            </div>
            <select value={who} onChange={(e) => setWho(e.target.value)} className="input w-auto py-1.5 text-sm ml-auto">
              <option value="">所有人</option>
              <option value="me">指派給我</option>
              <option value="none">未指派</option>
              {people.filter((p) => !p.me).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={prop} onChange={(e) => setProp(e.target.value)} className="input w-auto py-1.5 text-sm">
              <option value="">所有物業</option>
              {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          {loading ? <div className="p-10 text-center text-sm text-gray-400">載入中…</div>
            : tab === 'OPEN' ? (
              open.length === 0 ? <div className="p-10 text-center text-sm text-gray-400">沒有待辦任務 🎉</div> : (
                groups.filter((g) => g.items.length).map((g) => (
                  <div key={g.key}>
                    <div className={`px-4 pt-3 pb-1 text-xs font-semibold ${g.tone}`}>{g.label}（{g.items.length}）</div>
                    <ul className="divide-y divide-gray-50">{g.items.map((t) => <Row key={t.id} t={t} />)}</ul>
                  </div>
                ))
              )
            ) : (
              done.filter(match).length === 0 ? <div className="p-10 text-center text-sm text-gray-400">還沒有完成的任務</div>
                : <ul className="divide-y divide-gray-50">{done.filter(match).map((t) => <Row key={t.id} t={t} />)}</ul>
            )}
        </div>

        <div className="bg-white rounded-2xl border border-gray-100" data-testid="system-todos">
          <div className="px-4 py-3 border-b border-gray-100">
            <div className="text-sm font-semibold text-gray-700">系統待辦</div>
            <div className="text-xs text-gray-400">報修、續約、逾期帳單、轉帳回報</div>
          </div>
          {system.length === 0 ? <div className="p-8 text-center text-sm text-gray-400">目前沒有</div> : (
            <ul className="divide-y divide-gray-50 max-h-[520px] overflow-y-auto">
              {system.map((s) => {
                const Icon = SYS_ICON[s.kind] ?? AlertTriangle;
                return (
                  <li key={`${s.kind}-${s.id}`}>
                    <button onClick={() => navigate(s.to)} className="w-full flex items-start gap-2.5 px-4 py-2.5 text-left hover:bg-gray-50">
                      <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${s.urgent ? 'text-red-500' : 'text-gray-400'}`} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm text-gray-800 truncate">{s.title}</div>
                        <div className="text-xs text-gray-400 truncate">{s.sub}</div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-300 mt-0.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {editing && <TaskModal task={editing} people={people} props={props} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); setToast(m); load(); }} />}
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg z-50">{toast}</div>}
    </div>
  );
}

function TaskModal({ task, people, props, onClose, onSaved }: { task: Partial<Task>; people: Person[]; props: Prop[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const [f, setF] = useState({
    title: task.title ?? '', dueDate: task.dueDate ?? '', notes: task.notes ?? '', priority: task.priority ?? 'NORMAL',
    repeat: task.repeat ?? 'NONE', repeatEvery: task.repeatEvery ?? 1, repeatUntil: task.repeatUntil ?? '',
    assigneeId: task.assigneeId ?? '', propertyId: task.propertyId ?? '', unitId: task.unitId ?? '',
  });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const units = props.find((p) => p.id === f.propertyId)?.units ?? [];
  const isNew = !task.id;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setErr('');
    const body = { ...f, repeatEvery: Number(f.repeatEvery), repeatUntil: f.repeat === 'NONE' ? null : f.repeatUntil || null, assigneeId: f.assigneeId || null, propertyId: f.propertyId || null, unitId: f.unitId || null };
    try {
      if (isNew) await api.post('/tasks', body); else await api.put(`/tasks/${task.id}`, body);
      onSaved(isNew ? '已新增任務' : '已儲存');
    } catch (ex) { setErr(errMsg(ex)); setSaving(false); }
  }
  async function remove(series: boolean) {
    if (!confirm(series ? '刪除這個任務，以及之後還沒完成的每一次？' : '刪除這個任務？')) return;
    try { await api.delete(`/tasks/${task.id}`, { params: series ? { series: 1 } : {} }); onSaved('已刪除'); } catch (ex) { setErr(errMsg(ex)); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={save} className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-bold text-gray-800">{isNew ? '新增任務' : '編輯任務'}</h2>
          <button type="button" onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-3">
          <input className="input text-base" placeholder="任務名稱，例：清洗水塔、消防安檢申報" value={f.title} onChange={(e) => set({ title: e.target.value })} required autoFocus={isNew} />
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-xs text-gray-500">到期日</span><input type="date" className="input mt-1" value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} required /></label>
            <label className="block"><span className="text-xs text-gray-500">優先</span>
              <select className="input mt-1" value={f.priority} onChange={(e) => set({ priority: e.target.value as Task['priority'] })}><option value="NORMAL">一般</option><option value="HIGH">急</option></select>
            </label>
          </div>
          <div className="bg-warm rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2">
              <Repeat className="w-4 h-4 text-gray-400" />
              <select className="input w-auto py-1.5 text-sm" value={f.repeat} onChange={(e) => set({ repeat: e.target.value })} aria-label="重複">
                {REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              {f.repeat !== 'NONE' && (
                <>
                  <span className="text-xs text-gray-500">每</span>
                  <input type="number" min="1" max="24" className="input w-16 py-1.5 text-sm" value={f.repeatEvery} onChange={(e) => set({ repeatEvery: Number(e.target.value) })} aria-label="間隔" />
                  <span className="text-xs text-gray-500">{UNIT_WORD[f.repeat]}</span>
                </>
              )}
            </div>
            {f.repeat !== 'NONE' && (
              <label className="flex items-center gap-2 text-xs text-gray-500">重複到
                <input type="date" className="input w-auto py-1 text-sm" value={f.repeatUntil} onChange={(e) => set({ repeatUntil: e.target.value })} />
                <span className="text-gray-400">（空白＝一直重複）</span>
              </label>
            )}
            {f.repeat !== 'NONE' && <p className="text-xs text-gray-400">完成這一次後，系統會自動排出下一次。</p>}
          </div>
          <label className="block"><span className="text-xs text-gray-500">負責人</span>
            <select className="input mt-1" value={f.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
              <option value="">未指派</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.me ? '（我）' : ''}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-xs text-gray-500">物業（選填）</span>
              <select className="input mt-1" value={f.propertyId} onChange={(e) => set({ propertyId: e.target.value, unitId: '' })}>
                <option value="">不指定</option>
                {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block"><span className="text-xs text-gray-500">房間（選填）</span>
              <select className="input mt-1" value={f.unitId} onChange={(e) => set({ unitId: e.target.value })} disabled={!f.propertyId}>
                <option value="">整棟</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.unitNumber}</option>)}
              </select>
            </label>
          </div>
          <textarea className="input" rows={3} placeholder="備註（廠商電話、注意事項…）" value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}
        </div>
        <div className="flex items-center gap-2 px-5 py-4 border-t border-gray-100">
          {!isNew && (
            <>
              <button type="button" onClick={() => remove(false)} className="text-sm text-red-500 flex items-center gap-1"><Trash2 className="w-4 h-4" />刪除</button>
              {task.repeat !== 'NONE' && task.status === 'OPEN' && <button type="button" onClick={() => remove(true)} className="text-xs text-red-400">刪除之後每一次</button>}
              {task.status === 'DONE' && <span className="text-xs text-gray-400 flex items-center gap-1"><RotateCcw className="w-3 h-3" />已完成的任務可在清單上點圓圈改回未完成</span>}
            </>
          )}
          <button type="button" onClick={onClose} className="btn-secondary ml-auto">取消</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? '儲存中…' : isNew ? '新增' : '儲存'}</button>
        </div>
      </form>
    </div>
  );
}
