import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Send, Paperclip, X, MessageCircle, CheckCircle2, AlertCircle, Upload, RefreshCw, Copy } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import SearchBox, { matches } from '../components/SearchBox';
import { PFile, FileThumb, isImage, uploadFiles, CATEGORY_LABEL } from '../components/PropertyFiles';

// 訊息中心：從系統用 LINE 傳訊息、照片、文件給指定租客（單一、整棟、整間房或全部）。

interface Recipient {
  id: string;
  name: string;
  phone: string;
  lineBound: boolean;
  active: boolean;
  propertyId: string | null;
  propertyName: string | null;
  unitId: string | null;
  unitNumber: string | null;
}
interface Batch {
  batchId: string;
  direction: 'IN' | 'OUT';
  unread: boolean;
  createdAt: string;
  text: string;
  attachments: { id: string; name: string; path: string; mime: string }[];
  recipients: { tenantId: string; name: string; sent: boolean; text: string }[];
}
interface SendResult { total: number; sent: number; notSent: { tenantId: string; name: string; room: string | null }[] }

const TEMPLATES: [string, string][] = [
  ['停水停電', '{{姓名}} 您好，\n\n因 ＿＿ 施工，＿月＿日（＿）＿:＿～＿:＿ 將暫停供水／供電，請提前儲水並關閉電器。造成不便敬請見諒。'],
  ['消防／設備檢查', '{{姓名}} 您好，\n\n＿月＿日（＿）＿:＿ 將進行消防安全設備檢查，屆時需進入 {{房號}}，約 10 分鐘。若時間不方便請回覆，謝謝配合！'],
  ['清潔／消毒', '{{姓名}} 您好，\n\n本週＿將進行公共區域清潔消毒，請勿在走道放置物品，謝謝！'],
  ['繳租提醒', '{{姓名}} 您好，\n\n提醒您本月租金將於＿日到期，傳「帳單」可查詢應繳金額與匯款帳號，轉帳後傳「已轉帳 金額 末五碼」即可回報，謝謝！'],
  ['公告', '各位住戶好，\n\n'],
  ['屋況照片', '{{姓名}} 您好，\n\n附上 {{房號}} 的屋況照片，請您確認，有問題隨時回覆。'],
];

