import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Upload, Trash2, FileText, Send, RefreshCw, Download } from 'lucide-react';
import api from '../api/client';

// 房務檔案：物件／房間的照片與文件。勾選後「傳給租客」→ 訊息中心用 LINE 發送。

export interface PFile {
  id: string;
  propertyId: string;
  unitId: string | null;
  unitNumber: string | null;
  name: string;
  url: string;
  mime: string;
  size: number;
  category: string;
  note: string | null;
  createdAt: string;
}

export const CATEGORY_LABEL: Record<string, string> = { PHOTO: '照片', NOTICE: '公告', DOC: '文件', OTHER: '其他' };
export const isImage = (mime: string) => mime.startsWith('image/');
export const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const MAX = 10 * 1024 * 1024;

/** 照片縮到長邊 2048px（手機原圖常常 5～10MB，LINE 圖片訊息也有大小限制）；其他檔案原樣上傳 */
export async function fileToDataUrl(file: File): Promise<string> {
  if (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp') {
    const url = URL.createObjectURL(file);
    try {
      const im = await new Promise<HTMLImageElement>((ok, bad) => { const el = new Image(); el.onload = () => ok(el); el.onerror = bad; el.src = url; });
      const s = Math.min(1, 2048 / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * s);
      c.height = Math.round(im.height * s);
      c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = bad; r.readAsDataURL(file); });
}

/** 上傳多個檔案到某個物件（可指定房間），回傳成功的檔案與錯誤訊息 */
export async function uploadFiles(files: FileList | File[], propertyId: string, unitId: string | null, category?: string) {
  const ok: PFile[] = [];
  const errors: string[] = [];
  for (const f of Array.from(files)) {
    if (f.size > MAX * 3) { errors.push(`${f.name}：檔案太大`); continue; }
    try {
      const data = await fileToDataUrl(f);
      const { data: saved } = await api.post('/property-files', { propertyId, unitId, name: f.name, data, category });
      ok.push(saved);
    } catch (e: any) {
      errors.push(`${f.name}：${e.response?.data?.error ?? '上傳失敗'}`);
    }
  }
  return { ok, errors };
}

export function FileThumb({ f, className = '' }: { f: PFile; className?: string }) {
  return isImage(f.mime) ? (
    <img src={f.url} alt={f.name} className={`object-cover ${className}`} loading="lazy" />
  ) : (
    <div className={`flex flex-col items-center justify-center bg-warm text-gray-400 ${className}`}>
      <FileText className="w-7 h-7" />
      <span className="text-[10px] uppercase mt-1">{f.name.split('.').pop()}</span>
    </div>
  );
}

