import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, Download, FileSpreadsheet, ArrowLeft, CheckCircle2, AlertCircle, MinusCircle } from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';

// Excel 匯入精靈：選類型 → 上傳 → 欄位對應 → 逐筆預覽 → 匯入

type ImportType = 'lease' | 'payment';
interface Field { key: string; label: string; required?: boolean }
interface Sheet { name: string; headers: string[]; rows: string[][]; mapping: Record<string, number> }
interface RowResult { row: number; status: 'ok' | 'skip' | 'error'; summary: string; actions: string[]; warnings: string[]; errors: string[] }
interface Result { rows: RowResult[]; counts: { ok: number; skip: number; error: number } }

const TYPES: { key: ImportType; title: string; desc: string }[] = [
  { key: 'lease', title: '租約名冊', desc: '物件、房間、房客、租約一次建好。只有物件和房號的列會建成空房。' },
  { key: 'payment', title: '收款紀錄', desc: '把過去的收款記到每期帳單（要先有租約）。每列一個房間一個月份。' },
];

const STATUS = {
  ok: { label: '會匯入', icon: CheckCircle2, cls: 'text-green-600' },
  skip: { label: '略過', icon: MinusCircle, cls: 'text-gray-400' },
  error: { label: '有錯誤', icon: AlertCircle, cls: 'text-red-500' },
};

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export default function DataImport() {
  const navigate = useNavigate();
  const [type, setType] = useState<ImportType>('lease');
  const [fields, setFields] = useState<Record<ImportType, Field[]> | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [pastBills, setPastBills] = useState<'skip' | 'paid' | 'unpaid'>('skip');
  const [exclude, setExclude] = useState<number[]>([]);
  const [preview, setPreview] = useState<Result | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [filter, setFilter] = useState<'all' | 'ok' | 'skip' | 'error'>('all');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { api.get('/import/fields').then((r) => setFields(r.data)).catch(() => {}); }, []);
  const sheet = sheets[sheetIdx];
  const step = done ? 4 : preview ? 3 : sheet ? 2 : 1;

  function reset(t?: ImportType) {
    if (t) setType(t);
    setFile(null); setSheets([]); setMapping({}); setPreview(null); setDone(null); setExclude([]); setErr('');
    if (input.current) input.current.value = '';
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true); setErr(''); setPreview(null); setDone(null);
    try {
      const { data } = await api.post('/import/parse', { type, file: await toBase64(f), filename: f.name });
      setFile(f); setSheets(data.sheets); setSheetIdx(0); setMapping(data.sheets[0].mapping); setExclude([]);
    } catch (e: any) { setErr(e.response?.data?.error ?? '讀檔失敗'); } finally { setBusy(false); }
  }

  const body = () => ({ type, headers: sheet.headers, rows: sheet.rows, mapping, headerRow: 1, exclude, options: { pastBills } });

  async function runPreview(ex = exclude) {
    setBusy(true); setErr('');
    try {
      const { data } = await api.post('/import/preview', { ...body(), exclude: ex });
      setPreview(data); setFilter(data.counts.error ? 'error' : 'all');
    } catch (e: any) { setErr(e.response?.data?.error ?? '預覽失敗'); } finally { setBusy(false); }
  }

  async function runImport() {
    if (!preview || !confirm(`匯入 ${preview.counts.ok} 列？有錯誤的 ${preview.counts.error} 列會略過。`)) return;
    setBusy(true); setErr('');
    try { const { data } = await api.post('/import/run', body()); setDone(data); } catch (e: any) { setErr(e.response?.data?.error ?? '匯入失敗'); } finally { setBusy(false); }
  }

  async function downloadTemplate() {
    const r = await api.get('/import/template', { params: { type }, responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.data);
    a.download = type === 'lease' ? '匯入範例_租約名冊.xlsx' : '匯入範例_收款紀錄.xlsx';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const shown = useMemo(() => (preview ? preview.rows.map((r, i) => ({ r, i })).filter(({ r }) => filter === 'all' || r.status === filter) : []), [preview, filter]);
  const f = fields?.[type] ?? [];
  const missing = f.filter((x) => x.required && mapping[x.key] === undefined && !(x.key === 'period' && mapping.year !== undefined));

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-gray-600"><ArrowLeft className="w-5 h-5" /></button>
        <div>
          <h1 className="text-xl font-bold text-gray-800">匯入 Excel</h1>
          <p className="text-sm text-gray-500 mt-0.5">原本的 Excel 直接匯入，自己的表格格式也可以；匯入前會逐筆預覽，確認後才寫入。</p>
        </div>
      </div>

      <HowTo module="import" />

      <div className="flex items-center gap-2 text-xs">
        {['上傳檔案', '欄位對應', '預覽確認', '完成匯入'].map((s, i) => (
          <div key={s} className={`flex items-center gap-1.5 ${step === i + 1 ? 'text-brand font-semibold' : step > i + 1 ? 'text-gray-600' : 'text-gray-300'}`}>
            <span className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ${step >= i + 1 ? 'bg-brand text-white' : 'bg-gray-100'}`}>{i + 1}</span><span className={`whitespace-nowrap ${step === i + 1 ? '' : 'hidden sm:inline'}`}>{s}</span>
            {i < 3 && <span className="text-gray-200 mx-1">—</span>}
          </div>
        ))}
      </div>

      {/* 1. 類型與上傳 */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-2">
          {TYPES.map((t) => (
            <button key={t.key} onClick={() => reset(t.key)} className={`text-left rounded-xl border p-3 ${type === t.key ? 'border-brand bg-brand/5' : 'border-gray-100 hover:border-gray-200'}`}>
              <div className="font-semibold text-gray-800 text-sm">{t.title}</div>
              <div className="text-xs text-gray-500 mt-0.5">{t.desc}</div>
            </button>
          ))}
        </div>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
          onClick={() => input.current?.click()}
          className="border-2 border-dashed border-gray-200 rounded-xl py-8 text-center cursor-pointer hover:border-brand hover:bg-brand/5"
        >
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          {file ? (
            <div className="flex items-center justify-center gap-2 text-sm text-gray-700"><FileSpreadsheet className="w-5 h-5 text-green-600" />{file.name}・{sheet?.rows.length ?? 0} 列<span className="text-xs text-brand ml-2">換一個檔案</span></div>
          ) : (
            <>
              <Upload className="w-7 h-7 text-gray-300 mx-auto mb-2" />
              <div className="text-sm text-gray-600">{busy ? '讀取中…' : '拖曳 Excel 檔案到這裡，或點擊上傳'}</div>
              <div className="text-xs text-gray-400 mt-1">Excel（.xlsx）或 CSV；日期可用西元或民國年</div>
            </>
          )}
        </div>
        <button onClick={downloadTemplate} className="text-xs text-brand flex items-center gap-1"><Download className="w-3.5 h-3.5" />下載{type === 'lease' ? '租約名冊' : '收款紀錄'}範例檔</button>
      </div>

      {/* 2. 欄位對應 */}
      {sheet && !done && (
        <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-semibold text-gray-800">欄位對應</h2>
            {sheets.length > 1 && (
              <select className="input h-9 text-sm w-auto" value={sheetIdx} onChange={(e) => { const i = Number(e.target.value); setSheetIdx(i); setMapping(sheets[i].mapping); setPreview(null); setExclude([]); }}>
                {sheets.map((s, i) => <option key={s.name} value={i}>工作表：{s.name}（{s.rows.length} 列）</option>)}
              </select>
            )}
          </div>
          <p className="text-xs text-gray-500">已依標題自動對應，對錯的請改。標 * 的必填。</p>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-2">
            {f.map((x) => (
              <label key={x.key} className="block">
                <span className="text-xs text-gray-500">{x.label}{x.required && <span className="text-red-500"> *</span>}</span>
                <select className={`input h-9 text-sm mt-0.5 ${mapping[x.key] === undefined ? 'text-gray-400' : ''}`} value={mapping[x.key] ?? -1}
                  onChange={(e) => { const v = Number(e.target.value); const m = { ...mapping }; if (v < 0) delete m[x.key]; else m[x.key] = v; setMapping(m); setPreview(null); }}>
                  <option value={-1}>（不匯入）</option>
                  {sheet.headers.map((h, i) => <option key={i} value={i}>{h}{sheet.rows[0]?.[i] ? `（例：${sheet.rows[0][i].slice(0, 12)}）` : ''}</option>)}
                </select>
              </label>
            ))}
          </div>
          {type === 'lease' && (
            <div className="bg-warm rounded-xl p-3 space-y-1.5 text-sm">
              <div className="text-xs text-gray-500">生效中的租約，起租日到上個月的帳單要怎麼處理？</div>
              {([['skip', '不產生，只從本月起開帳單（建議；之後可再匯入收款紀錄）'], ['paid', '產生並全部標為已繳清'], ['unpaid', '產生並標為未繳（會出現在催繳名單）']] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-2"><input type="radio" className="accent-brand" checked={pastBills === k} onChange={() => { setPastBills(k); setPreview(null); }} />{l}</label>
              ))}
            </div>
          )}
          {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}
          {!preview && (
            <button disabled={busy || missing.length > 0} onClick={() => runPreview()} className="btn-primary w-full disabled:opacity-50">
              {busy ? '檢查中…' : missing.length ? `請對應：${missing.map((x) => x.label).join('、')}` : `預覽 ${sheet.rows.length} 列`}
            </button>
          )}
        </div>
      )}

      {/* 3. 預覽 / 4. 結果 */}
      {(preview || done) && (() => {
        const res = done ?? preview!;
        const list = done ? done.rows.map((r, i) => ({ r, i })).filter(({ r }) => filter === 'all' || r.status === filter) : shown;
        return (
          <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
            {done ? (
              <div className="bg-green-50 text-green-700 rounded-xl p-3 text-sm">
                匯入完成：{done.counts.ok} 列已寫入{done.counts.skip ? `、${done.counts.skip} 列略過` : ''}{done.counts.error ? `、${done.counts.error} 列有錯誤沒有匯入（可修正 Excel 後重新匯入，已匯入的會自動略過）` : ''}。
              </div>
            ) : (
              <p className="text-xs text-gray-500">逐筆確認：取消勾選的列不會匯入。有錯誤的列會略過，可以修正 Excel 後再匯一次（已匯入的資料會自動略過，不會重複）。</p>
            )}
            <div className="flex gap-1 flex-wrap">
              {([['all', `全部 ${res.rows.length}`], ['ok', `${done ? '已匯入' : '會匯入'} ${res.counts.ok}`], ['skip', `略過 ${res.counts.skip}`], ['error', `有錯誤 ${res.counts.error}`]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setFilter(k)} className={`text-xs px-3 py-1.5 rounded-lg ${filter === k ? 'bg-brand text-white' : 'bg-gray-50 text-gray-500'}`}>{l}</button>
              ))}
            </div>
            <div className="border border-gray-100 rounded-xl divide-y divide-gray-50 max-h-[55vh] overflow-y-auto">
              {list.length === 0 && <div className="text-center text-sm text-gray-400 py-6">沒有資料</div>}
              {list.map(({ r, i }) => {
                const S = STATUS[r.status];
                return (
                  <div key={i} className="flex gap-3 px-3 py-2 text-sm">
                    {!done && (
                      <input type="checkbox" className="accent-brand mt-1" disabled={r.status === 'error'} checked={!exclude.includes(i) && r.status !== 'error'}
                        onChange={() => { const ex = exclude.includes(i) ? exclude.filter((x) => x !== i) : [...exclude, i]; setExclude(ex); runPreview(ex); }} />
                    )}
                    <span className="text-xs text-gray-400 w-12 mt-0.5 flex-shrink-0">第 {r.row} 列</span>
                    <S.icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${S.cls}`} />
                    <div className="min-w-0 flex-1">
                      <div className="text-gray-800 truncate">{r.summary || sheet?.rows[i]?.filter(Boolean).slice(0, 4).join('・')}</div>
                      {r.actions.length > 0 && <div className="text-xs text-gray-500">{r.actions.join('、')}</div>}
                      {r.errors.map((e, j) => <div key={j} className="text-xs text-red-600">{e}</div>)}
                      {r.warnings.map((w, j) => <div key={j} className="text-xs text-amber-600">{w}</div>)}
                    </div>
                  </div>
                );
              })}
            </div>
            {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-2.5">{err}</p>}
            {done ? (
              <div className="flex gap-2">
                <button onClick={() => reset()} className="btn-secondary flex-1">再匯入一個檔案</button>
                <button onClick={() => navigate(type === 'lease' ? '/properties' : '/finance/records')} className="btn-primary flex-1">{type === 'lease' ? '去看房務' : '去看收租紀錄'}</button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button onClick={() => setPreview(null)} className="btn-secondary flex-1">回欄位對應</button>
                <button disabled={busy || preview!.counts.ok === 0} onClick={runImport} className="btn-primary flex-1 disabled:opacity-50">{busy ? '處理中…' : `匯入 ${preview!.counts.ok} 列`}</button>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