export default function Messages() {
  const [params, setParams] = useSearchParams();
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [property, setProperty] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [text, setText] = useState('');
  const [attached, setAttached] = useState<PFile[]>([]);
  const [picker, setPicker] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [err, setErr] = useState('');
  const [history, setHistory] = useState<Batch[]>([]);
  const [tab, setTab] = useState<'compose' | 'history'>('compose');
  const textRef = useRef<HTMLTextAreaElement>(null);

  async function loadHistory() {
    const { data } = await api.get('/messages');
    setHistory(data);
  }
  const unread = history.filter((b) => b.unread).length;
  async function openHistory() {
    setTab('history');
    if (unread) {
      await api.post('/messages/read', {});
      window.dispatchEvent(new Event('messages-read'));
    }
  }
  function replyTo(tenantId: string) {
    setSelected([tenantId]);
    setProperty('');
    setTab('compose');
    setTimeout(() => textRef.current?.focus(), 50);
  }

  useEffect(() => {
    (async () => {
      const { data } = await api.get('/messages/recipients');
      setRecipients(data);
      // 從房務檔案、租客頁帶進來的參數
      const tenant = params.get('tenant');
      const prop = params.get('property');
      const unit = params.get('unit');
      const fileIds = (params.get('files') ?? '').split(',').filter(Boolean);
      if (tenant) setSelected([tenant]);
      else if (unit) setSelected(data.filter((r: Recipient) => r.unitId === unit).map((r: Recipient) => r.id));
      else if (prop) { setProperty(prop); setSelected(data.filter((r: Recipient) => r.propertyId === prop).map((r: Recipient) => r.id)); }
      if (fileIds.length) {
        const { data: files } = await api.get('/property-files', { params: prop ? { propertyId: prop } : {} });
        setAttached(fileIds.map((id) => files.find((f: PFile) => f.id === id)).filter(Boolean));
        if (!tenant && !unit && !prop) setText('');
      }
      if (params.toString()) setParams({}, { replace: true });
    })();
    loadHistory();
  }, []);

  const properties = useMemo(() => {
    const m = new Map<string, string>();
    recipients.forEach((r) => r.propertyId && m.set(r.propertyId, r.propertyName!));
    return [...m.entries()];
  }, [recipients]);

  const shown = recipients.filter((r) =>
    (!onlyActive || r.active) && (!property || r.propertyId === property) && matches(search, r.name, r.phone, r.unitNumber ?? '', r.propertyName ?? ''));
  const chosen = recipients.filter((r) => selected.includes(r.id));
  const unbound = chosen.filter((r) => !r.lineBound);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allShown = shown.length > 0 && shown.every((r) => selected.includes(r.id));
  const toggleAll = () => setSelected((s) => (allShown ? s.filter((id) => !shown.some((r) => r.id === id)) : [...new Set([...s, ...shown.map((r) => r.id)])]));

  function insert(token: string) {
    const el = textRef.current;
    if (!el) { setText((t) => t + token); return; }
    const { selectionStart: a, selectionEnd: b } = el;
    setText((t) => t.slice(0, a) + token + t.slice(b));
    setTimeout(() => { el.focus(); el.selectionStart = el.selectionEnd = a + token.length; }, 0);
  }

  async function send() {
    setErr('');
    if (!selected.length) { setErr('請先勾選收件人'); return; }
    if (!text.trim() && !attached.length) { setErr('請輸入訊息內容或附上檔案'); return; }
    const noLine = unbound.length;
    if (!confirm(`傳給 ${selected.length} 位租客？${noLine ? `\n其中 ${noLine} 位還沒綁定 LINE，不會收到（會列出來讓您另外通知）。` : ''}`)) return;
    setSending(true);
    try {
      const { data } = await api.post('/messages', { tenantIds: selected, text, fileIds: attached.map((f) => f.id) });
      setResult(data);
      setText('');
      setAttached([]);
      loadHistory();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '發送失敗');
    } finally {
      setSending(false);
    }
  }

  const sample = chosen[0];
  const preview = text
    .replace(/\{\{\s*姓名\s*\}\}/g, sample?.name ?? '王小明')
    .replace(/\{\{\s*房號\s*\}\}/g, sample ? `${sample.propertyName ?? ''} ${sample.unitNumber ?? ''}`.trim() : '幸福公寓 301');
  const lineImages = attached.filter((f) => f.mime === 'image/jpeg' || f.mime === 'image/png').slice(0, 4);
  const linkFiles = attached.filter((f) => !lineImages.includes(f));

  return (
    <div className="p-4 md:p-8 max-w-6xl">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><MessageCircle className="w-6 h-6 text-brand" />訊息中心</h1>
        <p className="text-sm text-gray-400 mt-1">用 LINE 傳訊息、照片、文件給指定的租客；租客也可以在 LINE 傳「帳單」查帳、傳「已轉帳」回報匯款</p>
      </div>
      <HowTo module="messages" />

      <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100 w-fit mb-4">
        {([['compose', '發訊息'], ['history', '訊息紀錄']] as const).map(([k, l]) => (
          <button key={k} onClick={() => (k === 'history' ? openHistory() : setTab(k))} className={`text-sm px-4 py-1.5 rounded-lg flex items-center gap-1.5 ${tab === k ? 'bg-brand text-white' : 'text-gray-500'}`}>
            {l}
            {k === 'history' && unread > 0 && <span className="text-[10px] bg-red-500 text-white rounded-full px-1.5 leading-4">{unread}</span>}
          </button>
        ))}
      </div>

      {tab === 'history' ? (
        <History batches={history} onReply={replyTo} />
      ) : (
        <div className="grid lg:grid-cols-5 gap-4">
          {/* 收件人 */}
          <div className="lg:col-span-2 card !p-0 flex flex-col max-h-[75vh]">
            <div className="p-4 border-b border-gray-100 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gray-700 text-sm">收件人</span>
                <span className="text-xs text-brand font-medium">已選 {selected.length} 位</span>
              </div>
              <SearchBox value={search} onChange={setSearch} placeholder="姓名、電話、房號" />
              <div className="flex items-center gap-2">
                <select className="text-xs border border-gray-200 rounded-lg px-2 py-1 flex-1" value={property} onChange={(e) => setProperty(e.target.value)}>
                  <option value="">全部物件</option>
                  {properties.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                </select>
                <label className="text-xs text-gray-500 flex items-center gap-1"><input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />只看在租中</label>
              </div>
              <button onClick={toggleAll} className="text-xs text-brand">{allShown ? '取消全選' : `全選這 ${shown.length} 位`}</button>
            </div>
            <div className="overflow-y-auto divide-y divide-gray-50 flex-1">
              {shown.length === 0 && <div className="text-sm text-gray-400 text-center py-8">沒有符合的租客</div>}
              {shown.map((r) => (
                <label key={r.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-warm/50 cursor-pointer">
                  <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-700">{r.name}</div>
                    <div className="text-xs text-gray-400 truncate">{r.active ? `${r.propertyName} ${r.unitNumber}` : '目前沒有租約'}・{r.phone}</div>
                  </div>
                  {r.lineBound
                    ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-50 text-green-600">LINE</span>
                    : <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-400">未綁定</span>}
                </label>
              ))}
            </div>
          </div>

          {/* 內容 */}
          <div className="lg:col-span-3 space-y-4">
            <div className="card space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <span className="text-xs text-gray-400 mr-1 self-center">範本</span>
                {TEMPLATES.map(([k, v]) => (
                  <button key={k} type="button" onClick={() => setText(v)} className="text-xs px-2.5 py-1 rounded-full border border-gray-200 text-gray-600 hover:border-brand hover:text-brand">{k}</button>
                ))}
              </div>
              <textarea ref={textRef} className="input min-h-[160px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="輸入要傳給租客的訊息..." maxLength={4000} />
              <div className="flex items-center gap-2 text-xs text-gray-400">
                插入：
                <button type="button" onClick={() => insert('{{姓名}}')} className="px-2 py-0.5 rounded bg-warm text-gray-600">{'{{姓名}}'}</button>
                <button type="button" onClick={() => insert('{{房號}}')} className="px-2 py-0.5 rounded bg-warm text-gray-600">{'{{房號}}'}</button>
                <span>會自動換成每位租客的資料</span>
                <span className="ml-auto">{text.length}/4000</span>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-500">附件（{attached.length}/10）</span>
                  <button type="button" onClick={() => setPicker(true)} className="text-xs text-brand flex items-center gap-1"><Paperclip className="w-3.5 h-3.5" />從房務檔案選擇／上傳</button>
                </div>
                {attached.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {attached.map((f) => (
                      <div key={f.id} className="relative w-20">
                        <FileThumb f={f} className="w-20 h-20 rounded-lg border border-gray-100" />
                        <div className="text-[10px] text-gray-500 truncate mt-0.5">{f.name}</div>
                        <button onClick={() => setAttached((a) => a.filter((x) => x.id !== f.id))} className="absolute -top-1.5 -right-1.5 bg-white rounded-full shadow p-0.5"><X className="w-3 h-3 text-gray-500" /></button>
                      </div>
                    ))}
                  </div>
                )}
                {attached.length > 0 && (
                  <p className="text-[11px] text-gray-400 mt-1">
                    {lineImages.length > 0 && `${lineImages.length} 張照片會直接顯示在 LINE；`}
                    {linkFiles.length > 0 && `${linkFiles.length} 個檔案會附上下載連結。`}
                  </p>
                )}
              </div>

              {err && <p className="text-sm text-red-500">{err}</p>}
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-gray-400">
                  {unbound.length > 0 ? <span className="text-amber-600">{unbound.length} 位未綁 LINE 收不到</span> : selected.length ? '全部都已綁定 LINE' : ''}
                </span>
                <button onClick={send} disabled={sending} className="btn-primary flex items-center gap-1.5 disabled:opacity-60">
                  {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  用 LINE 傳給 {selected.length} 位
                </button>
              </div>
            </div>

            {(text || attached.length > 0) && (
              <div className="card">
                <div className="text-xs text-gray-400 mb-2">預覽（{sample ? sample.name : '範例租客'}看到的樣子）</div>
                <div className="bg-[#8cabd8]/30 rounded-xl p-3 space-y-2">
                  {(preview || linkFiles.length > 0) && (
                    <div className="bg-white rounded-2xl rounded-tl-sm px-3 py-2 text-sm text-gray-700 whitespace-pre-wrap max-w-[85%]">
                      {preview}
                      {linkFiles.length > 0 && `${preview ? '\n\n' : ''}📎 附件：\n${linkFiles.map((f) => `${f.name}\nhttps://…`).join('\n')}`}
                    </div>
                  )}
                  {lineImages.map((f) => <img key={f.id} src={f.url} alt="" className="max-w-[60%] rounded-xl" />)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {picker && (
        <FilePicker
          initialProperty={property || chosen.find((r) => r.propertyId)?.propertyId || properties[0]?.[0] || ''}
          initialUnit={chosen.length === 1 ? chosen[0].unitId : null}
          selected={attached.map((f) => f.id)}
          onClose={() => setPicker(false)}
          onDone={(files) => { setAttached(files.slice(0, 10)); setPicker(false); }}
        />
      )}
      {result && <ResultModal result={result} text={text} onClose={() => setResult(null)} />}
    </div>
  );
}

function ResultModal({ result, onClose }: { result: SendResult; text: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-6 h-6 text-green-500" />
          <h3 className="font-bold text-gray-800">已傳送 {result.sent}／{result.total} 位</h3>
        </div>
        {result.notSent.length > 0 && (
          <div className="bg-amber-50 rounded-xl p-3 text-sm">
            <div className="flex items-center gap-1.5 text-amber-700 font-medium mb-1"><AlertCircle className="w-4 h-4" />以下租客沒收到（未綁定 LINE 或已封鎖官方帳號）</div>
            <ul className="text-amber-800 text-xs space-y-0.5">
              {result.notSent.map((r) => <li key={r.tenantId}>{r.name}{r.room ? `（${r.room}）` : ''}</li>)}
            </ul>
            <button onClick={() => { navigator.clipboard.writeText(result.notSent.map((r) => r.name).join('、')); setCopied(true); }} className="text-xs text-amber-700 mt-2 flex items-center gap-1">
              <Copy className="w-3 h-3" />{copied ? '已複製名單' : '複製名單'}
            </button>
            <p className="text-xs text-amber-600 mt-1">可到「租客」頁產生綁定碼請他們加入 LINE 官方帳號。</p>
          </div>
        )}
        <button onClick={onClose} className="btn-primary w-full">好</button>
      </div>
    </div>
  );
}

function History({ batches, onReply }: { batches: Batch[]; onReply: (tenantId: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'' | 'IN' | 'OUT'>('');
  if (!batches.length) return <div className="card text-center text-sm text-gray-400 py-10">還沒有訊息紀錄</div>;
  const shown = batches.filter((b) => !filter || b.direction === filter);
  return (
    <div className="space-y-2">
      <div className="flex gap-1 bg-white rounded-lg p-0.5 border border-gray-100 w-fit">
        {([['', '全部'], ['IN', '租客回覆'], ['OUT', '已發送']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`text-xs px-3 py-1 rounded-md ${filter === k ? 'bg-warm text-brand font-medium' : 'text-gray-500'}`}>{l}</button>
        ))}
      </div>
      {shown.map((b) => {
        if (b.direction === 'IN') {
          const r = b.recipients[0];
          const img = b.attachments[0];
          return (
            <div key={b.batchId} className={`card !py-3 border-l-4 ${b.unread ? 'border-l-red-400' : 'border-l-[#06C755]'}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-gray-700">💬 {r?.name} 在 LINE 回覆{b.unread && <span className="ml-2 text-[10px] bg-red-500 text-white rounded-full px-1.5">新</span>}</span>
                <span className="text-xs text-gray-400">{new Date(b.createdAt).toLocaleString('zh-TW', { hour12: false })}</span>
              </div>
              <div className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{b.text}</div>
              {img && <a href={`/api${img.path}`} target="_blank" rel="noreferrer"><img src={`/api${img.path}`} alt="" className="mt-2 max-h-40 rounded-lg border border-gray-100" /></a>}
              {r && <button onClick={() => onReply(r.tenantId)} className="mt-2 text-xs text-brand flex items-center gap-1"><Send className="w-3 h-3" />回覆 {r.name}</button>}
            </div>
          );
        }
        const sent = b.recipients.filter((r) => r.sent).length;
        return (
          <div key={b.batchId} className="card !py-3">
            <button className="w-full text-left" onClick={() => setOpen(open === b.batchId ? null : b.batchId)}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-gray-400">{new Date(b.createdAt).toLocaleString('zh-TW', { hour12: false })}</span>
                <span className={`text-xs ${sent === b.recipients.length ? 'text-green-600' : 'text-amber-600'}`}>送達 {sent}／{b.recipients.length}</span>
              </div>
              <div className="text-sm text-gray-700 mt-1 line-clamp-2 whitespace-pre-wrap">{b.text || '（只有附件）'}</div>
              <div className="text-xs text-gray-400 mt-1 truncate">
                {b.recipients.slice(0, 6).map((r) => r.name).join('、')}{b.recipients.length > 6 ? ` 等 ${b.recipients.length} 位` : ''}
                {b.attachments.length > 0 && `・📎 ${b.attachments.length} 個附件`}
              </div>
            </button>
            {open === b.batchId && (
              <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
                <pre className="text-sm text-gray-600 whitespace-pre-wrap font-sans">{b.recipients[0]?.text ?? b.text}</pre>
                {b.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {b.attachments.map((a) => (
                      <a key={a.id} href={`/api${a.path}`} target="_blank" rel="noreferrer" className="text-xs text-brand underline">{a.name}</a>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {b.recipients.map((r) => (
                    <span key={r.tenantId} className={`text-xs px-2 py-0.5 rounded-full ${r.sent ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{r.name}{r.sent ? '' : '（未送達）'}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function FilePicker({ initialProperty, initialUnit, selected, onClose, onDone }: {
  initialProperty: string; initialUnit: string | null; selected: string[]; onClose: () => void; onDone: (files: PFile[]) => void;
}) {
  const [props, setProps] = useState<{ id: string; name: string; units: { id: string; unitNumber: string }[] }[]>([]);
  const [prop, setProp] = useState(initialProperty);
  const [files, setFiles] = useState<PFile[]>([]);
  const [all, setAll] = useState<Record<string, PFile>>({});
  const [sel, setSel] = useState<string[]>(selected);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get('/properties').then((r) => { setProps(r.data); if (!prop && r.data[0]) setProp(r.data[0].id); });
    api.get('/property-files').then((r) => setAll(Object.fromEntries(r.data.map((f: PFile) => [f.id, f]))));
  }, []);
  useEffect(() => {
    if (!prop) return;
    api.get('/property-files', { params: { propertyId: prop } }).then((r) => {
      setFiles(r.data);
      setAll((a) => ({ ...a, ...Object.fromEntries(r.data.map((f: PFile) => [f.id, f])) }));
    });
  }, [prop]);

  async function upload(list: FileList | null) {
    if (!list?.length || !prop) return;
    setBusy(true);
    setErr('');
    const unit = props.find((p) => p.id === prop)?.units.some((u) => u.id === initialUnit) ? initialUnit : null;
    const r = await uploadFiles(list, prop, unit);
    setBusy(false);
    if (ref.current) ref.current.value = '';
    if (r.errors.length) setErr(r.errors.join('\n'));
    setFiles((f) => [...r.ok, ...f]);
    setAll((a) => ({ ...a, ...Object.fromEntries(r.ok.map((f) => [f.id, f])) }));
    setSel((s) => [...s, ...r.ok.map((f) => f.id)]);
  }

  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-bold text-gray-800">選擇附件</h2>
          <button onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-5 pt-4 flex items-center gap-2">
          <select className="text-sm border border-gray-200 rounded-lg px-2 py-1.5" value={prop} onChange={(e) => setProp(e.target.value)}>
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button onClick={() => ref.current?.click()} disabled={busy || !prop} className="ml-auto btn-secondary text-sm flex items-center gap-1.5 disabled:opacity-60">
            {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}上傳新檔案
          </button>
          <input ref={ref} type="file" multiple hidden accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" onChange={(e) => upload(e.target.files)} />
        </div>
        {err && <pre className="mx-5 mt-2 text-xs text-red-500 whitespace-pre-wrap font-sans">{err}</pre>}
        <div className="p-5 overflow-y-auto flex-1">
          {files.length === 0 ? (
            <div className="text-sm text-gray-400 text-center py-10">這個物件還沒有檔案，按「上傳新檔案」</div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {files.map((f) => (
                <button key={f.id} type="button" onClick={() => toggle(f.id)} className={`text-left rounded-xl border-2 overflow-hidden ${sel.includes(f.id) ? 'border-brand' : 'border-gray-100'}`}>
                  <FileThumb f={f} className="w-full aspect-square" />
                  <div className="px-2 py-1">
                    <div className="text-xs text-gray-700 truncate">{f.name}</div>
                    <div className="text-[10px] text-gray-400">{CATEGORY_LABEL[f.category] ?? ''}・{f.unitNumber ?? '整棟'}{isImage(f.mime) ? '' : ''}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between">
          <span className="text-xs text-gray-400">已選 {sel.length} 個（最多 10 個）</span>
          <button onClick={() => onDone(sel.map((id) => all[id]).filter(Boolean))} className="btn-primary text-sm">完成</button>
        </div>
      </div>
    </div>
  );
}