export default function PropertyFiles({
  property, unitId: initialUnit, onClose,
}: {
  property: { id: string; name: string; units: { id: string; unitNumber: string }[] };
  unitId?: string | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [files, setFiles] = useState<PFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [unit, setUnit] = useState<string>(initialUnit ?? '');
  const [cat, setCat] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [uploadCat, setUploadCat] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    setLoading(true);
    const { data } = await api.get('/property-files', { params: { propertyId: property.id } });
    setFiles(data);
    setLoading(false);
  }
  useEffect(() => { load(); }, [property.id]);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setErr('');
    const r = await uploadFiles(list, property.id, unit || null, uploadCat || undefined);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
    if (r.errors.length) setErr(r.errors.join('\n'));
    if (r.ok.length) {
      setFiles((prev) => [...r.ok, ...prev]);
      setSelected((s) => [...s, ...r.ok.map((f) => f.id)]);
    }
  }

  async function remove(f: PFile) {
    if (!confirm(`刪除「${f.name}」？已經傳給租客的連結也會失效。`)) return;
    await api.delete(`/property-files/${f.id}`);
    setFiles((p) => p.filter((x) => x.id !== f.id));
    setSelected((s) => s.filter((x) => x !== f.id));
  }

  async function patch(f: PFile, data: Partial<{ name: string; unitId: string | null; category: string }>) {
    const { data: out } = await api.put(`/property-files/${f.id}`, data);
    setFiles((p) => p.map((x) => (x.id === f.id ? out : x)));
  }

  function sendToTenants() {
    const q = new URLSearchParams({ files: selected.join(','), property: property.id });
    if (unit) q.set('unit', unit);
    navigate(`/messages?${q}`);
  }

  // 篩選：選了房間 → 該房間 + 整棟共用
  const shown = files.filter((f) => (!unit || f.unitId === unit || f.unitId === null) && (!cat || f.category === cat));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-bold text-gray-800">房務檔案・{property.name}</h2>
            <p className="text-xs text-gray-400">屋況照、管理公告、設備說明書、合約附件…都放這裡；勾選後可以用 LINE 傳給租客</p>
          </div>
          <button onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-5 pt-4 flex flex-wrap items-center gap-2">
          <select className="text-sm border border-gray-200 rounded-lg px-2 py-1.5" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">整棟（全部檔案）</option>
            {property.units.map((u) => <option key={u.id} value={u.id}>{u.unitNumber}</option>)}
          </select>
          <div className="flex gap-1 bg-warm rounded-lg p-0.5">
            {['', 'PHOTO', 'NOTICE', 'DOC', 'OTHER'].map((k) => (
              <button key={k} onClick={() => setCat(k)} className={`text-xs px-2.5 py-1 rounded-md ${cat === k ? 'bg-white shadow-sm text-brand font-medium' : 'text-gray-500'}`}>
                {k ? CATEGORY_LABEL[k] : '全部'}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <select className="text-xs border border-gray-200 rounded-lg px-2 py-1.5" value={uploadCat} onChange={(e) => setUploadCat(e.target.value)} title="上傳的分類">
              <option value="">自動分類</option>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>上傳為{v}</option>)}
            </select>
            <button onClick={() => fileRef.current?.click()} disabled={busy} className="btn-primary text-sm flex items-center gap-1.5 disabled:opacity-60">
              {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              上傳{unit ? `到 ${property.units.find((u) => u.id === unit)?.unitNumber}` : '（整棟共用）'}
            </button>
            <input ref={fileRef} type="file" multiple hidden accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" onChange={(e) => upload(e.target.files)} />
          </div>
        </div>
        {err && <pre className="mx-5 mt-3 text-xs text-red-500 bg-red-50 rounded-xl px-3 py-2 whitespace-pre-wrap font-sans">{err}</pre>}

        <div className="p-5 overflow-y-auto flex-1">
          {loading ? (
            <div className="text-sm text-gray-400 text-center py-10">載入中...</div>
          ) : shown.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-gray-200 rounded-2xl text-sm text-gray-400"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}>
              還沒有檔案，按「上傳」或把檔案拖到這裡
              <div className="text-xs mt-1">支援照片、PDF、Word、Excel，單檔 10MB 內</div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}>
              {shown.map((f) => {
                const on = selected.includes(f.id);
                return (
                  <div key={f.id} className={`rounded-xl border-2 overflow-hidden ${on ? 'border-brand' : 'border-gray-100'}`}>
                    <button type="button" onClick={() => toggle(f.id)} className="relative block w-full">
                      <FileThumb f={f} className="w-full aspect-[4/3]" />
                      <span className={`absolute top-2 left-2 w-5 h-5 rounded-md border-2 flex items-center justify-center text-[11px] ${on ? 'bg-brand border-brand text-white' : 'bg-white/90 border-gray-300'}`}>{on ? '✓' : ''}</span>
                      <span className="absolute top-2 right-2 text-[10px] bg-black/50 text-white rounded px-1.5 py-0.5">{f.unitNumber ?? '整棟'}</span>
                    </button>
                    <div className="p-2 space-y-1">
                      <input className="w-full text-xs text-gray-700 bg-transparent border-b border-transparent focus:border-gray-200 outline-none" defaultValue={f.name}
                        onBlur={(e) => e.target.value.trim() && e.target.value !== f.name && patch(f, { name: e.target.value })} />
                      <div className="flex items-center gap-1">
                        <select className="text-[11px] text-gray-500 bg-transparent" value={f.category} onChange={(e) => patch(f, { category: e.target.value })}>
                          {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                        <select className="text-[11px] text-gray-500 bg-transparent min-w-0 flex-1" value={f.unitId ?? ''} onChange={(e) => patch(f, { unitId: e.target.value || null })}>
                          <option value="">整棟</option>
                          {property.units.map((u) => <option key={u.id} value={u.id}>{u.unitNumber}</option>)}
                        </select>
                        <a href={f.url} target="_blank" rel="noreferrer" download={f.name} className="text-gray-400 hover:text-brand" title="下載"><Download className="w-3.5 h-3.5" /></a>
                        <button onClick={() => remove(f)} className="text-gray-400 hover:text-red-500" title="刪除"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                      <div className="text-[10px] text-gray-300">{sizeText(f.size)}・{new Date(f.createdAt).toLocaleDateString('zh-TW')}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between">
          <span className="text-xs text-gray-400">{selected.length ? `已選 ${selected.length} 個檔案` : '點檔案可勾選，再按「傳給租客」'}</span>
          <div className="flex gap-2">
            {selected.length > 0 && <button onClick={() => setSelected([])} className="btn-secondary text-sm">取消勾選</button>}
            <button onClick={sendToTenants} className="btn-primary text-sm flex items-center gap-1.5">
              <Send className="w-4 h-4" />{selected.length ? `把 ${selected.length} 個檔案傳給租客` : '發訊息給租客'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
