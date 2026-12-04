import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Volume2, X, Image as ImageIcon } from 'lucide-react';
import api from '../api/client';
import { loadBellSettings, playBell, audioBlocked, unlockAudioOnGesture, showSystemNotification } from '../lib/rentBell';
import { TransferReport, confirmReport, rejectReport } from '../pages/TransferReports';

const POLL_MS = 30 * 1000;
const ACK_KEY = 'transferbell:ack';

function loadAck(): string[] {
  try { return JSON.parse(localStorage.getItem(ACK_KEY) ?? '[]'); } catch { return []; }
}
function saveAck(ids: string[]) {
  try { localStorage.setItem(ACK_KEY, JSON.stringify(ids.slice(-300))); } catch { /* ignore */ }
}

const fmt = (n: number) => `NT$${n.toLocaleString()}`;

/**
 * 掛在 Layout 上，登入後全站常駐。
 * 租客回報「我已轉帳」→ 不論幾點都立即跳窗響鈴（只看收租鈴聲總開關），
 * 沒按「我知道了」就每隔 repeatSeconds 再響；確認入帳／退回後自動消失。
 */
export default function TransferBellWatcher() {
  const navigate = useNavigate();
  const [pending, setPending] = useState<TransferReport[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const lastRing = useRef(0);
  const notified = useRef('');

  useEffect(() => unlockAudioOnGesture(), []);

  useEffect(() => {
    const load = () =>
      api.get('/transfer-reports?status=PENDING').then((r) => {
        const acked = loadAck();
        setPending((r.data as TransferReport[]).filter((x) => !acked.includes(x.id)));
      }).catch(() => {});
    load();
    const t = setInterval(load, POLL_MS);
    window.addEventListener('transfers:refresh', load);
    return () => { clearInterval(t); window.removeEventListener('transfers:refresh', load); };
  }, []);

  useEffect(() => {
    if (pending.length === 0 || !loadBellSettings().enabled) return;
    const key = pending.map((p) => p.id).join(',');
    if (notified.current !== key) {
      notified.current = key;
      showSystemNotification(
        `租客回報已轉帳 ${pending.length} 筆`,
        pending.map((p) => `${p.room} ${p.tenantName}：${fmt(p.amount)}${p.last5 ? `（末五碼 ${p.last5}）` : ''}`).join('\n'),
      );
    }
    const ring = () => {
      const s = loadBellSettings();
      if (Date.now() - lastRing.current >= s.repeatSeconds * 1000) {
        lastRing.current = Date.now();
        playBell();
      }
      setBlocked(audioBlocked());
    };
    ring();
    const t = setInterval(ring, 5000);
    return () => clearInterval(t);
  }, [pending]);

  function acknowledge(ids = pending.map((p) => p.id)) {
    saveAck([...new Set([...loadAck(), ...ids])]);
    setPending((list) => list.filter((p) => !ids.includes(p.id)));
    lastRing.current = 0;
  }

  async function handle(r: TransferReport, fn: typeof confirmReport) {
    setBusy(true);
    try {
      const msg = await fn(r);
      if (msg) {
        acknowledge([r.id]);
        window.dispatchEvent(new Event('transfers:refresh'));
        window.dispatchEvent(new Event('rentbell:refresh'));
      }
    } catch { /* api client 已顯示錯誤 */ } finally {
      setBusy(false);
    }
  }

  if (pending.length === 0 || !loadBellSettings().enabled) return null;

  return (
    <div className="fixed inset-0 z-[61] bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="bg-amber-500 text-white px-5 py-4 flex items-center gap-3">
          <BellRing className="w-6 h-6 animate-bounce" />
          <div className="flex-1">
            <div className="font-bold">租客回報已轉帳</div>
            <div className="text-xs text-white/80">共 {pending.length} 筆，請對過存摺後確認入帳</div>
          </div>
          <button onClick={() => acknowledge()} className="p-1 rounded-lg hover:bg-white/10" aria-label="關閉">
            <X className="w-5 h-5" />
          </button>
        </div>

        {blocked && (
          <button onClick={() => playBell()} className="w-full flex items-center gap-2 bg-orange-50 text-orange-700 text-xs px-5 py-2 border-b border-orange-100">
            <Volume2 className="w-4 h-4" /> 瀏覽器擋住了聲音，點這裡開啟鈴聲
          </button>
        )}

        <ul className="max-h-96 overflow-y-auto divide-y divide-gray-50">
          {pending.map((r) => (
            <li key={r.id} className="px-5 py-3">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-gray-800 truncate">{r.room} {r.tenantName}</div>
                  <div className="text-xs text-gray-500">
                    {new Date(r.transferDate).toLocaleDateString('zh-TW')} 轉帳
                    {r.last5 && <>・末五碼 <span className="font-mono font-semibold text-gray-700">{r.last5}</span></>}
                    {r.rentRecord && <>・{r.rentRecord.year}/{String(r.rentRecord.month).padStart(2, '0')} 租金</>}
                  </div>
                  {r.note && <div className="text-xs text-gray-400 truncate">備註：{r.note}</div>}
                </div>
                <div className="text-right">
                  <div className="text-base font-bold text-gray-800">{fmt(r.amount)}</div>
                  {r.screenshot && (
                    <a href={r.screenshot} target="_blank" rel="noreferrer" className="text-xs text-brand inline-flex items-center gap-0.5">
                      <ImageIcon className="w-3 h-3" />截圖
                    </a>
                  )}
                </div>
              </div>
              <div className="flex gap-2 mt-2">
                <button disabled={busy} onClick={() => handle(r, rejectReport)} className="text-xs px-3 py-1.5 border border-red-100 rounded-lg text-red-500 hover:bg-red-50">
                  退回
                </button>
                <button disabled={busy} onClick={() => handle(r, confirmReport)} className="flex-1 text-xs bg-brand text-white rounded-lg py-1.5 font-medium hover:bg-brand-dark">
                  確認入帳
                </button>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex gap-2 px-5 py-4 border-t border-gray-100">
          <button
            onClick={() => { acknowledge(); navigate('/finance/transfers'); }}
            className="flex-1 text-sm border border-brand text-brand rounded-xl py-2 font-medium hover:bg-brand/5"
          >
            到轉帳回報頁
          </button>
          <button onClick={() => acknowledge()} className="flex-1 text-sm bg-brand text-white rounded-xl py-2 font-medium hover:bg-brand-dark">
            我知道了，停止響鈴
          </button>
        </div>
      </div>
    </div>
  );
}
