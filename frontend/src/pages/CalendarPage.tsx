import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, X, CalendarDays, List, Check, Trash2, ExternalLink, Bell } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';

// 行事曆：自訂行程（可拖曳改日期、LINE 提醒）＋ 系統自動帶入的收租、合約到期、刊登到期、待處理報修

interface Item {
  id: string;
  kind: 'EVENT' | 'RENT' | 'CONTRACT_END' | 'LISTING' | 'MAINTENANCE' | 'TASK';
  type: string;
  title: string;
  start: string;
  end: string | null;
  allDay: boolean;
  done: boolean;
  overdue?: boolean;
  link?: string;
  propertyId?: string | null;
  unitId?: string | null;
  tenantId?: string | null;
  location?: string | null;
  notes?: string | null;
  remindMinutes?: number | null;
  notifyTenant?: boolean;
  room?: string | null;
  tenantName?: string | null;
}
interface PropertyLite { id: string; name: string; units: { id: string; unitNumber: string }[] }
interface TenantLite { id: string; name: string; unitId: string | null; active: boolean; lineBound: boolean }

// 類別色（固定順序）＋文字標籤，不只靠顏色辨識
const KINDS: { key: string; label: string; color: string }[] = [
  { key: 'EVENT', label: '我的行程', color: '#257de0' },
  { key: 'RENT', label: '收租', color: '#00b894' },
  { key: 'CONTRACT_END', label: '合約到期', color: '#f47230' },
  { key: 'LISTING', label: '刊登到期', color: '#6a4ce2' },
  { key: 'MAINTENANCE', label: '待處理報修', color: '#ee7fac' },
  { key: 'TASK', label: '任務', color: '#f2a600' },
];
const KIND_COLOR = Object.fromEntries(KINDS.map((k) => [k.key, k.color]));
const OVERDUE = '#dc3c3d';
export const EVENT_TYPES: [string, string][] = [['VIEWING', '帶看'], ['REPAIR', '修繕'], ['INSPECTION', '檢查'], ['SIGNING', '簽約'], ['MOVE', '入住／退租'], ['OTHER', '其他']];
const REMINDS: [string, string][] = [['', '不提醒'], ['0', '準時'], ['15', '15 分鐘前'], ['30', '30 分鐘前'], ['60', '1 小時前'], ['120', '2 小時前'], ['1440', '前一天']];
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayKey = (iso: string) => ymd(new Date(iso));

