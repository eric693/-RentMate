import { useEffect, useRef, useState } from 'react';
import { X, Copy, Check, ExternalLink, Download, Trash2, ImagePlus, Star, RefreshCw, Share2 } from 'lucide-react';
import api from '../api/client';

// 591 刊登包：591 沒有公開的刊登 API，這裡把 591 刊登頁要填的欄位整理好，
// 每欄一鍵複製、照片一次下載，房東登入 591 後照著貼上即可。刊登完再把網址記回來。

interface Info {
  kind: string;
  areaPing: number | null;
  totalFloors: number | null;
  rooms: number | null;
  livingRooms: number | null;
  bathrooms: number | null;
  depositMonths: number | null;
  managementFee: number | null;
  minLeaseMonths: number | null;
  moveIn: string;
  equipment: string[];
  cooking: boolean;
  pets: boolean;
  rentSubsidy: boolean;
  taxDeclaration: boolean;
  household: boolean;
  gender: string;
  transport: string;
  highlights: string;
  title: string;
  photos: string[];
}

interface Kit {
  unit: { id: string; unitNumber: string; floor: number | null; type: string | null; monthlyRent: number; propertyName: string; address: string };
  info: Info;
  saved: boolean;
  options: { kinds: string[]; equipment: string[]; genders: string[] };
}

const URL_591 = 'https://house.591.com.tw/';
const img = (p: string) => `/api${p}`; // 正式站只有 /api/ 會轉到後端

const n = (v: number | null) => (v === null || v === undefined ? '' : String(v));
const money = (v: number) => `NT$${v.toLocaleString()}`;

function layoutText(i: Info) {
  if (i.rooms === null && i.livingRooms === null && i.bathrooms === null) return '';
  return `${i.rooms ?? 0}房${i.livingRooms ?? 0}廳${i.bathrooms ?? 0}衛`;
}

function floorText(floor: number | null, i: Info) {
  if (!floor) return '';
  return i.totalFloors ? `${floor} / ${i.totalFloors} 樓` : `${floor} 樓`;
}

function autoTitle(k: Kit, i: Info) {
  const first = i.highlights.split('\n').map((s) => s.replace(/^[•\-・*\s]+/, '').trim()).find(Boolean);
  return [k.unit.propertyName, i.kind, layoutText(i), i.areaPing ? `${i.areaPing}坪` : '', first ?? '']
    .filter(Boolean)
    .join('｜');
}

function rulesList(i: Info) {
  return [
    i.cooking ? '可開伙' : '不可開伙',
    i.pets ? '可養寵物' : '不可養寵物',
    i.gender === '不限' ? '性別不限' : i.gender,
  ];
}

function perks(i: Info) {
  return [i.rentSubsidy && '可申請租屋補助', i.taxDeclaration && '可報稅', i.household && '可設籍'].filter(Boolean) as string[];
}

function description(k: Kit, i: Info) {
  const L: string[] = ['【房屋資訊】', `類型：${i.kind}`];
  if (layoutText(i)) L.push(`格局：${layoutText(i)}`);
  if (i.areaPing) L.push(`坪數：${i.areaPing} 坪`);
  if (floorText(k.unit.floor, i)) L.push(`樓層：${floorText(k.unit.floor, i)}`);
  L.push(`租金：${money(k.unit.monthlyRent)}／月`);
  if (i.depositMonths !== null) L.push(`押金：${i.depositMonths === 0 ? '免押金' : `${i.depositMonths} 個月`}`);
  if (i.managementFee !== null) L.push(`管理費：${i.managementFee === 0 ? '免（已含）' : `${money(i.managementFee)}／月`}`);
  if (i.minLeaseMonths) L.push(`最短租期：${i.minLeaseMonths} 個月`);
  if (i.moveIn) L.push(`可入住：${i.moveIn}`);
  if (i.equipment.length) L.push('', '【設備】', i.equipment.join('、'));
  L.push('', '【規定】', rulesList(i).join('、'));
  if (perks(i).length) L.push(perks(i).join('、'));
  if (i.transport) L.push('', '【交通】', i.transport);
  const hs = i.highlights.split('\n').map((s) => s.replace(/^[•\-・*\s]+/, '').trim()).filter(Boolean);
  if (hs.length) L.push('', '【特色】', ...hs.map((h) => `• ${h}`));
  L.push('', '歡迎來電或私訊預約看房！');
  return L.join('\n');
}

