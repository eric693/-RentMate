import { useEffect, useState } from 'react';
import { Copy, Check, ExternalLink, Send } from 'lucide-react';
import api from '../api/client';

// LINE 官方帳號：加好友、QR code、帶入綁定碼直接傳送

export interface BotInfo {
  configured: boolean;
  basicId?: string;
  displayName?: string;
  addUrl?: string;
  qrUrl?: string;
  messageUrl?: string;
}

let cache: Promise<BotInfo> | null = null;
export function useBotInfo() {
  const [info, setInfo] = useState<BotInfo | null>(null);
  useEffect(() => {
    cache ??= api.get('/line/bot-info').then((r) => r.data).catch(() => ({ configured: false }));
    cache.then(setInfo);
  }, []);
  return info;
}

/** 傳綁定碼的連結：開啟官方帳號聊天室並預先填好綁定碼 */
export const sendCodeUrl = (info: BotInfo | null, code: string) => (info?.messageUrl ? info.messageUrl + encodeURIComponent(code) : null);

/** 給租客的邀請文字（可貼到 LINE、簡訊） */
export function tenantInviteText(info: BotInfo | null, name: string, code: string) {
  const link = sendCodeUrl(info, code);
  return [
    `${name} 您好，請加入房東的 LINE 官方帳號「${info?.displayName ?? ''}」${info?.basicId ? `（${info.basicId}）` : ''}，之後繳租提醒、帳單、公告都會用 LINE 通知您。`,
    '',
    link ? `👉 點這個連結會自動帶入邀請碼，按「傳送」就完成：\n${link}` : '',
    info?.addUrl ? `或先加好友：${info.addUrl}` : '',
    `再傳送邀請碼：${code}`,
    '',
    '綁定後傳「帳單」可查應繳金額，轉帳後傳「已轉帳 金額 末五碼」即可回報。',
  ].filter((l, i, a) => l || (a[i - 1] && i < a.length - 1)).join('\n');
}

export default function LineOfficialCard({ code, compact = false }: { code?: string; compact?: boolean }) {
  const info = useBotInfo();
  const [copied, setCopied] = useState(false);
  if (!info) return null;
  if (!info.configured) {
    return <div className="text-xs text-amber-700 bg-amber-50 rounded-xl p-3">系統尚未設定 LINE 官方帳號，請聯絡系統管理員。</div>;
  }
  const link = code ? sendCodeUrl(info, code) : null;
  return (
    <div className={`flex gap-4 items-center ${compact ? '' : 'bg-white border border-gray-100 rounded-xl p-3'}`}>
      <img src={info.qrUrl} alt={`LINE 官方帳號 ${info.basicId} QR code`} className="w-24 h-24 flex-shrink-0 rounded-lg border border-gray-100" />
      <div className="min-w-0 space-y-1.5">
        <div className="text-sm text-gray-700">
          <span className="font-semibold">{info.displayName}</span>
          <button onClick={() => { navigator.clipboard.writeText(info.basicId!); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
            className="ml-2 font-mono text-xs text-gray-500 inline-flex items-center gap-1 hover:text-brand">
            {info.basicId}{copied ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
        <div className="text-xs text-gray-400">手機掃 QR code 或點下方按鈕加入好友{code ? '，再傳送綁定碼' : ''}</div>
        <div className="flex flex-wrap gap-2">
          <a href={info.addUrl} target="_blank" rel="noreferrer" className="text-xs px-3 py-1.5 rounded-lg bg-[#06C755] text-white inline-flex items-center gap-1 hover:opacity-90">
            <ExternalLink className="w-3.5 h-3.5" />加入好友
          </a>
          {link && (
            <a href={link} target="_blank" rel="noreferrer" className="text-xs px-3 py-1.5 rounded-lg border border-[#06C755] text-[#06C755] inline-flex items-center gap-1 hover:bg-green-50">
              <Send className="w-3.5 h-3.5" />開啟 LINE 並帶入綁定碼
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
