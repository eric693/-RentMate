import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { UPLOAD_DIR } from '../app';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

// 接收 data URL（data:image/png;base64,xxxx），寫入 uploads/<subdir>，回傳可公開存取的相對路徑。
export function saveBase64Image(dataUrl: string, subdir: string): string | null {
  const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  const ext = MIME_EXT[match[1]];
  if (!ext) return null;

  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) return null; // 單張上限 8MB

  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const dir = path.join(UPLOAD_DIR, subdir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), buf);
  return `/uploads/${subdir}/${name}`;
}

export function saveBase64Images(dataUrls: string[], subdir: string, max = 6): string[] {
  return dataUrls
    .slice(0, max)
    .map((d) => saveBase64Image(d, subdir))
    .filter((p): p is string => Boolean(p));
}

// 房務檔案：照片＋常見文件。檔名用 16 bytes 亂數（連結會透過 LINE 傳給租客，不能被猜到）
export const FILE_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/plain': 'txt',
};
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function saveBase64File(dataUrl: string, subdir: string): { path: string; mime: string; size: number } | { error: string } {
  const match = /^data:([\w.+-]+\/[\w.+-]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) return { error: '檔案格式不正確' };
  const mime = match[1].toLowerCase();
  const ext = FILE_MIME_EXT[mime];
  if (!ext) return { error: '只支援照片（JPG／PNG／WebP）、PDF、Word、Excel、純文字檔' };
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > MAX_FILE_BYTES) return { error: '單一檔案請在 10MB 以內' };
  if (buf.length === 0) return { error: '檔案是空的' };
  const name = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}.${ext}`;
  const dir = path.join(UPLOAD_DIR, subdir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), buf);
  return { path: `/uploads/${subdir}/${name}`, mime, size: buf.length };
}
