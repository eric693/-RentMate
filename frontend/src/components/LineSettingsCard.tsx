import { useEffect, useState } from 'react';
import { MessageCircle, Copy, Check, RefreshCw, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import api from '../api/client';
import LineOfficialCard from './LineOfficial';
import { useAuth } from '../context/AuthContext';
import { isAdmin } from '../lib/permissions';

// 設定 → LINE 官方帳號：房東可填自己的 Messaging API channel；沒填用系統預設帳號。

interface LineSettings {
  mode: 'OWN' | 'SYSTEM' | 'NONE';
  own: { channelId: string; channelSecret: string; accessToken: string; webhookUrl: string; verifiedAt: string | null; updatedAt: string } | null;
  systemWebhookUrl: string;
  bot: { basicId: string; displayName: string } | null;
}
interface TestResult {
  bot?: { basicId: string; displayName: string };
  webhook?: { endpoint?: string; active?: boolean; expected?: string; test?: { success: boolean; statusCode: number; reason: string }; error?: string };
  quota?: { type: string; limit: number | null; used: number };
  richMenu?: { applied: boolean; name?: string };
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div>
      <div className="text-xs text-gray-500 mb-1">{label}</div>
      <div className="flex gap-2">
        <input readOnly value={value} className="input text-xs font-mono flex-1" />
        <button type="button" onClick={() => { navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1500); }} className="btn-secondary text-xs px-2.5">
          {ok ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}

export default function LineSettingsCard() {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const [s, setS] = useState<LineSettings | null>(null);
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ channelId: '', channelSecret: '', accessToken: '', setWebhook: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [test, setTest] = useState<TestResult | null>(null);

  const load = () => api.get('/settings/line').then((r) => setS(r.data));
  useEffect(() => { load(); }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setMsg(''); setBusy(true);
    try {
      const { data } = await api.put('/settings/line', form);
      setS(data);
      setEdit(false);
      setForm({ channelId: '', channelSecret: '', accessToken: '', setWebhook: true });
      setMsg(data.webhook?.set ? '已儲存並驗證成功，Webhook 也已自動設定好。' : `已儲存並驗證成功。${data.webhook?.error ? `Webhook 自動設定失敗，請到 LINE Developers 手動貼上下方網址。` : ''}`);
      // 換了官方帳號，前端快取的帳號資訊要重抓
      setTimeout(() => window.location.reload(), 1500);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '儲存失敗');
    } finally {
      setBusy(false);
    }
  }

  async function applyMenu() {
    setErr(''); setBusy(true);
    try {
      await api.post('/settings/line/rich-menu');
      setTest((await api.post('/settings/line/test')).data);
      setMsg('已套用租客圖文選單，租客重新打開聊天室就會看到');
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '套用失敗');
    } finally { setBusy(false); }
  }

  async function runTest() {
    setErr(''); setTest(null); setBusy(true);
    try {
      setTest((await api.post('/settings/line/test')).data);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '測試失敗');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm('改回使用系統預設的 LINE 官方帳號？\n已綁定的租客、房東需要到新的官方帳號重新綁定。')) return;
    setS((await api.delete('/settings/line')).data);
    setTimeout(() => window.location.reload(), 800);
  }

  if (!s) return null;
  const webhookUrl = s.own?.webhookUrl ?? s.systemWebhookUrl;

  return (
    <div className="card">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-10 h-10 bg-[#06C755]/10 rounded-xl flex items-center justify-center flex-shrink-0">
          <MessageCircle className="w-5 h-5 text-[#06C755]" />
        </div>
        <div className="flex-1">
          <h2 className="font-semibold text-gray-700">LINE 官方帳號</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            {s.mode === 'OWN' ? '使用您自己的官方帳號發送所有通知。' : s.mode === 'SYSTEM' ? '目前使用系統預設的官方帳號。也可以改用您自己的官方帳號（租客會看到您的名稱與頭像）。' : '尚未設定 LINE 官方帳號，所有 LINE 通知都不會送出。'}
          </p>
        </div>
        <span className={`text-xs px-2 py-0.5 rounded-full ${s.mode === 'OWN' ? 'bg-green-50 text-green-700' : s.mode === 'SYSTEM' ? 'bg-blue-50 text-blue-700' : 'bg-red-50 text-red-600'}`}>
          {s.mode === 'OWN' ? '自己的帳號' : s.mode === 'SYSTEM' ? '系統預設' : '未設定'}
        </span>
      </div>

      {s.bot && <div className="mb-4"><LineOfficialCard /></div>}

      {s.own && !edit && (
        <div className="grid sm:grid-cols-3 gap-3 text-xs mb-4">
          <div><div className="text-gray-400">Channel ID</div><div className="font-mono text-gray-700">{s.own.channelId}</div></div>
          <div><div className="text-gray-400">Channel secret</div><div className="font-mono text-gray-700">{s.own.channelSecret}</div></div>
          <div><div className="text-gray-400">Access token</div><div className="font-mono text-gray-700">{s.own.accessToken}</div></div>
          {s.own.verifiedAt && <div className="sm:col-span-3 text-gray-400">上次驗證：{new Date(s.own.verifiedAt).toLocaleString('zh-TW', { hour12: false })}</div>}
        </div>
      )}

      {(s.mode !== 'NONE') && !edit && <div className="mb-4"><CopyField label="Webhook URL（貼到 LINE Developers → Messaging API → Webhook settings）" value={webhookUrl} /></div>}

      {edit ? (
        <form onSubmit={save} className="space-y-3 bg-warm rounded-xl p-4">
          <ol className="text-xs text-gray-500 list-decimal list-inside space-y-0.5">
            <li>到 <a href="https://developers.line.biz/console/" target="_blank" rel="noreferrer" className="text-brand underline inline-flex items-center gap-0.5">LINE Developers<ExternalLink className="w-3 h-3" /></a> 開啟官方帳號的 Messaging API channel</li>
            <li>Basic settings 分頁複製 Channel ID、Channel secret</li>
            <li>Messaging API 分頁最下方按「Issue」產生 Channel access token（長期）</li>
            <li>LINE Official Account Manager → 回應設定：關閉「自動回應訊息」，開啟「Webhook」</li>
          </ol>
          <label className="block"><span className="text-xs text-gray-500">Channel ID</span>
            <input className="input mt-1 font-mono" inputMode="numeric" value={form.channelId} onChange={(e) => setForm({ ...form, channelId: e.target.value.trim() })} placeholder={s.own?.channelId ?? '例：2001234567'} required /></label>
          <label className="block"><span className="text-xs text-gray-500">Channel secret{s.own && '（留空沿用原本的）'}</span>
            <input className="input mt-1 font-mono" value={form.channelSecret} onChange={(e) => setForm({ ...form, channelSecret: e.target.value.trim() })} placeholder="32 碼英數字" required={!s.own} autoComplete="off" /></label>
          <label className="block"><span className="text-xs text-gray-500">Channel access token（長期）{s.own && '（留空沿用原本的）'}</span>
            <textarea className="input mt-1 font-mono text-xs min-h-[70px]" value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })} required={!s.own} autoComplete="off" /></label>
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" checked={form.setWebhook} onChange={(e) => setForm({ ...form, setWebhook: e.target.checked })} />
            儲存時自動把 Webhook URL 設定到這個官方帳號
          </label>
          {s.mode !== 'OWN' && <p className="text-xs text-amber-700">改用自己的官方帳號後，已綁定的租客需要加入新帳號並重新綁定。</p>}
          {err && <p className="text-sm text-red-500">{err}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setEdit(false); setErr(''); }} className="btn-secondary flex-1">取消</button>
            <button type="submit" disabled={busy} className="btn-primary flex-1 flex items-center justify-center gap-1.5 disabled:opacity-60">
              {busy && <RefreshCw className="w-4 h-4 animate-spin" />}驗證並儲存
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {s.mode !== 'NONE' && (
            <button onClick={runTest} disabled={busy} className="btn-secondary text-sm flex items-center gap-1.5 disabled:opacity-60">
              {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}測試連線
            </button>
          )}
          {admin && <button onClick={() => { setEdit(true); setMsg(''); setTest(null); }} className="btn-primary text-sm">{s.own ? '修改設定' : '改用自己的官方帳號'}</button>}
          {admin && s.own && <button onClick={remove} className="text-sm px-3 py-2 border border-red-100 text-red-500 rounded-xl hover:bg-red-50">改回系統預設</button>}
          {!admin && <span className="text-xs text-gray-400 self-center">只有管理員可以修改 LINE 設定</span>}
        </div>
      )}

      {msg && <p className="text-sm text-green-600 mt-3">{msg}</p>}
      {err && !edit && <p className="text-sm text-red-500 mt-3">{err}</p>}
      {test && (
        <div className="mt-4 border border-gray-100 rounded-xl divide-y divide-gray-50 text-sm">
          <Check2 ok={!!test.bot} label="Access token" detail={test.bot ? `${test.bot.displayName}（${test.bot.basicId}）` : '無效'} />
          <Check2 ok={test.webhook?.endpoint === test.webhook?.expected} label="Webhook URL" detail={test.webhook?.endpoint === test.webhook?.expected ? '正確' : `目前是 ${test.webhook?.endpoint || '（未設定）'}，應為 ${test.webhook?.expected}`} />
          <Check2 ok={!!test.webhook?.active} label="Webhook 啟用" detail={test.webhook?.active ? '已開啟' : '未開啟，請到 LINE Developers 打開「Use webhook」'} />
          <Check2 ok={!!test.webhook?.test?.success} label="LINE 實際連線測試" detail={test.webhook?.test ? `${test.webhook.test.statusCode} ${test.webhook.test.reason}` : test.webhook?.error ?? '—'} />
          {test.richMenu && (
            <div className="flex items-start gap-2 px-3 py-2">
              {test.richMenu.applied ? <CheckCircle2 className="w-4 h-4 text-green-500 mt-0.5 flex-shrink-0" /> : <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />}
              <span className="text-gray-600 w-28 flex-shrink-0">租客圖文選單</span>
              <span className="text-gray-500 flex-1">{test.richMenu.applied ? '已套用（查帳單、我已轉帳、報修、我的合約、聯絡房東、使用說明）' : test.richMenu.name ? `目前是「${test.richMenu.name}」` : '尚未套用'}</span>
              {admin && <button onClick={applyMenu} disabled={busy} className="text-xs text-brand underline whitespace-nowrap disabled:opacity-50">{test.richMenu.applied ? '重新套用' : '套用'}</button>}
            </div>
          )}
          {test.quota && <Check2 ok label="本月訊息用量" detail={`${test.quota.used.toLocaleString()}${test.quota.limit ? ` / ${test.quota.limit.toLocaleString()} 則` : ' 則（無上限）'}`} />}
        </div>
      )}
    </div>
  );
}

function Check2({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2">
      {ok ? <CheckCircle2 className="w-4 h-4 text-green-500 mt-0.5 flex-shrink-0" /> : <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />}
      <span className="text-gray-600 w-28 flex-shrink-0">{label}</span>
      <span className="text-gray-500 break-all">{detail}</span>
    </div>
  );
}
