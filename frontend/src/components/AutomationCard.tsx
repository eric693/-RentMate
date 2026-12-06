import { useEffect, useState } from 'react';
import { Bot, Plus, Trash2, RefreshCw, Send } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { isAdmin } from '../lib/permissions';

// LINE 自動通知：每一項都可單獨開關（會用到 LINE 訊息額度），加上抄表參數、入住／退租須知

interface Item { key: string; group: string; label: string; desc: string; to: string; on: boolean }
interface Guide { title: string; body: string }
interface Data {
  items: Item[];
  meterPrice: number | null;
  meterDay: number;
  moveInGuide: Guide[];
  moveOutGuide: Guide[];
  templates: { moveIn: Guide[]; moveOut: Guide[] };
}

export default function AutomationCard() {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const [d, setD] = useState<Data | null>(null);
  const [price, setPrice] = useState('');
  const [day, setDay] = useState('25');
  const [moveIn, setMoveIn] = useState<Guide[]>([]);
  const [moveOut, setMoveOut] = useState<Guide[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  function load(x: Data) {
    setD(x);
    setPrice(x.meterPrice != null ? String(x.meterPrice) : '');
    setDay(String(x.meterDay));
    setMoveIn(x.moveInGuide);
    setMoveOut(x.moveOutGuide);
  }
  useEffect(() => { api.get('/settings/automation').then((r) => load(r.data)); }, []);

  async function save(body: Record<string, unknown>, key: string, ok = '已儲存') {
    setBusy(key); setErr(''); setMsg('');
    try {
      load((await api.put('/settings/automation', body)).data);
      setMsg(ok);
      setTimeout(() => setMsg(''), 2500);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '儲存失敗');
    } finally { setBusy(null); }
  }
  async function toggle(it: Item) {
    if (it.key === 'meter' && !it.on && !price) {
      setErr('開啟抄表前請先在下方填每度電價並儲存');
      return;
    }
    await save({ flags: { [it.key]: !it.on } }, it.key, `${it.label}已${it.on ? '關閉' : '開啟'}`);
  }
  async function preview(kind: string) {
    setBusy(kind); setErr(''); setMsg('');
    try {
      const r = (await api.post('/settings/automation/preview', { kind })).data;
      r.sent ? setMsg(r.message) : setErr(r.message);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '傳送失敗');
    } finally { setBusy(null); }
  }

  if (!d) return <div className="card text-sm text-gray-400">載入中...</div>;
  const groups = [...new Set(d.items.map((i) => i.group))];
  const onCount = d.items.filter((i) => i.on).length;

  return (
    <div className="card mb-4">
      <div className="flex items-start gap-3 mb-3">
        <div className="w-10 h-10 rounded-xl bg-green-50 flex items-center justify-center flex-shrink-0"><Bot className="w-5 h-5 text-green-600" /></div>
        <div className="flex-1">
          <h2 className="font-semibold text-gray-800">LINE 自動通知</h2>
          <p className="text-xs text-gray-500 mt-0.5">每一項都會用到 LINE 訊息額度，可依需要開關。關閉後該功能不再自動發送，後台資料照常記錄。目前開啟 {onCount}／{d.items.length} 項。</p>
        </div>
      </div>
      {!admin && <p className="text-xs text-gray-400 mb-2">只有管理員可以修改</p>}
      {msg && <p className="text-sm text-green-600 mb-2">{msg}</p>}
      {err && <p className="text-sm text-red-500 mb-2">{err}</p>}

      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g}>
            <div className="text-xs font-semibold text-gray-400 mb-1.5">{g}</div>
            <div className="border border-gray-100 rounded-xl divide-y divide-gray-50">
              {d.items.filter((i) => i.group === g).map((it) => (
                <div key={it.key} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-700 flex items-center gap-2 flex-wrap">
                      {it.label}
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-50 text-gray-400">傳給{it.to}</span>
                      {(it.key === 'monthlyReport' || it.key === 'weeklyAgenda') && admin && (
                        <button onClick={() => preview(it.key)} disabled={busy === it.key} className="text-[11px] text-brand flex items-center gap-0.5 disabled:opacity-50">
                          <Send className="w-3 h-3" />{busy === it.key ? '傳送中' : '傳一份給我看'}
                        </button>
                      )}
                    </div>
                    <div className="text-xs text-gray-400 mt-0.5">{it.desc}</div>
                  </div>
                  <button
                    role="switch"
                    aria-checked={it.on}
                    aria-label={it.label}
                    disabled={!admin || busy === it.key}
                    onClick={() => toggle(it)}
                    className={`relative w-10 h-6 rounded-full transition-colors flex-shrink-0 mt-0.5 disabled:opacity-60 ${it.on ? 'bg-brand' : 'bg-gray-200'}`}
                  >
                    <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${it.on ? 'left-[18px]' : 'left-0.5'}`} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* 抄表參數 */}
      <div className="mt-5 pt-4 border-t border-gray-100">
        <div className="text-sm font-semibold text-gray-700 mb-1">抄表設定</div>
        <p className="text-xs text-gray-400 mb-2">每月這天 10:00 請在住租客拍電表回報度數（預付電表的房間不會問）。第一次回報當作起始度數，之後依用量 × 電價算電費，您確認後併入下個月租金單。</p>
        <div className="flex gap-2 items-end flex-wrap">
          <label className="block"><span className="text-xs text-gray-500">每度電價（元）</span><input type="number" step="0.1" className="input mt-1 w-32" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="例：5.5" disabled={!admin} /></label>
          <label className="block"><span className="text-xs text-gray-500">每月幾號抄表</span><input type="number" className="input mt-1 w-28" value={day} onChange={(e) => setDay(e.target.value)} min={1} max={31} disabled={!admin} /></label>
          {admin && <button onClick={() => save({ meterPrice: price === '' ? null : price, meterDay: day }, 'meterCfg')} disabled={busy === 'meterCfg'} className="btn-secondary text-sm disabled:opacity-60">儲存抄表設定</button>}
          <a href="/finance/meters" className="text-xs text-brand underline ml-auto self-center">查看抄表紀錄</a>
        </div>
      </div>

      <GuideEditor title="入住須知" hint="租客綁定 LINE 時自動傳（左右滑動的卡片），租客也可以隨時傳「入住須知」查看。" items={moveIn} setItems={setMoveIn} template={d.templates.moveIn}
        admin={admin} busy={busy === 'moveIn'} onSave={() => save({ moveInGuide: moveIn }, 'moveIn', '入住須知已儲存')} />
      <GuideEditor title="退租須知" hint="不續約的租約到期前 7 天，連同「預約點交時間」一起傳給租客。" items={moveOut} setItems={setMoveOut} template={d.templates.moveOut}
        admin={admin} busy={busy === 'moveOut'} onSave={() => save({ moveOutGuide: moveOut }, 'moveOut', '退租須知已儲存')} />
    </div>
  );
}

function GuideEditor({ title, hint, items, setItems, template, admin, busy, onSave }: {
  title: string; hint: string; items: Guide[]; setItems: (g: Guide[]) => void; template: Guide[]; admin: boolean; busy: boolean; onSave: () => void;
}) {
  const set = (i: number, k: keyof Guide, v: string) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div className="mt-5 pt-4 border-t border-gray-100">
      <div className="flex items-center justify-between mb-1">
        <div className="text-sm font-semibold text-gray-700">{title}</div>
        {admin && !items.length && <button onClick={() => setItems(template)} className="text-xs text-brand flex items-center gap-1"><RefreshCw className="w-3 h-3" />套用範本</button>}
      </div>
      <p className="text-xs text-gray-400 mb-2">{hint}{!items.length && '（還沒設定，不會發送）'}</p>
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="border border-gray-100 rounded-xl p-2.5 space-y-1.5">
            <div className="flex gap-2">
              <input className="input text-sm flex-1" value={it.title} onChange={(e) => set(i, 'title', e.target.value)} placeholder="標題，例：📶 Wi-Fi" maxLength={40} disabled={!admin} />
              {admin && <button onClick={() => setItems(items.filter((_, j) => j !== i))} className="text-gray-300 hover:text-red-500 px-1" aria-label="刪除這段"><Trash2 className="w-4 h-4" /></button>}
            </div>
            <textarea className="input text-sm min-h-[60px]" value={it.body} onChange={(e) => set(i, 'body', e.target.value)} placeholder="內容" maxLength={1000} disabled={!admin} />
          </div>
        ))}
      </div>
      {admin && (
        <div className="flex gap-2 mt-2">
          {items.length < 10 && <button onClick={() => setItems([...items, { title: '', body: '' }])} className="text-xs text-brand flex items-center gap-1"><Plus className="w-3.5 h-3.5" />新增一段</button>}
          <button onClick={onSave} disabled={busy} className="btn-primary text-sm ml-auto disabled:opacity-60">{busy ? '儲存中...' : `儲存${title}`}</button>
        </div>
      )}
    </div>
  );
}