/** 縮到長邊 1920px 的 JPEG，上傳快、591 也收 */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise<HTMLImageElement>((ok, bad) => {
      const el = new Image();
      el.onload = () => ok(el);
      el.onerror = bad;
      el.src = url;
    });
    const s = Math.min(1, 1920 / Math.max(im.width, im.height));
    const c = document.createElement('canvas');
    c.width = Math.round(im.width * s);
    c.height = Math.round(im.height * s);
    c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function Listing591Kit({ unitId, onClose, onListed }: { unitId: string; onClose: () => void; onListed: () => void }) {
  const [kit, setKit] = useState<Kit | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [dirty, setDirty] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState({ url: '', expiresAt: '' });
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get(`/listings/units/${unitId}/kit`).then((r) => { setKit(r.data); setInfo(r.data.info); setDirty(!r.data.saved); })
      .catch((e) => setErr(e.response?.data?.error ?? '載入失敗'));
  }, [unitId]);

  if (!kit || !info) {
    return (
      <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-6 text-sm text-gray-500">{err || '載入中...'}</div>
      </div>
    );
  }

  const set = <K extends keyof Info>(k: K, v: Info[K]) => { setInfo({ ...info, [k]: v }); setDirty(true); };
  const numIn = (k: keyof Info) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, (e.target.value === '' ? null : Number(e.target.value)) as any);
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2500); };

  function copy(text: string, key: string) {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  async function save(silent = false) {
    setErr('');
    try {
      const { data } = await api.put(`/listings/units/${unitId}/kit`, info);
      setInfo(data);
      setDirty(false);
      if (!silent) flash('已儲存');
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '儲存失敗');
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    if (dirty) await save(true);
    setBusy(true);
    setErr('');
    try {
      let latest = info!;
      for (const f of Array.from(files)) {
        const { data } = await api.post(`/listings/units/${unitId}/photos`, { image: await shrink(f) });
        latest = data;
      }
      setInfo(latest);
      setDirty(false);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '上傳失敗');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removePhoto(p: string) {
    if (!confirm('刪除這張照片？')) return;
    if (dirty) await save(true);
    const { data } = await api.delete(`/listings/units/${unitId}/photos`, { data: { path: p } });
    setInfo(data);
    setDirty(false);
  }

  async function makeCover(p: string) {
    const photos = [p, ...info!.photos.filter((x) => x !== p)];
    const { data } = await api.put(`/listings/units/${unitId}/kit`, { ...info, photos });
    setInfo(data);
    setDirty(false);
  }

  async function downloadAll() {
    for (const [i, p] of info!.photos.entries()) {
      const blob = await fetch(img(p)).then((r) => r.blob());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${kit!.unit.unitNumber}-${String(i + 1).padStart(2, '0')}.${p.split('.').pop()}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      await new Promise((r) => setTimeout(r, 300)); // 瀏覽器連續下載需要間隔
    }
  }

  async function recordListing() {
    setErr('');
    if (done.url && !/^https?:\/\/([a-z0-9-]+\.)*591\.com\.tw\//i.test(done.url)) {
      setErr('請貼上 591 的物件網址');
      return;
    }
    try {
      await api.post(`/listings/units/${unitId}`, { platform: '591', url: done.url, expiresAt: done.expiresAt, notes: '591 刊登包' });
      onListed();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '記錄失敗');
    }
  }

  const title = info.title || autoTitle(kit, info);
  const desc = description(kit, info);
  const fields: [string, string][] = [
    ['標題', title],
    ['地址', kit.unit.address],
    ['租金（元／月）', String(kit.unit.monthlyRent)],
    ['押金', info.depositMonths === null ? '' : info.depositMonths === 0 ? '免押金' : `${info.depositMonths} 個月`],
    ['管理費（元／月）', info.managementFee === null ? '' : String(info.managementFee)],
    ['坪數', n(info.areaPing)],
    ['樓層', floorText(kit.unit.floor, info)],
    ['格局', layoutText(info)],
    ['最短租期', info.minLeaseMonths ? `${info.minLeaseMonths} 個月` : ''],
    ['可遷入日', info.moveIn],
  ];
  const toggleEq = (e: string) => set('equipment', info.equipment.includes(e) ? info.equipment.filter((x) => x !== e) : [...info.equipment, e]);
  const Chk = ({ k, label }: { k: 'cooking' | 'pets' | 'rentSubsidy' | 'taxDeclaration' | 'household'; label: string }) => (
    <label className="flex items-center gap-1.5 text-sm text-gray-600">
      <input type="checkbox" checked={info[k]} onChange={(e) => set(k, e.target.checked)} />{label}
    </label>
  );
  const CopyBtn = ({ text, k }: { text: string; k: string }) => (
    <button type="button" disabled={!text} onClick={() => copy(text, k)} className="p-1 text-gray-400 hover:text-brand disabled:opacity-30 flex-shrink-0">
      {copied === k ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-bold text-gray-800">591 刊登包</h2>
            <p className="text-xs text-gray-400">{kit.unit.propertyName} {kit.unit.unitNumber}・左邊填資料，右邊照順序複製到 591</p>
          </div>
          <div className="flex items-center gap-3">
            {msg && <span className="text-xs text-green-600">{msg}</span>}
            <button onClick={() => save()} disabled={!dirty} className="btn-primary text-sm disabled:opacity-50">儲存資料</button>
            <button onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
          </div>
        </div>
        {err && <div className="mx-5 mt-3 text-sm text-red-500 bg-red-50 rounded-xl px-3 py-2">{err}</div>}

        <div className="grid md:grid-cols-2 gap-5 p-5 overflow-y-auto">
          {/* ── 左：刊登資料 ── */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-gray-500">類型</span>
                <select className="input mt-1" value={info.kind} onChange={(e) => set('kind', e.target.value)}>
                  {kit.options.kinds.map((k) => <option key={k}>{k}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-gray-500">坪數</span>
                <input className="input mt-1" type="number" step="0.1" min={0} value={n(info.areaPing)} onChange={numIn('areaPing')} />
              </label>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <label className="block"><span className="text-xs text-gray-500">房</span><input className="input mt-1" type="number" min={0} value={n(info.rooms)} onChange={numIn('rooms')} /></label>
              <label className="block"><span className="text-xs text-gray-500">廳</span><input className="input mt-1" type="number" min={0} value={n(info.livingRooms)} onChange={numIn('livingRooms')} /></label>
              <label className="block"><span className="text-xs text-gray-500">衛</span><input className="input mt-1" type="number" min={0} value={n(info.bathrooms)} onChange={numIn('bathrooms')} /></label>
              <label className="block"><span className="text-xs text-gray-500">總樓層</span><input className="input mt-1" type="number" min={1} value={n(info.totalFloors)} onChange={numIn('totalFloors')} /></label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="text-xs text-gray-500">押金（月）</span><input className="input mt-1" type="number" min={0} value={n(info.depositMonths)} onChange={numIn('depositMonths')} /></label>
              <label className="block"><span className="text-xs text-gray-500">管理費（元／月，0 = 免）</span><input className="input mt-1" type="number" min={0} value={n(info.managementFee)} onChange={numIn('managementFee')} /></label>
              <label className="block"><span className="text-xs text-gray-500">最短租期（月）</span><input className="input mt-1" type="number" min={0} value={n(info.minLeaseMonths)} onChange={numIn('minLeaseMonths')} /></label>
              <label className="block"><span className="text-xs text-gray-500">可遷入日</span><input className="input mt-1" value={info.moveIn} onChange={(e) => set('moveIn', e.target.value)} placeholder="隨時／12/15 後" /></label>
            </div>
            <div>
              <span className="text-xs text-gray-500">設備</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {kit.options.equipment.map((e) => (
                  <button key={e} type="button" onClick={() => toggleEq(e)}
                    className={`text-xs px-2.5 py-1 rounded-full border ${info.equipment.includes(e) ? 'bg-brand text-white border-brand' : 'border-gray-200 text-gray-500'}`}>{e}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              <Chk k="cooking" label="可開伙" />
              <Chk k="pets" label="可養寵物" />
              <Chk k="rentSubsidy" label="可租補" />
              <Chk k="taxDeclaration" label="可報稅" />
              <Chk k="household" label="可設籍" />
              <select className="text-sm border border-gray-200 rounded-lg px-2 py-0.5" value={info.gender} onChange={(e) => set('gender', e.target.value)}>
                {kit.options.genders.map((g) => <option key={g}>{g}</option>)}
              </select>
            </div>
            <label className="block">
              <span className="text-xs text-gray-500">交通／生活機能</span>
              <input className="input mt-1" value={info.transport} onChange={(e) => set('transport', e.target.value)} placeholder="例：步行 5 分鐘到捷運古亭站，樓下全聯" />
            </label>
            <label className="block">
              <span className="text-xs text-gray-500">特色（一行一點，第一點會放進標題）</span>
              <textarea className="input mt-1 min-h-[80px]" value={info.highlights} onChange={(e) => set('highlights', e.target.value)} placeholder={'全新裝潢\n採光好、有對外窗\n獨立洗衣機'} />
            </label>
            <label className="block">
              <span className="text-xs text-gray-500">標題（留空會自動產生）</span>
              <input className="input mt-1" maxLength={60} value={info.title} onChange={(e) => set('title', e.target.value)} placeholder={autoTitle(kit, info)} />
            </label>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-500">照片（{info.photos.length}／15，第一張是封面）</span>
                <button type="button" onClick={() => fileRef.current?.click()} disabled={busy || info.photos.length >= 15}
                  className="text-xs text-brand flex items-center gap-1 disabled:opacity-50">
                  {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}上傳照片
                </button>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
              </div>
              <div className="grid grid-cols-4 gap-2 mt-2">
                {info.photos.map((p, i) => (
                  <div key={p} className="relative group">
                    <img src={img(p)} alt="" className={`w-full aspect-square object-cover rounded-lg border ${i === 0 ? 'border-brand border-2' : 'border-gray-200'}`} />
                    <div className="absolute inset-x-0 bottom-0 flex justify-between p-1 opacity-0 group-hover:opacity-100">
                      {i > 0 ? <button type="button" onClick={() => makeCover(p)} title="設為封面" className="bg-white/90 rounded p-0.5"><Star className="w-3.5 h-3.5 text-amber-500" /></button> : <span />}
                      <button type="button" onClick={() => removePhoto(p)} title="刪除" className="bg-white/90 rounded p-0.5"><Trash2 className="w-3.5 h-3.5 text-red-500" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* ── 右：照順序貼到 591 ── */}
          <div className="space-y-3">
            <ol className="text-xs text-gray-500 bg-warm rounded-xl p-3 space-y-0.5 list-decimal list-inside">
              <li>按「開啟 591」，登入後點「刊登出租」</li>
              <li>依下面欄位逐一複製貼上，設備與規定照清單勾選</li>
              <li>「下載全部照片」後上傳到 591</li>
              <li>刊登成功後把物件網址貼到最下面，系統會記錄刊登狀態</li>
            </ol>
            <div className="flex gap-2">
              <a href={URL_591} target="_blank" rel="noopener noreferrer" className="btn-primary text-sm flex items-center gap-1"><ExternalLink className="w-4 h-4" />開啟 591</a>
              <button type="button" onClick={downloadAll} disabled={!info.photos.length} className="btn-secondary text-sm flex items-center gap-1 disabled:opacity-50"><Download className="w-4 h-4" />下載全部照片</button>
              <a href={`https://line.me/R/share?text=${encodeURIComponent(`${title}\n\n${desc}`)}`} target="_blank" rel="noopener noreferrer"
                title="把標題和屋況說明分享到 LINE 群組、社群或好友" className="text-sm flex items-center gap-1 px-3 py-2 rounded-xl bg-[#06C755] text-white hover:opacity-90">
                <Share2 className="w-4 h-4" />分享到 LINE
              </a>
            </div>

            <div className="border border-gray-100 rounded-xl divide-y divide-gray-50">
              {fields.map(([label, value]) => (
                <div key={label} className="flex items-center gap-2 px-3 py-2">
                  <span className="text-xs text-gray-400 w-24 flex-shrink-0">{label}</span>
                  <span className={`text-sm flex-1 min-w-0 break-words ${value ? 'text-gray-700' : 'text-gray-300'}`}>{value || '未填'}</span>
                  {label === '標題' && <span className="text-[10px] text-gray-400">{title.length} 字</span>}
                  <CopyBtn text={value} k={label} />
                </div>
              ))}
              <div className="px-3 py-2">
                <span className="text-xs text-gray-400">設備（到 591 勾選）</span>
                <div className="text-sm text-gray-700 mt-0.5">{info.equipment.join('、') || <span className="text-gray-300">未選</span>}</div>
              </div>
              <div className="px-3 py-2">
                <span className="text-xs text-gray-400">規定（到 591 勾選）</span>
                <div className="text-sm text-gray-700 mt-0.5">{[...rulesList(info), ...perks(info)].join('、')}</div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold text-gray-600">屋況說明 <span className="font-normal text-gray-400">{desc.length} 字</span></span>
                <button type="button" onClick={() => copy(desc, 'desc')} className="text-xs text-brand flex items-center gap-1">
                  {copied === 'desc' ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}複製
                </button>
              </div>
              <pre className="bg-warm rounded-xl p-3 text-xs text-gray-600 whitespace-pre-wrap font-sans border border-gray-100 max-h-64 overflow-y-auto">{desc}</pre>
            </div>

            <div className="bg-brand/5 border border-brand/20 rounded-xl p-3 space-y-2">
              <span className="text-xs font-semibold text-brand">刊登完成了嗎？</span>
              <input className="input" type="url" placeholder="貼上 591 物件網址（選填）" value={done.url} onChange={(e) => setDone({ ...done, url: e.target.value.trim() })} />
              <div className="flex gap-2 items-end">
                <label className="block flex-1">
                  <span className="text-xs text-gray-500">591 到期日（選填）</span>
                  <input className="input mt-1" type="date" value={done.expiresAt} onChange={(e) => setDone({ ...done, expiresAt: e.target.value })} />
                </label>
                <button type="button" onClick={recordListing} className="btn-primary text-sm">記錄為刊登中</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
