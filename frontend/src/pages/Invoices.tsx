import { useEffect, useMemo, useState } from 'react';
import { X, Receipt, Search, Download, RefreshCw, Send, Copy, Check, Plus, Trash2, AlertTriangle, Settings2, FileText } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import { useAuth } from '../context/AuthContext';
import { isAdmin } from '../lib/permissions';

// 發票管理：對已收到的錢開發票。待開清單 → 開立（電子或補登紙本）→ 作廢／折讓 → 匯出清冊。

const NT = (n: number) => `NT$${Math.round(n).toLocaleString()}`;
const day = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' }) : '—');
const per = (y: number, m: number) => `${y}/${String(m).padStart(2, '0')}`;
const errOf = (e: any, d: string) => e?.response?.data?.error ?? d;

interface Item { name: string; qty: number; unitPrice: number; amount: number }
interface Buyer {
  type: 'PERSON' | 'COMPANY'; name: string; ubn?: string | null; email?: string | null; address?: string | null;
  carrierType?: 'PHONE' | 'CERT' | 'MEMBER' | null; carrierNum?: string | null; loveCode?: string | null;
}
interface PendingRecord { id: string; year: number; month: number; amount: number; paid: number; invoiced: number; pending: number; status: string; paidDate: string | null; late: boolean; items: Item[] }
interface Group { contractId: string; tenantId: string; tenantName: string; room: string; profile: Buyer; profileSaved: boolean; records: PendingRecord[]; total: number }
interface Allowance { id: string; allowanceNo: string | null; amount: number; reason: string; status: string; createdAt: string; voidReason: string | null }
interface Invoice {
  id: string; kind: 'ELECTRONIC' | 'PAPER'; provider: string | null; mode: 'TEST' | 'LIVE' | 'PAPER'; status: 'PENDING' | 'ISSUED' | 'FAILED' | 'VOID';
  invoiceNo: string | null; randomNum: string | null; invoiceDate: string | null; createdAt: string;
  buyerType: string; buyerName: string; buyerUbn: string | null; buyerEmail: string | null; carrierType: string | null; carrierNum: string | null; loveCode: string | null;
  salesAmount: number; taxAmount: number; items: Item[]; allowanceTotal: number; errorMsg: string | null; voidReason: string | null; sentAt: string | null;
  room: string | null; tenantName: string | null; periods: string[]; canVoid: boolean; proofUrl: string | null; allowances: Allowance[];
}
interface Config {
  provider: string; mode: 'TEST' | 'LIVE'; sellerName: string | null; sellerUbn: string | null; merchantId: string | null;
  hashKeyMasked: string | null; hashIVMasked: string | null; hasCredentials: boolean; usingPublicTestMerchant: boolean;
  testOk: boolean | null; testedAt: string | null; testMessage: string | null; autoIssue: boolean; autoSince: string | null;
}
interface ProviderOpt { key: string; label: string; testHasPublicMerchant: boolean }

const STATUS: Record<Invoice['status'], { label: string; cls: string }> = {
  ISSUED: { label: '已開立', cls: 'bg-green-50 text-green-700' },
  VOID: { label: '已作廢', cls: 'bg-gray-100 text-gray-500' },
  FAILED: { label: '開立失敗', cls: 'bg-red-50 text-red-600' },
  PENDING: { label: '處理中', cls: 'bg-amber-50 text-amber-600' },
};
const CARRIER: Record<string, string> = { PHONE: '手機條碼', CERT: '自然人憑證', MEMBER: '會員載具' };

type Tab = 'pending' | 'list' | 'settings';

export default function Invoices() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('pending');
  const [cfg, setCfg] = useState<{ providers: ProviderOpt[]; config: Config | null } | null>(null);
  const [toast, setToast] = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 4000); };
  const loadCfg = () => api.get('/einvoice-config').then((r) => setCfg(r.data)).catch(() => {});
  useEffect(() => { loadCfg(); }, []);
  const c = cfg?.config;

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-6xl">
      <div>
        <h1 className="text-xl font-bold text-gray-800">發票管理</h1>
        <p className="text-sm text-gray-500 mt-1">發票是對「收到的錢」開的：帳單記收款後會出現在待開清單。可串接電子發票平台直接開立，或補登手開的紙本發票號碼。</p>
      </div>

      <HowTo module="invoices" />

      {c && c.mode === 'TEST' && (
        <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-2.5 text-sm text-amber-700 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>目前是<b>測試模式</b>：開出來的發票{c.usingPublicTestMerchant ? '掛在平台的公開測試商號下' : '在平台的測試環境'}，不是你的統一編號、不具法律效力，也不會鎖住帳單。整條流程（開立、作廢、折讓）走過一遍沒問題，再到「設定」切成正式。</span>
        </div>
      )}
      {cfg && !c && (
        <div className="bg-warm border border-gray-100 rounded-xl px-4 py-2.5 text-sm text-gray-600">
          還沒設定電子發票平台。要開電子發票，先到「設定」填平台帳號；手開紙本發票不用設定，在待開清單勾帳單按「補登紙本」記號碼就好。
        </div>
      )}

      <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100 w-fit">
        {([['pending', '待開發票', Receipt], ['list', '發票清單', FileText], ['settings', '設定', Settings2]] as const).map(([k, label, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium ${tab === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}>
            <Icon className="w-4 h-4" />{label}
          </button>
        ))}
      </div>

      {tab === 'pending' && <PendingTab configured={!!c} mode={c?.mode ?? null} flash={flash} />}
      {tab === 'list' && <ListTab flash={flash} />}
      {tab === 'settings' && cfg && <SettingsTab data={cfg} admin={isAdmin(user)} onSaved={(d) => setCfg(d)} reload={loadCfg} flash={flash} />}

      {toast && <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg z-[60] max-w-[90vw]">{toast}</div>}
    </div>
  );
}