export default function CalendarPage() {
  const navigate = useNavigate();
  const [cursor, setCursor] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; });
  const [items, setItems] = useState<Item[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [view, setView] = useState<'month' | 'list'>('month');
  const [selectedDay, setSelectedDay] = useState(ymd(new Date()));
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [viewing, setViewing] = useState<Item | null>(null);
  const [properties, setProperties] = useState<PropertyLite[]>([]);
  const [tenants, setTenants] = useState<TenantLite[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  // 月曆格：從當月第一天那週的週日開始，6 週
  const gridStart = useMemo(() => { const d = new Date(cursor); d.setDate(1 - d.getDay()); return d; }, [cursor]);
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => { const d = new Date(gridStart); d.setDate(d.getDate() + i); return d; }), [gridStart]);

  async function load() {
    const from = view === 'month' ? gridStart : new Date(new Date().setHours(0, 0, 0, 0));
    const to = new Date(from); to.setDate(to.getDate() + (view === 'month' ? 42 : 60));
    const { data } = await api.get('/calendar/schedule', { params: { from: from.toISOString(), to: to.toISOString() } });
    setItems(data);
  }
  useEffect(() => { load(); }, [gridStart, view]);
  useEffect(() => {
    api.get('/properties').then((r) => setProperties(r.data));
    api.get('/messages/recipients').then((r) => setTenants(r.data)).catch(() => {});
  }, []);

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 2500); };
  const shown = items.filter((i) => !hidden.includes(i.kind));
  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const i of shown) { const k = dayKey(i.start); m.set(k, [...(m.get(k) ?? []), i]); }
    return m;
  }, [shown]);
  const today = ymd(new Date());
  const color = (i: Item) => (i.overdue ? OVERDUE : KIND_COLOR[i.kind]);

  function open(i: Item) {
    if (i.kind === 'EVENT') setEditing(i);
    else setViewing(i);
  }
  function newEvent(day?: string) {
    const d = day ?? selectedDay;
    setEditing({ type: 'OTHER', start: new Date(`${d}T10:00:00`).toISOString(), allDay: false, remindMinutes: 60 });
  }

  async function moveTo(id: string, day: string) {
    const it = items.find((i) => i.id === id);
    if (!it || it.kind !== 'EVENT' || dayKey(it.start) === day) return;
    const s = new Date(it.start);
    const [y, m, d] = day.split('-').map(Number);
    const ns = new Date(s); ns.setFullYear(y, m - 1, d);
    const body: any = { startAt: ns.toISOString() };
    if (it.end) body.endAt = new Date(new Date(it.end).getTime() + (ns.getTime() - s.getTime())).toISOString();
    try {
      const { data } = await api.put(`/calendar/events/${id}`, body);
      flash(data.tenantNotified ? '已改日期，並用 LINE 通知租客' : '已改日期');
      load();
    } catch (e: any) { alert(e.response?.data?.error ?? '修改失敗'); }
  }

  async function toggleDone(i: Item) {
    await api.put(`/calendar/events/${i.id}`, { done: !i.done });
    load();
  }

  const upcoming = shown.filter((i) => new Date(i.start).getTime() >= new Date().setHours(0, 0, 0, 0));
  const dayItems = byDay.get(selectedDay) ?? [];

  return (
    <div className="p-4 md:p-8 max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><CalendarDays className="w-6 h-6 text-brand" />行事曆</h1>
          <p className="text-sm text-gray-400 mt-1">帶看、修繕、檢查等行程，以及收租、合約到期、刊登到期都在這裡</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100">
            <button onClick={() => setView('month')} className={`text-sm px-3 py-1 rounded-lg flex items-center gap-1 ${view === 'month' ? 'bg-brand text-white' : 'text-gray-500'}`}><CalendarDays className="w-4 h-4" />月曆</button>
            <button onClick={() => setView('list')} className={`text-sm px-3 py-1 rounded-lg flex items-center gap-1 ${view === 'list' ? 'bg-brand text-white' : 'text-gray-500'}`}><List className="w-4 h-4" />近期清單</button>
          </div>
          <button onClick={() => newEvent()} className="btn-primary text-sm flex items-center gap-1.5"><Plus className="w-4 h-4" />新增行程</button>
        </div>
      </div>
      <HowTo module="calendar" />

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {KINDS.map((k) => {
          const off = hidden.includes(k.key);
          return (
            <button key={k.key} onClick={() => setHidden((h) => (off ? h.filter((x) => x !== k.key) : [...h, k.key]))}
              className={`text-xs px-2.5 py-1 rounded-full border flex items-center gap-1.5 ${off ? 'border-gray-200 text-gray-300' : 'border-gray-200 text-gray-600 bg-white'}`}>
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: off ? '#e5e7eb' : k.color }} />{k.label}
            </button>
          );
        })}
        <span className="text-xs text-gray-500 flex items-center gap-1.5 ml-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: OVERDUE }} />逾期未繳</span>
      </div>

      {view === 'list' ? (
        <div className="card !p-0 divide-y divide-gray-50">
          {upcoming.length === 0 && <div className="text-sm text-gray-400 text-center py-10">未來 60 天沒有行程</div>}
          {upcoming.map((i, idx) => {
            const d = new Date(i.start);
            const newDay = idx === 0 || dayKey(upcoming[idx - 1].start) !== dayKey(i.start);
            return (
              <div key={i.id}>
                {newDay && <div className="px-4 py-2 bg-warm text-xs font-medium text-gray-500">{d.toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'short' })}{dayKey(i.start) === today && '・今天'}</div>}
                <button onClick={() => open(i)} className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-warm/50 text-left">
                  <span className="w-1 self-stretch rounded" style={{ background: color(i) }} />
                  <span className="text-xs text-gray-400 w-12">{i.allDay ? '整天' : hm(d)}</span>
                  <span className={`text-sm flex-1 ${i.done ? 'line-through text-gray-400' : 'text-gray-700'}`}>{i.title}</span>
                  {i.room && <span className="text-xs text-gray-400 hidden sm:block">{i.room}</span>}
                  {i.kind === 'EVENT' && i.remindMinutes != null && <Bell className="w-3.5 h-3.5 text-gray-300" />}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid lg:grid-cols-4 gap-4">
          <div className="lg:col-span-3 card !p-0 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-50"><ChevronLeft className="w-5 h-5 text-gray-500" /></button>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-gray-800">{cursor.getFullYear()} 年 {cursor.getMonth() + 1} 月</span>
                <button onClick={() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); setCursor(d); setSelectedDay(today); }} className="text-xs px-2 py-0.5 border border-gray-200 rounded-md text-gray-500">今天</button>
              </div>
              <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-50"><ChevronRight className="w-5 h-5 text-gray-500" /></button>
            </div>
            <div className="grid grid-cols-7 text-center text-xs text-gray-400 border-b border-gray-100">
              {WEEK.map((w, i) => <div key={w} className={`py-2 ${i === 0 || i === 6 ? 'text-red-300' : ''}`}>{w}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const k = ymd(d);
                const list = byDay.get(k) ?? [];
                const inMonth = d.getMonth() === cursor.getMonth();
                return (
                  <div key={k}
                    onClick={() => setSelectedDay(k)}
                    onDoubleClick={() => newEvent(k)}
                    onDragOver={(e) => { if (dragId) e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); if (dragId) moveTo(dragId, k); setDragId(null); }}
                    className={`min-h-[96px] border-b border-r border-gray-50 p-1 cursor-pointer ${inMonth ? 'bg-white' : 'bg-gray-50/60'} ${selectedDay === k ? 'ring-2 ring-inset ring-brand/40' : ''}`}>
                    <div className={`text-xs mb-0.5 w-6 h-6 flex items-center justify-center rounded-full ${k === today ? 'bg-brand text-white font-bold' : inMonth ? 'text-gray-600' : 'text-gray-300'}`}>{d.getDate()}</div>
                    <div className="space-y-0.5">
                      {list.slice(0, 3).map((i) => (
                        <div key={i.id}
                          draggable={i.kind === 'EVENT'}
                          onDragStart={() => setDragId(i.id)}
                          onDragEnd={() => setDragId(null)}
                          onClick={(e) => { e.stopPropagation(); open(i); }}
                          title={i.title}
                          className={`text-[11px] leading-4 px-1 py-px rounded truncate text-white ${i.done ? 'opacity-50 line-through' : ''} ${i.kind === 'EVENT' ? 'cursor-grab' : ''}`}
                          style={{ background: color(i) }}>
                          {!i.allDay && <span className="opacity-80 mr-0.5">{hm(new Date(i.start))}</span>}{i.title}
                        </div>
                      ))}
                      {list.length > 3 && <div className="text-[10px] text-gray-400 px-1">還有 {list.length - 3} 項</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <div className="font-semibold text-gray-700 text-sm">{new Date(`${selectedDay}T00:00:00`).toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'short' })}</div>
              <button onClick={() => newEvent()} className="text-xs text-brand flex items-center gap-0.5"><Plus className="w-3.5 h-3.5" />新增</button>
            </div>
            {dayItems.length === 0 ? (
              <div className="text-sm text-gray-400 text-center py-8">這天沒有行程<div className="text-xs mt-1">在月曆上連點兩下也可以新增</div></div>
            ) : (
              <div className="space-y-2">
                {dayItems.map((i) => (
                  <div key={i.id} className="flex items-start gap-2">
                    {i.kind === 'EVENT' ? (
                      <button onClick={() => toggleDone(i)} title={i.done ? '標記為未完成' : '標記為完成'} className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${i.done ? 'bg-brand border-brand' : 'border-gray-300'}`}>
                        {i.done && <Check className="w-3 h-3 text-white" />}
                      </button>
                    ) : <span className="mt-1.5 w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: color(i) }} />}
                    <button onClick={() => open(i)} className="text-left flex-1 min-w-0">
                      <div className={`text-sm ${i.done ? 'line-through text-gray-400' : 'text-gray-700'}`}>{i.title}</div>
                      <div className="text-xs text-gray-400">{i.allDay ? '整天' : hm(new Date(i.start))}{i.room ? `・${i.room}` : ''}</div>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {editing && (
        <EventModal
          item={editing}
          properties={properties}
          tenants={tenants}
          onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); flash(msg); load(); }}
        />
      )}
      {viewing && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setViewing(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-sm" style={{ background: color(viewing) }} />
              <span className="text-xs text-gray-400">{KINDS.find((k) => k.key === viewing.kind)?.label}{viewing.overdue ? '・已逾期' : ''}</span>
            </div>
            <div className="font-semibold text-gray-800">{viewing.title}</div>
            <div className="text-sm text-gray-500">{new Date(viewing.start).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })}</div>
            {viewing.room && <div className="text-sm text-gray-500">{viewing.room}{viewing.tenantName ? `・${viewing.tenantName}` : ''}</div>}
            <p className="text-xs text-gray-400">這是系統依資料自動產生的事件，請到對應頁面處理。</p>
            <div className="flex gap-2">
              <button onClick={() => setViewing(null)} className="btn-secondary flex-1">關閉</button>
              {viewing.link && <button onClick={() => navigate(viewing.link!)} className="btn-primary flex-1 flex items-center justify-center gap-1"><ExternalLink className="w-4 h-4" />前往處理</button>}
            </div>
          </div>
        </div>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg z-50">{toast}</div>}
    </div>
  );
}

function EventModal({ item, properties, tenants, onClose, onSaved }: {
  item: Partial<Item>; properties: PropertyLite[]; tenants: TenantLite[]; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const s = item.start ? new Date(item.start) : new Date();
  const e = item.end ? new Date(item.end) : null;
  const [f, setF] = useState({
    title: item.title ?? '',
    type: item.type ?? 'OTHER',
    date: ymd(s),
    time: hm(s),
    endTime: e ? hm(e) : '',
    allDay: item.allDay ?? false,
    propertyId: item.propertyId ?? '',
    unitId: item.unitId ?? '',
    tenantId: item.tenantId ?? '',
    location: item.location ?? '',
    notes: item.notes ?? '',
    remindMinutes: item.remindMinutes == null ? '' : String(item.remindMinutes),
    notifyTenant: item.notifyTenant ?? false,
    done: item.done ?? false,
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));
  const prop = properties.find((p) => p.id === f.propertyId);
  // 選房間 → 自動帶入現任租客
  const unitTenants = tenants.filter((t) => (f.unitId ? t.unitId === f.unitId : true) && t.active);
  const tenant = tenants.find((t) => t.id === f.tenantId);

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    setErr('');
    setBusy(true);
    const startAt = new Date(`${f.date}T${f.allDay ? '09:00' : f.time}:00`);
    const endAt = !f.allDay && f.endTime ? new Date(`${f.date}T${f.endTime}:00`) : null;
    const body = {
      title: f.title, type: f.type, startAt: startAt.toISOString(), endAt: endAt?.toISOString() ?? null, allDay: f.allDay,
      propertyId: f.propertyId || null, unitId: f.unitId || null, tenantId: f.tenantId || null,
      location: f.location, notes: f.notes, remindMinutes: f.remindMinutes === '' ? null : Number(f.remindMinutes),
      notifyTenant: f.notifyTenant, done: f.done,
    };
    try {
      const { data } = item.id ? await api.put(`/calendar/events/${item.id}`, body) : await api.post('/calendar/events', body);
      onSaved(data.tenantNotified ? '已儲存，並用 LINE 通知租客' : '已儲存');
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '儲存失敗');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    const notify = item.notifyTenant && confirm('要用 LINE 通知租客這個行程取消了嗎？\n（按「取消」只刪除不通知）');
    if (!notify && !confirm('刪除這個行程？')) return;
    await api.delete(`/calendar/events/${item.id}${notify ? '?notify=1' : ''}`);
    onSaved('已刪除');
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={save} className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-bold text-gray-800">{item.id ? '編輯行程' : '新增行程'}</h2>
          <button type="button" onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-3">
          <input className="input text-base" placeholder="行程名稱，例：帶看 301、冷氣保養" value={f.title} onChange={(ev) => set('title', ev.target.value)} required autoFocus />
          <div className="flex flex-wrap gap-1.5">
            {EVENT_TYPES.map(([k, l]) => (
              <button key={k} type="button" onClick={() => set('type', k)} className={`text-xs px-2.5 py-1 rounded-full border ${f.type === k ? 'bg-brand text-white border-brand' : 'border-gray-200 text-gray-500'}`}>{l}</button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block col-span-3 sm:col-span-1"><span className="text-xs text-gray-500">日期</span><input type="date" className="input mt-1" value={f.date} onChange={(ev) => set('date', ev.target.value)} required /></label>
            {!f.allDay && <label className="block"><span className="text-xs text-gray-500">開始</span><input type="time" className="input mt-1" value={f.time} onChange={(ev) => set('time', ev.target.value)} required /></label>}
            {!f.allDay && <label className="block"><span className="text-xs text-gray-500">結束（選填）</span><input type="time" className="input mt-1" value={f.endTime} onChange={(ev) => set('endTime', ev.target.value)} /></label>}
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={f.allDay} onChange={(ev) => set('allDay', ev.target.checked)} />整天</label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-xs text-gray-500">物件</span>
              <select className="input mt-1" value={f.propertyId} onChange={(ev) => setF((x) => ({ ...x, propertyId: ev.target.value, unitId: '', tenantId: '' }))}>
                <option value="">不指定</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></label>
            <label className="block"><span className="text-xs text-gray-500">房間</span>
              <select className="input mt-1" value={f.unitId} disabled={!prop} onChange={(ev) => {
                const unitId = ev.target.value;
                const t = tenants.find((x) => x.unitId === unitId && x.active);
                setF((x) => ({ ...x, unitId, tenantId: t?.id ?? '' }));
              }}>
                <option value="">整棟／不指定</option>
                {prop?.units.map((u) => <option key={u.id} value={u.id}>{u.unitNumber}</option>)}
              </select></label>
          </div>
          <label className="block"><span className="text-xs text-gray-500">租客（選填）</span>
            <select className="input mt-1" value={f.tenantId} onChange={(ev) => set('tenantId', ev.target.value)}>
              <option value="">不指定</option>
              {unitTenants.map((t) => <option key={t.id} value={t.id}>{t.name}{t.lineBound ? '' : '（未綁 LINE）'}</option>)}
            </select></label>
          <input className="input" placeholder="地點（選填，例：管理室、捷運站 2 號出口）" value={f.location} onChange={(ev) => set('location', ev.target.value)} />
          <textarea className="input min-h-[70px]" placeholder="備註（選填）" value={f.notes} onChange={(ev) => set('notes', ev.target.value)} />
          <div className="bg-warm rounded-xl p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <Bell className="w-4 h-4 text-gray-400" />LINE 提醒我
              <select className="text-sm border border-gray-200 rounded-lg px-2 py-1 ml-auto" value={f.remindMinutes} onChange={(ev) => set('remindMinutes', ev.target.value)}>
                {REMINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className={`flex items-start gap-2 text-sm ${tenant ? 'text-gray-600' : 'text-gray-300'}`}>
              <input type="checkbox" className="mt-1" disabled={!tenant} checked={f.notifyTenant && !!tenant} onChange={(ev) => set('notifyTenant', ev.target.checked)} />
              <span>也用 LINE 通知租客{tenant ? `（${tenant.name}${tenant.lineBound ? '' : '，尚未綁定 LINE 收不到'}）` : '（請先選租客）'}<span className="block text-xs text-gray-400">建立、改時間、提醒、取消時都會通知</span></span>
            </label>
          </div>
          {item.id && <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={f.done} onChange={(ev) => set('done', ev.target.checked)} />已完成</label>}
          {err && <p className="text-sm text-red-500">{err}</p>}
        </div>
        <div className="px-5 py-3 border-t border-gray-100 flex gap-2">
          {item.id && <button type="button" onClick={remove} className="text-sm px-3 py-2 border border-red-100 text-red-500 rounded-xl hover:bg-red-50 flex items-center gap-1"><Trash2 className="w-4 h-4" />刪除</button>}
          <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
          <button type="submit" disabled={busy} className="btn-primary flex-1 disabled:opacity-60">儲存</button>
        </div>
      </form>
    </div>
  );
}
