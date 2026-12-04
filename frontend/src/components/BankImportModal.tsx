import { useState } from 'react';
import { X, Upload, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import api from '../api/client';

interface Preview {
  headerRow: number;
  headers: string[];
  sample: string[][];
  totalRows: number;
  maxCols: number;
  mapping: { date?: number; credit?: number; text?: number[]; name?: number | null; balance?: number | null };
}
interface RowResult {
  row: number;
  date: string;
  amount: number;
  text: string;
  result: 'MATCHED' | 'PARTIAL' | 'REPORT' | 'UNMATCHED' | 'DUPLICATE';
  detail: string;
}
interface ImportResult {
  summary: { total: number; matched: number; unmatched: number; duplicate: number };
  results: RowResult[];
}

const RESULT: Record<RowResult['result'], { label: string; cls: string }> = {
  MATCHED: { label: '已銷帳', cls: 'bg-green-50 text-green-700' },
  PARTIAL: { label: '部分繳', cls: 'bg-green-50 text-green-700' },
  REPORT: { label: '對到回報', cls: 'bg-green-50 text-green-700' },
  UNMATCHED: { label: '待處理', cls: 'bg-amber-50 text-amber-700' },
  DUPLICATE: { label: '重複略過', cls: 'bg-gray-100 text-gray-500' },
};

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

/** 上傳富邦／玉山網銀匯出的交易明細，自動銷帳 */
export default function BankImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [bank, setBank] = useState('FUBON');
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [date, setDate] = useState(-1);
  const [credit, setCredit] = useState(-1);
  const [textCols, setTextCols] = useState<number[]>([]);
  const [nameCol, setNameCol] = useState(-1);
  const [balanceCol, setBalanceCol] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  async function pick(f?: File) {
    if (!f) return;
    setErr('');
    setBusy(true);
    try {
      const data = await readBase64(f);
      const { data: p } = await api.post<Preview>('/payments/import/preview', { file: data, filename: f.name });
      setFile({ name: f.name, data });
      setPreview(p);
      setDate(p.mapping.date ?? -1);
      setCredit(p.mapping.credit ?? -1);
      setTextCols(p.mapping.text ?? []);
      setNameCol(p.mapping.name ?? -1);
      setBalanceCol(p.mapping.balance ?? -1);
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '無法讀取檔案');
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (!file || !preview) return;
    if (date < 0 || credit < 0) return setErr('請指定「交易日期」與「存入金額」欄');
    setErr('');
    setBusy(true);
    try {
      const { data } = await api.post<ImportResult>('/payments/import', {
        file: file.data,
        filename: file.name,
        bank,
        headerRow: preview.headerRow,
        mapping: { date, credit, text: textCols, name: nameCol >= 0 ? nameCol : null, balance: balanceCol >= 0 ? balanceCol : null },
      });
      setResult(data);
      onDone();
    } catch (e: any) {
      setErr(e.response?.data?.error ?? '匯入失敗');
    } finally {
      setBusy(false);
    }
  }

  const cols = preview ? Array.from({ length: preview.maxCols }, (_, i) => i) : [];
  const colName = (i: number) => preview?.headers[i] || `第 ${i + 1} 欄`;
  const roleOf = (i: number) =>
    i === date ? '日期' : i === credit ? '存入金額' : i === nameCol ? '戶名' : i === balanceCol ? '餘額' : textCols.includes(i) ? '比對用' : '';

  const ColSelect = ({ value, onChange, optional }: { value: number; onChange: (v: number) => void; optional?: boolean }) => (
    <select className="input mt-1 text-sm" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      <option value={-1}>{optional ? '（沒有）' : '請選擇'}</option>
      {cols.map((i) => <option key={i} value={i}>{colName(i)}</option>)}
    </select>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-800">匯入銀行對帳單</h2>
          <button onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>

        {result ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-green-50 rounded-xl p-3"><div className="text-2xl font-bold text-green-700">{result.summary.matched}</div><div className="text-xs text-green-700">自動銷帳</div></div>
              <div className="bg-amber-50 rounded-xl p-3"><div className="text-2xl font-bold text-amber-700">{result.summary.unmatched}</div><div className="text-xs text-amber-700">待人工處理</div></div>
              <div className="bg-gray-50 rounded-xl p-3"><div className="text-2xl font-bold text-gray-500">{result.summary.duplicate}</div><div className="text-xs text-gray-500">重複略過</div></div>
            </div>
            {result.summary.total === 0 && (
              <p className="text-sm text-orange-600">沒有讀到任何存入的款項，請確認「存入金額」和「日期」欄選對了。</p>
            )}
            <div className="border border-gray-100 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-gray-50 text-gray-500"><tr><th className="p-2 text-left">日期</th><th className="p-2 text-right">金額</th><th className="p-2 text-left">明細</th><th className="p-2 text-left">結果</th></tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {result.results.map((r) => (
                    <tr key={r.row}>
                      <td className="p-2 whitespace-nowrap">{r.date}</td>
                      <td className="p-2 text-right whitespace-nowrap">NT${r.amount.toLocaleString()}</td>
                      <td className="p-2 text-gray-500 max-w-[200px] truncate" title={r.text}>{r.text}</td>
                      <td className="p-2"><span className={`px-1.5 py-0.5 rounded ${RESULT[r.result].cls}`}>{RESULT[r.result].label}</span> <span className="text-gray-500">{r.detail}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setResult(null); setPreview(null); setFile(null); }} className="btn-secondary flex items-center gap-1"><RotateCcw className="w-4 h-4" />再匯入一份</button>
              <button onClick={onClose} className="btn-primary flex-1">完成</button>
            </div>
          </>
        ) : (
          <>
            <div className="text-xs text-gray-500 bg-warm rounded-xl p-3 space-y-1">
              <p>到網銀把「存款交易明細」匯出成 <b>Excel 或 CSV</b> 上傳，系統會：</p>
              <p>① 明細裡有合約的虛擬帳號 → 自動銷到那位租客最早未繳的那期，並 LINE 通知租客</p>
              <p>② 金額＋帳號末五碼和租客的「我已轉帳」回報相符 → 自動確認入帳</p>
              <p>③ 其他存入款項 → 留在本頁「未匹配」，看系統建議一鍵銷帳。支出的款項會自動略過；同一份檔案重複上傳不會重複入帳。</p>
            </div>

            <div className="flex gap-3 items-end flex-wrap">
              <label className="block">
                <span className="text-xs text-gray-500">銀行</span>
                <select className="input mt-1" value={bank} onChange={(e) => setBank(e.target.value)}>
                  <option value="FUBON">台北富邦</option>
                  <option value="ESUN">玉山</option>
                  <option value="OTHER">其他</option>
                </select>
              </label>
              <label className="flex-1 min-w-[200px] flex items-center justify-center gap-2 border-2 border-dashed border-gray-200 rounded-xl py-3 text-sm text-gray-500 cursor-pointer hover:border-brand">
                <Upload className="w-4 h-4" />{busy && !preview ? '讀取中...' : file ? file.name : '選擇檔案（.xlsx / .xls / .csv）'}
                <input type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
              </label>
            </div>

            {preview && (
              <>
                <div className="grid sm:grid-cols-3 gap-3">
                  <label className="block"><span className="text-xs text-gray-500">交易日期 *</span><ColSelect value={date} onChange={setDate} /></label>
                  <label className="block"><span className="text-xs text-gray-500">存入金額 *</span><ColSelect value={credit} onChange={setCredit} /></label>
                  <label className="block"><span className="text-xs text-gray-500">匯款人／戶名</span><ColSelect value={nameCol} onChange={setNameCol} optional /></label>
                  <label className="block"><span className="text-xs text-gray-500">餘額</span><ColSelect value={balanceCol} onChange={setBalanceCol} optional /></label>
                  <div className="sm:col-span-2">
                    <span className="text-xs text-gray-500">比對用欄位（摘要、備註、對方帳號…，用來找虛擬帳號和末五碼）</span>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {cols.filter((i) => i !== date && i !== credit && i !== balanceCol).map((i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setTextCols((t) => (t.includes(i) ? t.filter((x) => x !== i) : [...t, i]))}
                          className={`text-xs px-2 py-1 rounded-lg border ${textCols.includes(i) ? 'bg-brand text-white border-brand' : 'border-gray-200 text-gray-600'}`}
                        >
                          {colName(i)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-gray-500 mb-1">前 {preview.sample.length} 筆預覽（共 {preview.totalRows} 列）</div>
                  <div className="border border-gray-100 rounded-xl overflow-x-auto">
                    <table className="text-xs w-full">
                      <thead className="bg-gray-50">
                        <tr>{cols.map((i) => (
                          <th key={i} className="p-2 text-left whitespace-nowrap">
                            <div className="text-gray-600">{colName(i)}</div>
                            {roleOf(i) && <div className="text-brand font-normal">{roleOf(i)}</div>}
                          </th>
                        ))}</tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {preview.sample.map((r, ri) => (
                          <tr key={ri}>{cols.map((i) => <td key={i} className={`p-2 whitespace-nowrap ${roleOf(i) ? 'bg-brand/5' : ''}`}>{r[i]}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {err && <p className="text-sm text-red-500 flex items-center gap-1"><AlertCircle className="w-4 h-4" />{err}</p>}
            <div className="flex gap-2">
              <button onClick={onClose} className="btn-secondary flex-1">取消</button>
              <button onClick={run} disabled={!preview || busy} className="btn-primary flex-1 flex items-center justify-center gap-1 disabled:opacity-50">
                <CheckCircle2 className="w-4 h-4" />{busy && preview ? '匯入中...' : '開始匯入並自動銷帳'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
