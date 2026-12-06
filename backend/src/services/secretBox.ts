import crypto from 'crypto';

// 敏感設定（LINE channel secret／access token）加密保存。
// 金鑰由 SECRET_BOX_KEY（沒有就用 JWT_SECRET）衍生；換掉 JWT_SECRET 會無法解密，需要重新填寫。

function key() {
  const base = process.env.SECRET_BOX_KEY || process.env.JWT_SECRET;
  if (!base) throw new Error('缺少 JWT_SECRET，無法加密設定');
  return crypto.createHash('sha256').update(`rentmate-secret-box:${base}`).digest();
}

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

export function open(sealed: string): string | null {
  try {
    const [v, iv, tag, data] = sealed.split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** 顯示用遮罩：只露出頭尾 */
export const mask = (s: string) => (s.length <= 8 ? '••••' : `${s.slice(0, 4)}••••${s.slice(-4)}`);
