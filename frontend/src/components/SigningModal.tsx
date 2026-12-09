import { useEffect, useState } from 'react';
import { X, Printer, Send, Copy, Check, CheckCircle2, Circle, Eye, FileSignature } from 'lucide-react';
import api from '../api/client';

// 線上簽約紀錄：狀態時間軸、手寫簽名、存證資訊（時間、IP、裝置）、簽署當下的租約全文，可列印。

interface Signing {
  status: 'NOT_SENT' | 'SENT' | 'VIEWED' | 'SIGNED';
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  signerName: string | null;
  signUrl: string | null;
  tenantLineBound: boolean;
  signature: { image: string; ip: string | null; userAgent: string | null; document: string | null; createdAt: string } | null;
  room: string;
  tenantName: string;
  coSigners?: CoSigner[];
}

interface CoSigner {
  id: string; name: string; phone: string; signUrl: string; status: 'SENT' | 'VIEWED' | 'SIGNED'; removed: boolean;
  viewedAt: string | null; signedAt: string | null; signerName: string | null;
  signature: { image: string; ip: string | null; userAgent: string | null; document: string | null; createdAt: string } | null;
}

const CO_STATUS: Record<CoSigner['status'], { label: string; cls: string }> = {
  SENT: { label: '未開啟', cls: 'bg-amber-50 text-amber-700' },
  VIEWED: { label: '已開啟・未簽名', cls: 'bg-blue-50 text-blue-700' },
  SIGNED: { label: '已簽署', cls: 'bg-green-50 text-green-700' },
};

export const SIGN_STATUS: Record<Signing['status'], { label: string; cls: string }> = {
  NOT_SENT: { label: '尚未發送', cls: 'bg-gray-50 text-gray-500' },
  SENT: { label: '已發送・租客未開啟', cls: 'bg-amber-50 text-amber-700' },
  VIEWED: { label: '租客已開啟・尚未簽名', cls: 'bg-blue-50 text-blue-700' },
  SIGNED: { label: '已完成簽署', cls: 'bg-green-50 text-green-700' },
};

/** 合約列表上的簽署狀態 */
export function signStatusOf(c: { signedAt?: string | null; signViewedAt?: string | null; documentSentAt?: string | null; signToken?: string | null }): Signing['status'] {
  if (c.signedAt) return 'SIGNED';
  if (c.signViewedAt) return 'VIEWED';
  if (c.documentSentAt || c.signToken) return 'SENT';
  return 'NOT_SENT';
}

const dt = (s: string | null) => (s ? new Date(s).toLocaleString('zh-TW', { hour12: false }) : '');

function device(ua: string | null) {
  if (!ua) return '—';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : '其他';
  const app = /Line\//.test(ua) ? 'LINE 內建瀏覽器' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : /Firefox/.test(ua) ? 'Firefox' : '瀏覽器';
  return `${os}・${app}`;
}