// ── 待開 ────────────────────────────────────────────────

function PendingTab({ configured, mode, flash }: { configured: boolean; mode: string | null; flash: (m: string) => void }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [open, setOpen] = useState<{ group: Group; ids: string[]; paper: boolean } | null>(null);
  const load = () => api.get('/einvoices/pending').then((r) => {
    setGroups(r.data.groups);
    setPicked(Object.fromEntries(r.data.groups.map((g: Group) => [g.contractId, g.records.map((x) => x.id)])));
  }).catch(() => setGroups([]));
  useEffect(() => { load(); }, []);

  if (!groups) return <div className="text-gray-400 text-sm py-10 text-center">載入中...</div>;
  if (!groups.length) return <div className="bg-white rounded-2xl border border-gray-100 py-12 text-center text-sm text-gray-400">沒有已收款、還沒開發票的帳單（發票是對收到的錢開的，先記收款）</div>;
  const total = groups.reduce((s, g) => s + g.total, 0);

  return (
    <div className="space-y-3">
      <div className="text-sm text-gray-500">共 {groups.length} 位房客、待開 {NT(total)}</div>
      {groups.map((g) => {
        const ids = picked[g.contractId] ?? [];
        const sel = g.records.filter((r) => ids.includes(r.id));
        const selTotal = sel.reduce((s, r) => s + r.pending, 0);
        const toggle = (id: string) => setPicked({ ...picked, [g.contractId]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
        return (
          <div key={g.contractId} className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="font-semibold text-gray-800">{g.room}・{g.tenantName}</div>
                <div className="text-xs text-gray-400 mt-0.5">
                  {g.profile.type === 'COMPANY' ? `公司發票・${g.profile.name}・統編 ${g.profile.ubn}` : `個人發票・${g.profile.name}`}
                  {g.profile.carrierType ? `・${CARRIER[g.profile.carrierType]}` : g.profile.loveCode ? `・捐贈 ${g.profile.loveCode}` : ''}
                  {g.profileSaved ? '' : '（尚未存買受人資料）'}
                </div>
              </div>
              <div className="flex gap-2">
                <button disabled={!sel.length} onClick={() => setOpen({ group: g, ids, paper: true })} className="btn-secondary text-sm disabled:opacity-40">補登紙本</button>
                <button disabled={!sel.length || !configured} title={configured ? '' : '先到「設定」串接電子發票平台'} onClick={() => setOpen({ group: g, ids, paper: false })} className="btn-primary text-sm disabled:opacity-40">
                  {sel.length > 1 ? '開發票（合併一張）' : '開立發票'}{sel.length ? `・${NT(selTotal)}` : ''}
                </button>
              </div>
            </div>
            <div className="mt-3 divide-y divide-gray-50 border border-gray-100 rounded-xl overflow-hidden">
              {g.records.map((r) => (
                <label key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" className="accent-brand" checked={ids.includes(r.id)} onChange={() => toggle(r.id)} />
                  <span className="w-16 font-medium text-gray-700">{per(r.year, r.month)}</span>
                  <span className="flex-1 text-xs text-gray-400 truncate">
                    {r.items.map((i) => i.name.replace(/^\d{4}\/\d{2} /, '')).join('、')}・{day(r.paidDate)} 收款
                    {r.invoiced > 0 && `・已開 ${NT(r.invoiced)}`}
                    {r.late && <span className="ml-1 text-amber-600">跨月補開</span>}
                  </span>
                  <span className="font-semibold text-gray-800">{NT(r.pending)}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
      {open && (
        <IssueModal group={open.group} ids={open.ids} paper={open.paper} mode={mode}
          onClose={() => setOpen(null)}
          onDone={(m) => { setOpen(null); flash(m); load(); }} />
      )}
    </div>
  );
}

function BuyerForm({ b, set, paper }: { b: Buyer; set: (b: Buyer) => void; paper: boolean }) {
  const carrierOrLove = b.loveCode != null ? 'LOVE' : b.carrierType ?? '';
  return (
    <div className="space-y-3">
      <div className="flex gap-1">
        {(['PERSON', 'COMPANY'] as const).map((t) => (
          <button key={t} type="button" onClick={() => set({ ...b, type: t })} className={`flex-1 text-sm py-1.5 rounded-lg ${b.type === t ? 'bg-brand text-white' : 'bg-gray-50 text-gray-500'}`}>{t === 'PERSON' ? '個人發票' : '公司發票（統編）'}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block col-span-2 sm:col-span-1"><span className="text-xs text-gray-500">{b.type === 'COMPANY' ? '發票抬頭' : '買受人名稱'}</span>
          <input className="input mt-1" value={b.name} onChange={(e) => set({ ...b, name: e.target.value })} /></label>
        {b.type === 'COMPANY' && <label className="block col-span-2 sm:col-span-1"><span className="text-xs text-gray-500">統一編號</span>
          <input className="input mt-1" inputMode="numeric" maxLength={8} placeholder="8 碼數字" value={b.ubn ?? ''} onChange={(e) => set({ ...b, ubn: e.target.value.replace(/\D/g, '') })} /></label>}
      </div>
      {!paper && (
        <>
          {b.type === 'PERSON' && (
            <label className="block"><span className="text-xs text-gray-500">載具／捐贈</span>
              <select className="input mt-1" value={carrierOrLove} onChange={(e) => {
                const v = e.target.value;
                set({ ...b, loveCode: v === 'LOVE' ? b.loveCode ?? '' : null, carrierType: v && v !== 'LOVE' ? v as Buyer['carrierType'] : null, carrierNum: v === b.carrierType ? b.carrierNum : '' });
              }}>
                <option value="">不使用載具（寄 Email 或列印證明聯）</option>
                <option value="PHONE">手機條碼</option>
                <option value="CERT">自然人憑證</option>
                <option value="MEMBER">會員載具（存在 Email）</option>
                <option value="LOVE">捐贈發票</option>
              </select>
            </label>
          )}
          {b.type === 'PERSON' && (b.carrierType === 'PHONE' || b.carrierType === 'CERT') && (
            <label className="block"><span className="text-xs text-gray-500">{b.carrierType === 'PHONE' ? '手機條碼（例：/ABC1234）' : '自然人憑證條碼（2 碼英文＋14 碼數字）'}</span>
              <input className="input mt-1 font-mono uppercase" value={b.carrierNum ?? ''} onChange={(e) => set({ ...b, carrierNum: e.target.value.toUpperCase() })} /></label>
          )}
          {b.type === 'PERSON' && b.loveCode != null && (
            <label className="block"><span className="text-xs text-gray-500">愛心碼（3-7 碼數字）</span>
              <input className="input mt-1" inputMode="numeric" value={b.loveCode} onChange={(e) => set({ ...b, loveCode: e.target.value.replace(/\D/g, '') })} /></label>
          )}
          <label className="block"><span className="text-xs text-gray-500">發票寄送 Email</span>
            <input className="input mt-1" type="email" value={b.email ?? ''} onChange={(e) => set({ ...b, email: e.target.value })} /></label>
          {(b.type === 'COMPANY' || (!b.carrierType && b.loveCode == null)) && (
            <label className="block"><span className="text-xs text-gray-500">發票寄送地址{b.type === 'COMPANY' ? '（公司發票會列印證明聯）' : '（沒填 Email 時寄紙本）'}</span>
              <input className="input mt-1" value={b.address ?? ''} onChange={(e) => set({ ...b, address: e.target.value })} /></label>
          )}
        </>
      )}
    </div>
  );
}

function IssueModal({ group, ids, paper, mode, onClose, onDone }: { group: Group; ids: string[]; paper: boolean; mode: string | null; onClose: () => void; onDone: (m: string) => void }) {
  const recs = group.records.filter((r) => ids.includes(r.id));
  const total = recs.reduce((s, r) => s + r.pending, 0);
  const [buyer, setBuyer] = useState<Buyer>({ ...group.profile });
  const [items, setItems] = useState<Item[]>(recs.flatMap((r) => r.items));
  const [saveProfile, setSaveProfile] = useState(true);
  const [send, setSend] = useState(true);
  const [paperNo, setPaperNo] = useState('');
  const [paperDate, setPaperDate] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ invoice: Invoice; send: { sent: boolean; message: string; shareText: string } | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const itemsTotal = items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unitPrice) || 0), 0);
  const late = recs.some((r) => r.late);

  function setItem(i: number, patch: Partial<Item>) {
    setItems(items.map((x, j) => (j === i ? { ...x, ...patch, amount: (Number(patch.qty ?? x.qty) || 0) * (Number(patch.unitPrice ?? x.unitPrice) || 0) } : x)));
  }

  async function submit() {
    setBusy(true); setErr('');
    const cleanBuyer = { ...buyer, loveCode: buyer.loveCode?.trim() || null };
    const body = { contractId: group.contractId, recordIds: ids, buyer: cleanBuyer, items: items.map((i) => ({ name: i.name, qty: Number(i.qty), unitPrice: Number(i.unitPrice) })) };
    try {
      if (paper) {
        await api.post('/einvoices/paper', { ...body, invoiceNo: paperNo, invoiceDate: paperDate });
        onDone('已補登紙本發票');
      } else {
        if (late && !confirm('勾選中有跨月補開的項目。發票日期會是今天，稅務上屬遲開，確定要開立？')) { setBusy(false); return; }
        const { data } = await api.post('/einvoices', { ...body, saveProfile, send });
        if (data.invoice.status === 'ISSUED') setDone(data);
        else setErr(data.invoice.errorMsg ?? '發票開立中，請稍後到發票清單按「重新查詢」');
      }
    } catch (e) { setErr(errOf(e, '開立失敗')); } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-800">{paper ? '補登紙本發票' : '開立電子發票'}</h2>
            <p className="text-xs text-gray-400 mt-0.5">{group.room}・{group.tenantName}・{recs.map((r) => per(r.year, r.month)).join('、')}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        {done ? (
          <div className="p-5 space-y-3">
            <div className="bg-green-50 text-green-700 rounded-xl p-3 text-sm">
              發票已開立：<b className="font-mono">{done.invoice.invoiceNo}</b>・{NT(done.invoice.salesAmount)}
              {done.send && <><br />{done.send.message}</>}
            </div>
            {done.send && !done.send.sent && (
              <>
                <textarea readOnly className="input text-xs h-36" value={done.send.shareText} />
                <button onClick={() => { navigator.clipboard.writeText(done.send!.shareText); setCopied(true); }} className="btn-secondary w-full text-sm flex items-center justify-center gap-1">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? '已複製' : '複製訊息'}
                </button>
              </>
            )}
            <button onClick={() => onDone(`已開立發票 ${done.invoice.invoiceNo}`)} className="btn-primary w-full">好</button>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            {paper ? (
              <>
                <p className="text-xs text-gray-500 bg-warm rounded-lg p-2.5">你手開好的紙本發票，把號碼記到這幾筆帳單上。補登後這幾筆就不會留在待開；系統不會開發票、也不會傳給房客。</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block"><span className="text-xs text-gray-500">發票號碼</span>
                    <input className="input mt-1 font-mono uppercase" placeholder="AB12345678" maxLength={10} value={paperNo} onChange={(e) => setPaperNo(e.target.value.toUpperCase())} /></label>
                  <label className="block"><span className="text-xs text-gray-500">開立日期（紙本上的日期）</span>
                    <input type="date" className="input mt-1" value={paperDate} onChange={(e) => setPaperDate(e.target.value)} /></label>
                </div>
              </>
            ) : mode === 'TEST' && (
              <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2.5">目前是測試模式：這張不具法律效力。切成正式後這幾筆會回到待開，要再開正式的。</p>
            )}
            <BuyerForm b={buyer} set={setBuyer} paper={paper} />
            <div>
              <div className="text-xs text-gray-500 mb-1">發票明細（含稅）</div>
              <div className="border border-gray-100 rounded-xl divide-y divide-gray-50">
                {items.map((it, i) => (
                  <div key={i} className="flex items-center gap-2 px-2 py-1.5">
                    <input className="input h-8 text-sm flex-1 min-w-0" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
                    <input className="input h-8 text-sm w-14 text-right" type="number" min={1} value={it.qty} onChange={(e) => setItem(i, { qty: Number(e.target.value) })} />
                    <input className="input h-8 text-sm w-24 text-right" type="number" min={1} value={it.unitPrice} onChange={(e) => setItem(i, { unitPrice: Number(e.target.value) })} />
                    <button type="button" disabled={items.length <= 1} onClick={() => setItems(items.filter((_, j) => j !== i))} className="text-gray-300 hover:text-red-500 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => setItems([...items, { name: '其他費用', qty: 1, unitPrice: 0, amount: 0 }])} className="text-xs text-brand mt-1.5 flex items-center gap-1"><Plus className="w-3.5 h-3.5" />新增明細</button>
              <div className={`flex justify-between mt-2 pt-2 border-t-2 border-gray-200 text-sm ${itemsTotal !== total ? 'text-red-600' : ''}`}>
                <span>合計（含稅）{itemsTotal !== total && `・要等於待開金額 ${NT(total)}`}</span><b className="text-lg">{NT(itemsTotal)}</b>
              </div>
            </div>
            {!paper && (
              <div className="space-y-1.5 text-sm text-gray-600">
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={saveProfile} onChange={(e) => setSaveProfile(e.target.checked)} />開立成功後把買受人資料存回租約，下次免填</label>
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={send} onChange={(e) => setSend(e.target.checked)} />開立後用 LINE 把發票資訊傳給房客（沒綁會給你一段訊息自己傳）</label>
              </div>
            )}
            {late && !paper && <p className="text-xs text-amber-600">勾選中有跨月補開的項目。發票日期會是今天，稅務上屬遲開，請確認影響。</p>}
            {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}
            <button disabled={busy || itemsTotal !== total} onClick={submit} className="btn-primary w-full disabled:opacity-50">
              {busy ? (paper ? '補登中…' : '開立中…') : paper ? '補登' : `開立發票・${NT(total)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── 清單 ────────────────────────────────────────────────

function ListTab({ flash }: { flash: (m: string) => void }) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - (now.getMonth() % 2 === 0 ? 0 : 1), 1);
  const [from, setFrom] = useState(first.toLocaleDateString('sv-SE'));
  const [to, setTo] = useState(now.toLocaleDateString('sv-SE'));
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ list: Invoice[]; summary: { count: number; sales: number; tax: number; allowance: number; failed: number } } | null>(null);
  const [open, setOpen] = useState<Invoice | null>(null);
  const params = useMemo(() => ({ from, to, status, q }), [from, to, status, q]);
  const load = () => api.get('/einvoices', { params }).then((r) => {
    setData(r.data);
    setOpen((o) => (o ? r.data.list.find((x: Invoice) => x.id === o.id) ?? null : null));
  }).catch(() => {});
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [params]);

  async function exportXlsx() {
    const r = await api.get('/einvoices/export', { params: { from, to }, responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.data);
    a.download = `發票清冊_${from}_${to}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-2xl border border-gray-100 p-3 flex flex-wrap gap-2 items-end">
        <label className="block"><span className="text-xs text-gray-500">開立日期</span>
          <div className="flex items-center gap-1 mt-1"><input type="date" className="input h-9 text-sm" value={from} onChange={(e) => setFrom(e.target.value)} />～<input type="date" className="input h-9 text-sm" value={to} onChange={(e) => setTo(e.target.value)} /></div></label>
        <label className="block"><span className="text-xs text-gray-500">狀態</span>
          <select className="input h-9 text-sm mt-1" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">全部</option><option value="ISSUED">已開立</option><option value="VOID">已作廢</option><option value="FAILED">開立失敗</option><option value="PENDING">處理中</option>
          </select></label>
        <label className="block flex-1 min-w-[180px]"><span className="text-xs text-gray-500">搜尋</span>
          <div className="relative mt-1"><Search className="w-4 h-4 text-gray-300 absolute left-2.5 top-2.5" /><input className="input h-9 text-sm pl-8" placeholder="發票號碼、買方名稱、統編" value={q} onChange={(e) => setQ(e.target.value)} /></div></label>
        <button onClick={exportXlsx} className="btn-secondary h-9 text-sm flex items-center gap-1"><Download className="w-4 h-4" />匯出清冊</button>
      </div>
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[['正式發票', `${data.summary.count} 張`], ['銷售額（含稅）', NT(data.summary.sales)], ['稅額', NT(data.summary.tax)], ['折讓', NT(data.summary.allowance)]].map(([k, v]) => (
            <div key={k} className="bg-white rounded-xl border border-gray-100 px-3 py-2"><div className="text-xs text-gray-400">{k}</div><div className="font-bold text-gray-800">{v}</div></div>
          ))}
        </div>
      )}
      {data?.summary.failed ? <p className="text-sm text-red-600">有 {data.summary.failed} 張開立失敗或處理中，點開處理。</p> : null}
      {!data ? <div className="text-gray-400 text-sm py-10 text-center">載入中...</div> : !data.list.length ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-12 text-center text-sm text-gray-400">這個條件下沒有發票</div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm min-w-[680px] [&_td]:whitespace-nowrap">
            <thead className="bg-gray-50 text-xs text-gray-500"><tr>
              <th className="text-left px-3 py-2">發票號碼</th><th className="text-left px-3 py-2">日期</th><th className="text-left px-3 py-2">買受人</th><th className="text-left px-3 py-2">房間／期別</th><th className="text-right px-3 py-2">金額</th><th className="text-left px-3 py-2">狀態</th>
            </tr></thead>
            <tbody>
              {data.list.map((i) => (
                <tr key={i.id} onClick={() => setOpen(i)} className="border-t border-gray-50 hover:bg-gray-50 cursor-pointer">
                  <td className="px-3 py-2 font-mono">{i.invoiceNo ?? '—'}{i.kind === 'PAPER' && <span className="ml-1 text-[10px] text-gray-400 font-sans">紙本</span>}{i.mode === 'TEST' && <span className="ml-1 text-[10px] text-amber-600 font-sans">測試</span>}</td>
                  <td className="px-3 py-2">{day(i.invoiceDate ?? i.createdAt)}</td>
                  <td className="px-3 py-2">{i.buyerName}{i.buyerUbn && <span className="text-xs text-gray-400 ml-1">{i.buyerUbn}</span>}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{i.room}・{i.periods.join('、')}</td>
                  <td className="px-3 py-2 text-right">{NT(i.salesAmount)}{i.allowanceTotal > 0 && <div className="text-[11px] text-gray-400">已折讓 −{NT(i.allowanceTotal)}</div>}</td>
                  <td className="px-3 py-2"><span className={`text-xs px-2 py-0.5 rounded-full ${STATUS[i.status].cls}`}>{STATUS[i.status].label}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <InvoiceModal inv={open} onClose={() => setOpen(null)} onChanged={(m) => { if (m) flash(m); load(); }} />}
    </div>
  );
}

function InvoiceModal({ inv, onClose, onChanged }: { inv: Invoice; onClose: () => void; onChanged: (m?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [allow, setAllow] = useState<{ items: Item[]; reason: string; no: string } | null>(null);
  const [share, setShare] = useState('');
  const remain = inv.salesAmount - inv.allowanceTotal;
  const isPaper = inv.kind === 'PAPER';

  async function act(fn: () => Promise<string | undefined>) {
    setBusy(true); setErr('');
    try { const m = await fn(); onChanged(m); } catch (e) { setErr(errOf(e, '操作失敗')); } finally { setBusy(false); }
  }
  const voidIt = () => act(async () => {
    const reason = prompt(isPaper ? '標註作廢的原因：' : `作廢發票 ${inv.invoiceNo}（無法復原，也無法用同一組資料重開）。\n作廢原因（會送到財政部，必填）：`, '');
    if (!reason) return undefined;
    await api.post(`/einvoices/${inv.id}/void`, { reason });
    return isPaper ? '已標註作廢' : '發票已作廢，這幾筆帳單回到待開';
  });
  const voidAllow = (a: Allowance) => act(async () => {
    const reason = prompt(`作廢折讓 ${a.allowanceNo ?? ''}（${NT(a.amount)}）\n作廢原因：`, '');
    if (!reason) return undefined;
    await api.post(`/einvoices/allowances/${a.id}/void`, { reason });
    return '折讓已作廢';
  });
  const allowTotal = allow ? allow.items.reduce((s, i) => s + (Number(i.unitPrice) || 0) * (Number(i.qty) || 0), 0) : 0;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-gray-800 font-mono">{inv.invoiceNo ?? '尚未取得發票號碼'}</h2>
            <p className="text-xs text-gray-400 mt-0.5">{isPaper ? '紙本發票' : `電子發票${inv.mode === 'TEST' ? '（測試）' : ''}`}・{day(inv.invoiceDate ?? inv.createdAt)}・<span className={`px-1.5 rounded ${STATUS[inv.status].cls}`}>{STATUS[inv.status].label}</span></p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-4 text-sm">
          {inv.status === 'FAILED' && <p className="text-red-600 bg-red-50 rounded-lg p-2.5">發票開立失敗：{inv.errorMsg}</p>}
          {inv.status === 'PENDING' && <p className="text-amber-700 bg-amber-50 rounded-lg p-2.5">發票結果確認中{inv.errorMsg ? `（${inv.errorMsg}）` : ''}。請按「重新查詢」確認平台有沒有開出去。</p>}
          {inv.status === 'VOID' && inv.voidReason && <p className="text-gray-500 bg-gray-50 rounded-lg p-2.5">作廢原因：{inv.voidReason}</p>}
          <table className="w-full [&_td]:py-1 [&_td:first-child]:text-gray-500 [&_td:first-child]:w-24">
            <tbody>
              <tr><td>買受人</td><td>{inv.buyerName}{inv.buyerUbn && `（統編 ${inv.buyerUbn}）`}</td></tr>
              <tr><td>房間</td><td>{inv.room}・{inv.periods.join('、')}</td></tr>
              {!isPaper && <tr><td>載具</td><td>{inv.loveCode ? `捐贈 ${inv.loveCode}` : inv.carrierType ? `${CARRIER[inv.carrierType]} ${inv.carrierNum ?? ''}` : '無載具'}{inv.buyerEmail && `・${inv.buyerEmail}`}</td></tr>}
              {inv.randomNum && <tr><td>隨機碼</td><td className="font-mono">{inv.randomNum}</td></tr>}
              {inv.sentAt && <tr><td>傳給房客</td><td>{new Date(inv.sentAt).toLocaleString('zh-TW')}</td></tr>}
            </tbody>
          </table>
          <div className="border border-gray-100 rounded-xl overflow-hidden">
            {inv.items.map((it, i) => <div key={i} className="flex justify-between px-3 py-1.5 border-b border-gray-50 last:border-0"><span>{it.name}{it.qty > 1 && ` ×${it.qty}`}</span><span>{NT(it.amount)}</span></div>)}
            <div className="flex justify-between px-3 py-2 bg-gray-50 font-semibold"><span>合計（含稅，稅額 {NT(inv.taxAmount)}）</span><span>{NT(inv.salesAmount)}</span></div>
          </div>
          {inv.allowances.length > 0 && (
            <div>
              <div className="text-xs text-gray-500 mb-1">折讓（剩餘可折讓 {NT(remain)}）</div>
              {inv.allowances.map((a) => (
                <div key={a.id} className="flex items-center justify-between border border-gray-100 rounded-lg px-3 py-1.5 mb-1">
                  <div><span className={a.status === 'VOID' ? 'line-through text-gray-400' : ''}>{a.allowanceNo ?? '紙本折讓'}・{NT(a.amount)}</span><span className="text-xs text-gray-400 ml-1">{a.reason}・{day(a.createdAt)}</span></div>
                  {a.status === 'ISSUED' && inv.status === 'ISSUED' && <button disabled={busy} onClick={() => voidAllow(a)} className="text-xs text-red-500">{isPaper ? '標註作廢' : '作廢折讓'}</button>}
                </div>
              ))}
            </div>
          )}

          {allow && (
            <div className="border border-brand/30 rounded-xl p-3 space-y-2">
              <div className="font-medium text-gray-700">{isPaper ? '標註折讓' : '開立折讓'}（可折讓上限 {NT(remain)}）</div>
              {allow.items.map((it, i) => (
                <div key={i} className="flex gap-2">
                  <input className="input h-8 text-sm flex-1" value={it.name} onChange={(e) => setAllow({ ...allow, items: allow.items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                  <input className="input h-8 text-sm w-28 text-right" type="number" min={1} value={it.unitPrice || ''} placeholder="金額（含稅）" onChange={(e) => setAllow({ ...allow, items: allow.items.map((x, j) => (j === i ? { ...x, unitPrice: Number(e.target.value), amount: Number(e.target.value) } : x)) })} />
                </div>
              ))}
              <input className="input h-8 text-sm" placeholder="折讓原因（必填），例：重複扣款" value={allow.reason} onChange={(e) => setAllow({ ...allow, reason: e.target.value })} />
              {isPaper && <input className="input h-8 text-sm" placeholder="折讓證明單號（選填）" value={allow.no} onChange={(e) => setAllow({ ...allow, no: e.target.value })} />}
              <div className="flex gap-2">
                <button onClick={() => setAllow(null)} className="btn-secondary flex-1 text-sm">取消</button>
                <button disabled={busy || !allow.reason.trim() || allowTotal <= 0 || allowTotal > remain} className="btn-primary flex-1 text-sm disabled:opacity-50"
                  onClick={() => act(async () => {
                    await api.post(`/einvoices/${inv.id}/allowances`, { reason: allow.reason, allowanceNo: allow.no, items: allow.items.map((i) => ({ name: i.name, qty: 1, unitPrice: Number(i.unitPrice) })) });
                    setAllow(null);
                    return `已開立折讓 ${NT(allowTotal)}`;
                  })}>
                  確定折讓・{NT(allowTotal)}
                </button>
              </div>
            </div>
          )}

          {share && <textarea readOnly className="input text-xs h-32" value={share} />}
          {err && <p className="text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}

          <div className="flex flex-wrap gap-2">
            {inv.status === 'ISSUED' && !allow && remain > 0 && <button disabled={busy} onClick={() => setAllow({ items: [{ name: '折讓', qty: 1, unitPrice: 0, amount: 0 }], reason: '', no: '' })} className="btn-secondary text-sm">{isPaper ? '標註折讓' : '開立折讓'}</button>}
            {inv.status === 'ISSUED' && inv.canVoid && <button disabled={busy} onClick={voidIt} className="btn-danger text-sm">{isPaper ? '標註作廢' : '作廢發票'}</button>}
            {inv.status === 'ISSUED' && !inv.canVoid && <span className="text-xs text-gray-400 self-center">跨期（開立當期已結束）的發票不能作廢，只能開折讓。</span>}
            {inv.status === 'ISSUED' && !isPaper && <button disabled={busy} onClick={() => act(async () => {
              const { data } = await api.post(`/einvoices/${inv.id}/send`);
              if (!data.sent) setShare(data.shareText);
              return data.message;
            })} className="btn-secondary text-sm flex items-center gap-1"><Send className="w-4 h-4" />傳給房客</button>}
            {inv.proofUrl && !isPaper && <a href={inv.proofUrl} target="_blank" rel="noreferrer" className="btn-secondary text-sm">發票明細頁</a>}
            {(inv.status === 'PENDING' || inv.status === 'FAILED') && <button disabled={busy} onClick={() => act(async () => { const { data } = await api.post(`/einvoices/${inv.id}/refresh`); return data.status === 'ISSUED' ? `平台上已開出：${data.invoiceNo}` : '平台查無這張發票'; })} className="btn-secondary text-sm flex items-center gap-1"><RefreshCw className="w-4 h-4" />重新查詢</button>}
            {inv.status === 'FAILED' && <button disabled={busy} onClick={() => act(async () => {
              if (!confirm('重試前會先查平台確認沒有已經開出去，避免開出兩張。確定要重試嗎？')) return undefined;
              const { data } = await api.post(`/einvoices/${inv.id}/retry`);
              return data.status === 'ISSUED' ? `已開立 ${data.invoiceNo}` : `仍然失敗：${data.errorMsg ?? ''}`;
            })} className="btn-primary text-sm">重試</button>}
            {(inv.status === 'FAILED' || (inv.status === 'PENDING' && inv.mode === 'TEST')) && <button disabled={busy} onClick={() => act(async () => {
              if (!confirm('忽略這筆發票？涵蓋的帳單會回到待開。')) return undefined;
              await api.delete(`/einvoices/${inv.id}`);
              onClose();
              return '已忽略，帳單回到待開';
            })} className="text-sm text-gray-400 hover:text-red-500 px-2">忽略這筆發票</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── 設定 ────────────────────────────────────────────────

function SettingsTab({ data, admin, onSaved, reload, flash }: { data: { providers: ProviderOpt[]; config: Config | null }; admin: boolean; onSaved: (d: { providers: ProviderOpt[]; config: Config | null }) => void; reload: () => void; flash: (m: string) => void }) {
  const c = data.config;
  const [f, setF] = useState({ provider: c?.provider ?? '', sellerName: c?.sellerName ?? '', sellerUbn: c?.sellerUbn ?? '', merchantId: c?.merchantId ?? '', hashKey: '', hashIV: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const prov = data.providers.find((p) => p.key === f.provider);

  async function run(fn: () => Promise<string>) {
    setBusy(true); setErr('');
    try { flash(await fn()); } catch (e) { setErr(errOf(e, '儲存失敗')); } finally { setBusy(false); }
  }

  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
        <h2 className="font-semibold text-gray-800">開給房客的電子發票</h2>
        {!admin && <p className="text-xs text-gray-500 bg-warm rounded-lg p-2.5">電子發票平台設定只有管理員可以修改。你可以查看目前設定，但改不了。</p>}
        <label className="block"><span className="text-xs text-gray-500">1. 選擇電子發票平台</span>
          <select disabled={!admin} className="input mt-1" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>
            <option value="">請選擇平台</option>
            {data.providers.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select></label>
        {f.provider && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="text-xs text-gray-500">營業人名稱</span><input disabled={!admin} className="input mt-1" value={f.sellerName} onChange={(e) => setF({ ...f, sellerName: e.target.value })} /></label>
              <label className="block"><span className="text-xs text-gray-500">統一編號</span><input disabled={!admin} className="input mt-1" maxLength={8} placeholder="8 碼數字" value={f.sellerUbn} onChange={(e) => setF({ ...f, sellerUbn: e.target.value.replace(/\D/g, '') })} /></label>
            </div>
            <div className="text-xs text-gray-500">2. 填入平台提供的帳號資訊{prov?.testHasPublicMerchant && '（只想先試用可以留白，測試模式會用綠界公開的測試商號）'}</div>
            <label className="block"><span className="text-xs text-gray-500">商店代號 MerchantID</span><input disabled={!admin} className="input mt-1 font-mono" value={f.merchantId} onChange={(e) => setF({ ...f, merchantId: e.target.value.trim() })} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="text-xs text-gray-500">HashKey</span><input disabled={!admin} className="input mt-1 font-mono" placeholder={c?.hashKeyMasked ? `已設定 ${c.hashKeyMasked}，留白表示不變更` : ''} value={f.hashKey} onChange={(e) => setF({ ...f, hashKey: e.target.value.trim() })} /></label>
              <label className="block"><span className="text-xs text-gray-500">HashIV</span><input disabled={!admin} className="input mt-1 font-mono" placeholder={c?.hashIVMasked ? `已設定 ${c.hashIVMasked}，留白表示不變更` : ''} value={f.hashIV} onChange={(e) => setF({ ...f, hashIV: e.target.value.trim() })} /></label>
            </div>
            <p className="text-xs text-gray-400">金鑰加密保存，儲存後不會再顯示明文。{f.provider === 'EZPAY' && '平台後台的字軌要設為「自動配號」。'}</p>
            {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}
            {admin && (
              <div className="flex gap-2">
                <button disabled={busy} className="btn-primary flex-1" onClick={() => run(async () => {
                  const { data: d } = await api.put('/einvoice-config', f);
                  onSaved(d); setF({ ...f, hashKey: '', hashIV: '' });
                  return '已儲存，請按「測試連線」確認設定正確';
                })}>儲存</button>
                <button disabled={busy || !c} className="btn-secondary flex-1" onClick={() => run(async () => {
                  const { data: d } = await api.post('/einvoice-config/test');
                  reload();
                  if (!d.ok) throw { response: { data: { error: d.message } } };
                  return d.message;
                })}>{busy ? '測試中…' : '測試連線'}</button>
              </div>
            )}
            {c && <p className="text-xs text-gray-500">狀態：{c.testOk === true ? <span className="text-green-600">已完成設定（{c.testMessage}）</span> : c.testOk === false ? <span className="text-red-600">連線失敗：{c.testMessage}</span> : '尚未測試連線'}</p>}
          </>
        )}
      </div>

      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
          <h2 className="font-semibold text-gray-800">開立模式</h2>
          <div className="flex gap-1">
            {(['TEST', 'LIVE'] as const).map((m) => (
              <button key={m} disabled={!admin || !c || busy || c.mode === m} onClick={() => run(async () => {
                if (m === 'LIVE' && !confirm('切成正式之後，用你自己的統一編號開立，發票具法律效力，對應的帳單會被鎖住不能再改金額。\n測試開過的帳單會回到待開，要再開正式的。確定切換？')) return '已取消';
                const { data: d } = await api.post('/einvoice-config/mode', { mode: m });
                onSaved(d);
                return m === 'LIVE' ? '已切換為正式模式' : '已切換為測試模式';
              })} className={`flex-1 text-sm py-2 rounded-xl ${c?.mode === m ? (m === 'LIVE' ? 'bg-green-600 text-white' : 'bg-amber-500 text-white') : 'bg-gray-50 text-gray-500'} disabled:cursor-default`}>{m === 'TEST' ? '測試' : '正式'}</button>
            ))}
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">測試模式用的是發票平台的測試環境，開出來的不是你的發票，也不會鎖住帳單。切成正式之後，用你自己的統一編號開立，發票具法律效力，對應的帳單會被鎖住不能再改金額（要改請作廢或折讓）。</p>
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-800">收款後自動開立</h2>
            <button disabled={!admin || !c || busy} onClick={() => run(async () => {
              const { data: d } = await api.post('/einvoice-config/auto', { on: !c?.autoIssue });
              onSaved(d);
              return d.config.autoIssue ? '已開啟自動開立' : '已關閉自動開立';
            })} className={`w-11 h-6 rounded-full relative transition-colors ${c?.autoIssue ? 'bg-brand' : 'bg-gray-200'} disabled:opacity-50`}>
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${c?.autoIssue ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">帳單繳清後，系統每 15 分鐘自動開一張發票並用 LINE 傳給房客。只處理<b>已存買受人資料</b>的租約（第一次請手動開，勾「存回租約」），也只處理開啟之後才繳清的帳單，不會補開舊帳。需要先測試連線成功。</p>
          {c?.autoIssue && c.autoSince && <p className="text-xs text-gray-400">自 {new Date(c.autoSince).toLocaleString('zh-TW')} 起繳清的帳單</p>}
        </div>
      </div>
    </div>
  );
}