export default function SigningModal({ contractId, onClose, onResend }: { contractId: string; onClose: () => void; onResend: () => void }) {
  const [s, setS] = useState<Signing | null>(null);
  const [copied, setCopied] = useState(false);
  const [coCopied, setCoCopied] = useState<string | null>(null);
  useEffect(() => { api.get(`/contracts/${contractId}/signing`).then((r) => setS(r.data)); }, [contractId]);

  function print() {
    if (!s?.signature) return;
    const w = window.open('', '_blank');
    if (!w) return;
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>已簽署租約 ${esc(s.room)}</title>
      <style>body{font-family:"Noto Sans TC",sans-serif;max-width:760px;margin:32px auto;padding:0 24px;color:#111;line-height:1.9;font-size:14px}
      pre{white-space:pre-wrap;font-family:inherit}.sig{margin-top:32px;border-top:1px solid #ddd;padding-top:16px}
      .sig img{height:90px}.meta{font-size:12px;color:#555}</style></head><body>
      <pre>${esc(s.signature.document ?? '')}</pre>
      <div class="sig"><div>乙方（承租人）簽名：</div><img src="${s.signature.image}"/>
      <div class="meta">簽署人：${esc(s.signerName ?? '')}　簽署時間：${esc(dt(s.signedAt))}<br/>簽署 IP：${esc(s.signature.ip ?? '—')}　裝置：${esc(device(s.signature.userAgent))}</div></div>
      ${(s.coSigners ?? []).filter((c) => c.signature).map((c) => `<div class="sig"><div>共同承租人（${esc(c.name)}）簽名：</div><img src="${c.signature!.image}"/>
      <div class="meta">簽署人：${esc(c.signerName ?? '')}　簽署時間：${esc(dt(c.signedAt))}<br/>簽署 IP：${esc(c.signature!.ip ?? '—')}　裝置：${esc(device(c.signature!.userAgent))}</div></div>`).join('')}
      <script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  }

  const steps: [string, string | null, typeof Send][] = s ? [
    ['發送簽署連結', s.sentAt, Send],
    ['租客開啟連結', s.viewedAt, Eye],
    ['租客簽名完成', s.signedAt, FileSignature],
  ] : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-bold text-gray-800">線上簽約紀錄</h2>
            {s && <p className="text-xs text-gray-400">{s.room}・{s.tenantName}</p>}
          </div>
          <button onClick={onClose} className="text-gray-400"><X className="w-5 h-5" /></button>
        </div>
        {!s ? (
          <div className="p-10 text-center text-sm text-gray-400">載入中...</div>
        ) : (
          <div className="p-5 overflow-y-auto space-y-5">
            <div className={`inline-flex items-center gap-1.5 text-sm px-3 py-1 rounded-full ${SIGN_STATUS[s.status].cls}`}>
              {s.status === 'SIGNED' ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}{SIGN_STATUS[s.status].label}
            </div>

            <ol className="relative border-l-2 border-gray-100 ml-2 space-y-4">
              {steps.map(([label, at, Icon]) => (
                <li key={label} className="ml-5">
                  <span className={`absolute -left-[11px] w-5 h-5 rounded-full flex items-center justify-center ${at ? 'bg-brand text-white' : 'bg-gray-100 text-gray-300'}`}>
                    <Icon className="w-3 h-3" />
                  </span>
                  <div className={`text-sm ${at ? 'text-gray-800' : 'text-gray-400'}`}>{label}</div>
                  <div className="text-xs text-gray-400">{at ? dt(at) : '尚未'}</div>
                </li>
              ))}
            </ol>

            {s.status !== 'SIGNED' && (
              <div className="bg-warm rounded-xl p-3 space-y-2">
                {s.signUrl && (
                  <div className="flex gap-2 items-center">
                    <input readOnly value={s.signUrl} className="input text-xs flex-1" />
                    <button onClick={() => { navigator.clipboard.writeText(s.signUrl!); setCopied(true); }} className="btn-secondary text-xs flex items-center gap-1">
                      {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}複製連結
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-gray-500">{s.tenantLineBound ? '租客已綁定 LINE，可直接重新發送。' : '租客還沒綁定 LINE，請複製連結用其他方式傳給租客。'}</span>
                  <button onClick={onResend} className="btn-primary text-xs flex items-center gap-1 whitespace-nowrap"><Send className="w-3.5 h-3.5" />{s.sentAt ? '重新發送' : '發送簽署邀請'}</button>
                </div>
              </div>
            )}

            {!!s.coSigners?.length && (
              <div className="border border-gray-100 rounded-xl p-4 space-y-3">
                <div>
                  <div className="text-sm font-medium text-gray-700">共同承租人簽署</div>
                  <p className="text-xs text-gray-400">每位共同承租人各有自己的連結，請複製後傳給本人；簽完會通知你。</p>
                </div>
                {s.coSigners.map((c) => (
                  <div key={c.id} className="border-t border-gray-50 pt-3 first:border-0 first:pt-0 space-y-2" data-cosigner={c.name}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm text-gray-800">{c.name}{c.phone && <span className="text-xs text-gray-400 ml-2">{c.phone}</span>}{c.removed && <span className="text-xs text-gray-400 ml-2">（已從名單移除，保留簽署存證）</span>}</div>
                      <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${CO_STATUS[c.status].cls}`}>{CO_STATUS[c.status].label}</span>
                    </div>
                    {c.signature ? (
                      <div className="flex items-center gap-3">
                        <img src={c.signature.image} alt={`${c.name} 簽名`} className="h-14 border border-gray-100 rounded" />
                        <div className="text-xs text-gray-500 space-y-0.5">
                          <div>簽署人：{c.signerName}・{dt(c.signedAt)}</div>
                          <div>IP <span className="font-mono">{c.signature.ip ?? '—'}</span>・{device(c.signature.userAgent)}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2 items-center">
                        <input readOnly value={c.signUrl} className="input text-xs flex-1" />
                        <button onClick={() => { navigator.clipboard.writeText(c.signUrl); setCoCopied(c.id); }} className="btn-secondary text-xs flex items-center gap-1 whitespace-nowrap">
                          {coCopied === c.id ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}複製
                        </button>
                        <button title="舊連結會失效" onClick={async () => {
                          if (!confirm(`重新產生 ${c.name} 的簽署連結？舊連結會失效。`)) return;
                          const r = await api.post(`/contracts/${contractId}/co-signers/${c.id}/reset`);
                          setS({ ...s, coSigners: r.data.coSigners }); setCoCopied(null);
                        }} className="btn-secondary text-xs whitespace-nowrap">重產</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {s.signature && (
              <>
                <div className="border border-gray-100 rounded-xl p-4">
                  <div className="text-xs text-gray-400 mb-2">乙方（承租人）手寫簽名</div>
                  <img src={s.signature.image} alt="租客簽名" className="max-h-28 mx-auto" />
                  <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                    <div><span className="text-gray-400">簽署人</span><div className="text-gray-700">{s.signerName}</div></div>
                    <div><span className="text-gray-400">簽署時間</span><div className="text-gray-700">{dt(s.signedAt)}</div></div>
                    <div><span className="text-gray-400">簽署 IP</span><div className="text-gray-700 font-mono">{s.signature.ip ?? '—'}</div></div>
                    <div><span className="text-gray-400">裝置</span><div className="text-gray-700">{device(s.signature.userAgent)}</div></div>
                  </div>
                </div>
                {s.signature.document && (
                  <details className="border border-gray-100 rounded-xl">
                    <summary className="px-4 py-3 text-sm text-brand cursor-pointer">檢視簽署當下的租約全文</summary>
                    <pre className="px-4 pb-4 text-xs text-gray-600 whitespace-pre-wrap font-sans leading-loose max-h-80 overflow-y-auto">{s.signature.document}</pre>
                  </details>
                )}
                <button onClick={print} className="btn-primary w-full flex items-center justify-center gap-1.5"><Printer className="w-4 h-4" />列印／另存 PDF（含簽名）</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
