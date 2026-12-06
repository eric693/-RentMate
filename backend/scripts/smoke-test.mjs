// 全系統 API 煙霧測試：建立一個臨時房東帳號、灌入測試資料，逐一呼叫所有 API
// （含新增／編輯／刪除、員工權限、租客端），最後清空並刪除臨時帳號。
// 不會碰到任何既有帳號的資料；臨時租客沒有 LINE，不會推播給真人。
//
// 用法：node scripts/smoke-test.mjs            （預設打 http://localhost:3001/api）
//       API=https://example.com/api node scripts/smoke-test.mjs
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import 'dotenv/config';

const API = process.env.API ?? 'http://localhost:3001/api';
const stamp = Date.now().toString(36);
const results = [];

async function call(method, path, { token, body, expect = [200, 201], label } = {}) {
  const started = Date.now();
  let status = 0;
  let data = null;
  try {
    const res = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    status = res.status;
    const text = await res.text();
    try { data = JSON.parse(text); } catch { data = text; }
  } catch (e) {
    data = String(e);
  }
  const ok = expect.includes(status);
  results.push({ ok, method, path: label ?? path, status, ms: Date.now() - started, error: ok ? '' : JSON.stringify(data).slice(0, 160) });
  return { status, data };
}

const id = (r) => r?.data?.id;
const today = new Date();
const ym = { year: today.getFullYear(), month: today.getMonth() + 1 };

async function main() {
  // ── 帳號 ──
  // 正式環境關閉了公開註冊，臨時帳號直接寫進資料庫
  await call('POST', '/auth/register', { body: { email: `zz-smoke-x-${stamp}`, password: 'smoke12345', name: 'x' }, expect: [403], label: '/auth/register (應關閉)' });
  await prisma.user.create({ data: { email: `zz-smoke-${stamp}`, password: await bcrypt.hash('smoke12345', 10), name: '煙霧測試' } });
  const reg = await call('POST', '/auth/login', { body: { email: `zz-smoke-${stamp}`, password: 'smoke12345' } });
  const T = reg.data.token;
  await call('POST', '/auth/login', { body: { email: `ZZ-SMOKE-${stamp}`, password: 'smoke12345' }, label: '/auth/login (大小寫不同)' });
  await call('POST', '/auth/login', { body: { email: `zz-smoke-${stamp}`, password: 'wrong' }, expect: [401], label: '/auth/login (錯誤密碼)' });
  for (let i = 0; i < 8; i++) await call('POST', '/auth/login', { body: { email: `zz-smoke-lock-${stamp}`, password: 'x' }, expect: [401, 429], label: '/auth/login (連續錯誤)' });
  await call('POST', '/auth/login', { body: { email: `zz-smoke-lock-${stamp}`, password: 'x' }, expect: [429], label: '/auth/login (錯太多次應鎖住)' });
  await call('GET', '/auth/me', { token: T });
  await call('PUT', '/auth/me', { token: T, body: { name: '煙霧測試2' } });
  await call('PUT', '/auth/me', { token: T, body: { newPassword: 'x1234567', currentPassword: 'bad' }, expect: [400], label: '/auth/me (目前密碼錯)' });
  await call('GET', '/dashboard', { token: T, label: '/dashboard (空資料)' });

  // ── 房務 ──
  const P = id(await call('POST', '/properties', { token: T, body: { name: '測試大樓', address: '台北市測試路1號' } }));
  await call('PUT', `/properties/${P}`, { token: T, body: { name: '測試大樓A', address: '台北市測試路1號' } });
  await call('GET', '/properties', { token: T });
  const U1 = id(await call('POST', `/properties/${P}/units`, { token: T, body: { unitNumber: '101', floor: '1', type: '套房', monthlyRent: '8000' } }));
  const U2 = id(await call('POST', `/properties/${P}/units`, { token: T, body: { unitNumber: '102', floor: '', monthlyRent: '9000' } }));
  const U3 = id(await call('POST', `/properties/${P}/units`, { token: T, body: { unitNumber: '103', monthlyRent: '7000' } }));
  await call('PUT', `/units/${U3}`, { token: T, body: { unitNumber: '103', floor: '1', type: '雅房', monthlyRent: '7200' } });
  await call('PUT', `/units/${U3}`, { token: T, body: { monthlyRent: 'abc' }, expect: [400], label: '/units/:id (格式錯誤)' });
  await call('GET', `/properties/${P}/units`, { token: T });

  // ── 租客 ──
  const T1 = id(await call('POST', '/tenants', { token: T, body: { name: '租客甲', phone: '0911000001' } }));
  const T2 = id(await call('POST', '/tenants', { token: T, body: { name: '租客乙', phone: '0911000002' } }));
  await call('PUT', `/tenants/${T1}`, { token: T, body: { name: '租客甲', phone: '0911000001', email: 'a@example.com' } });
  await call('GET', '/tenants', { token: T });
  const code = (await call('POST', `/tenants/${T1}/line-code`, { token: T })).data;

  // ── 合約（表單送字串數字、押金空白、繳租日 31）──
  const start = `${ym.year - 1}-${String(ym.month).padStart(2, '0')}-01`;
  const end = `${ym.year + 1}-${String(ym.month).padStart(2, '0')}-01`;
  const C1 = id(await call('POST', '/contracts', { token: T, body: { unitId: U1, tenantId: T1, startDate: start, endDate: end, monthlyRent: '8000', depositAmount: '', rentDueDay: '5', notes: '' } }));
  const C2 = id(await call('POST', '/contracts', { token: T, body: { unitId: U2, tenantId: T2, startDate: start, endDate: end, monthlyRent: '9000', depositAmount: '18000', rentDueDay: '31' } }));
  await call('POST', '/contracts', { token: T, body: { unitId: U3, tenantId: 'nope', startDate: start, endDate: end, monthlyRent: '1' }, expect: [404], label: '/contracts (他人租客)' });
  await call('GET', '/contracts', { token: T });
  await call('PUT', `/contracts/${C1}`, { token: T, body: { monthlyRent: '8100', rentDueDay: '5', notes: '測試' } });
  const sign = await call('POST', `/contracts/${C1}/sign-invite`, { token: T });
  const signToken = sign.data?.token;
  await call('GET', `/contracts/sign/${signToken}`, { label: '/contracts/sign/:token' });
  await call('GET', `/contracts/sign/${signToken}/document`, { label: '/contracts/sign/:token/document' });
  const st0 = (await call('GET', `/contracts/${C1}/signing`, { token: T, label: '/contracts/:id/signing (已開啟)' })).data;
  results.push({ ok: st0?.status === 'VIEWED' && !!st0.sentAt && !!st0.viewedAt, method: 'CHECK', path: '簽署狀態：已發送→已開啟', status: st0?.status, ms: 0, error: '' });
  await call('POST', `/contracts/sign/${signToken}`, { body: { signerName: '租客甲', agreed: true }, expect: [400], label: 'POST /contracts/sign/:token (沒簽名)' });
  // 手寫簽名（canvas PNG）；用夠大的 PNG 模擬
  const sigPng = 'data:image/png;base64,' + Buffer.alloc(2400, 7).toString('base64');
  await call('POST', `/contracts/sign/${signToken}`, { body: { signerName: '租客甲', agreed: true, signature: sigPng }, label: 'POST /contracts/sign/:token' });
  await call('POST', `/contracts/sign/${signToken}`, { body: { signerName: '租客甲', agreed: true, signature: sigPng }, expect: [400], label: 'POST /contracts/sign/:token (重複簽)' });
  const st1 = (await call('GET', `/contracts/${C1}/signing`, { token: T })).data;
  results.push({ ok: st1?.status === 'SIGNED' && st1.signature?.image === sigPng && !!st1.signature?.document && st1.signerName === '租客甲', method: 'CHECK', path: '簽署存證（簽名、租約快照）', status: st1?.status, ms: 0, error: '' });
  await call('POST', `/contracts/${C1}/compliance-check`, { token: T });

  // 租約書與範本
  await call('GET', `/contracts/${C2}/document`, { token: T });
  await call('PUT', `/contracts/${C2}/document`, { token: T, body: { body: '租約內容 {{tenantName}}' } });
  await call('POST', `/contracts/${C2}/document/preview`, { token: T, body: { body: '預覽 {{tenantName}}' } });
  await call('POST', `/contracts/${C2}/document/reset`, { token: T });
  await call('POST', `/contracts/${C2}/document/send`, { token: T, expect: [200, 400] });
  const tpl = id(await call('POST', '/contract-templates', { token: T, body: { name: '範本', body: '內容' } }));
  await call('PUT', `/contract-templates/${tpl}`, { token: T, body: { name: '範本2' } });
  await call('GET', '/contract-templates', { token: T });
  await call('DELETE', `/contract-templates/${tpl}`, { token: T });

  // 點交
  const H = id(await call('POST', `/contracts/${C1}/handovers`, { token: T, body: { type: 'MOVE_IN', items: [{ id: 'a', area: '客廳', description: '牆面', condition: 'GOOD', photos: [] }], note: '' } }));
  await call('GET', `/contracts/${C1}/handovers`, { token: T });
  await call('PUT', `/handovers/${H}`, { token: T, body: { note: '更新' } });
  const hs = await call('POST', `/handovers/${H}/send`, { token: T });
  await call('GET', `/handovers/confirm/${hs.data?.confirmToken}`, { label: '/handovers/confirm/:token' });
  await call('POST', `/handovers/confirm/${hs.data?.confirmToken}`, { body: { signerName: '租客甲' }, label: 'POST /handovers/confirm/:token' });

  // 押金退還
  await call('GET', `/contracts/${C2}/deposit-refund`, { token: T });
  await call('POST', `/contracts/${C2}/deposit-refund`, { token: T, body: { deductions: [{ description: '清潔', amount: 500, category: 'CLEANING' }], notes: '' } });
  await call('PUT', `/contracts/${C2}/deposit-refund/confirm`, { token: T });
  await call('POST', `/contracts/${C2}/deposit-refund/notify`, { token: T, expect: [200, 400] });

  // ── 租金 ──
  const recs = await call('GET', `/rent-records?year=${ym.year}&month=${ym.month}`, { token: T });
  const r1 = recs.data.find?.((r) => r.contractId === C1);
  const r2 = recs.data.find?.((r) => r.contractId === C2);
  const newRec = id(await call('POST', '/rent-records', { token: T, body: { contractId: C1, year: ym.year + 3, month: 2 } }));
  await call('POST', '/rent-records', { token: T, body: { contractId: C1, year: ym.year + 3, month: 2 }, expect: [409], label: '/rent-records (重複)' });
  await call('PUT', `/rent-records/${newRec}`, { token: T, body: { status: 'PAID', paidAmount: 8100, paymentMethod: '現金' } });
  await call('DELETE', `/rent-records/${newRec}`, { token: T });
  if (r1) await call('PUT', `/rent-records/${r1.id}/confirm`, { token: T, body: { paidAmount: r1.amount } });
  if (r2) await call('POST', `/rent-records/${r2.id}/remind`, { token: T, expect: [200, 400] });
  await call('POST', '/rent-records/mark-overdue', { token: T });
  await call('GET', '/rent-alerts/today?rentDaysBefore=7&elecDaysBefore=7', { token: T });
  await call('GET', `/stats/rent-electricity?year=${ym.year}`, { token: T });
  await call('GET', `/dorm-records?year=${ym.year}`, { token: T });
  await call('GET', `/dorm-records?year=${ym.year}&month=${ym.month}&unitId=${U1}`, { token: T });

  // ── 預付電費 ──
  await call('GET', '/prepaid/candidates', { token: T });
  await call('PUT', `/prepaid/${U1}/config`, { token: T, body: { prepaidEnabled: true, unitPrice: 5 } });
  await call('POST', `/prepaid/${U1}/topup`, { token: T, body: { amount: 1000, note: '儲值' } });
  await call('POST', `/prepaid/${U1}/usage`, { token: T, body: { kwh: 20 } });
  await call('POST', `/prepaid/${U1}/adjust`, { token: T, body: { amount: -50, note: '校正' } });
  const pr = await call('GET', `/prepaid/${U1}/records`, { token: T });
  const topupRec = pr.data?.records?.find((r) => r.type === 'TOPUP');
  await call('PUT', `/prepaid-records/${topupRec?.id}`, { token: T, body: { amount: 800 } });
  const after = await call('GET', `/prepaid/${U1}/records`, { token: T, label: '/prepaid/:unitId/records (重算後)' });
  const bal = after.data?.records?.[0]?.balanceAfter;
  results.push({ ok: bal === 800 - 100 - 50, method: 'CHECK', path: '預付電費餘額重算 (800-100-50=650)', status: bal, ms: 0, error: bal === 650 ? '' : `實際 ${bal}` });
  const adj = after.data?.records?.find((r) => r.type === 'ADJUST');
  await call('DELETE', `/prepaid-records/${adj?.id}`, { token: T });
  await call('GET', '/prepaid', { token: T });
  await call('POST', '/prepaid/check', { token: T });

  // ── 水電 ──
  await call('POST', '/utility-bills/preview', { token: T, body: { propertyId: P, totalAmount: 900, method: 'EVEN', inputs: [] } });
  const bill = id(await call('POST', '/utility-bills', { token: T, body: { propertyId: P, category: 'ELECTRICITY', periodStart: `${ym.year}-${String(ym.month).padStart(2, '0')}-01`, periodEnd: `${ym.year}-${String(ym.month).padStart(2, '0')}-02`, totalAmount: 900, method: 'EVEN', inputs: [] } }));
  const bills = await call('GET', '/utility-bills', { token: T });
  const allocs = bills.data?.find?.((b) => b.id === bill)?.allocations ?? [];
  await call('PUT', `/utility-bills/${bill}`, { token: T, body: { note: '改', allocations: allocs.map((a) => ({ id: a.id, amount: 300 })) } });
  await call('POST', `/utility-bills/${bill}/bill`, { token: T });
  await call('DELETE', `/utility-bills/${bill}`, { token: T });

  // ── 支出 ──
  const E = id(await call('POST', '/expenses', { token: T, body: { propertyId: P, category: 'REPAIR', amount: '1200', date: `${ym.year}-${String(ym.month).padStart(2, '0')}-01`, description: '修水管' } }));
  await call('PUT', `/expenses/${E}`, { token: T, body: { amount: '1300', description: '修水管2' } });
  await call('PUT', `/expenses/${E}/confirm`, { token: T });
  await call('GET', `/expenses?year=${ym.year}&month=${ym.month}`, { token: T });
  await call('GET', '/expenses/trend', { token: T });
  await call('DELETE', `/expenses/${E}`, { token: T });

  // ── 報修 ──
  const M = id(await call('POST', '/maintenance', { token: T, body: { unitId: U1, tenantId: T1, title: '冷氣不冷', description: '冷氣不冷', priority: 'HIGH' } }));
  await call('PUT', `/maintenance/${M}`, { token: T, body: { status: 'IN_PROGRESS', cost: '500' } });
  await call('GET', '/maintenance', { token: T });
  await call('POST', `/maintenance/${M}/analyze`, { token: T });
  await call('DELETE', `/maintenance/${M}`, { token: T });

  // ── 刊登 ──
  await call('GET', '/listings/vacant', { token: T });
  const L = id(await call('POST', `/listings/units/${U3}`, { token: T, body: { platform: '591', url: '', notes: '' } }));
  await call('PUT', `/listings/${L}`, { token: T, body: { status: 'CLOSED' } });
  await call('DELETE', `/listings/${L}`, { token: T });

  // ── 591 刊登包 ──
  const kit = await call('GET', `/listings/units/${U3}/kit`, { token: T });
  results.push({ ok: kit.data?.saved === false && kit.data?.info?.moveIn === '隨時' && Array.isArray(kit.data?.options?.equipment), method: 'CHECK', path: '591 刊登包預填', status: kit.status, ms: 0, error: '' });
  const ks = await call('PUT', `/listings/units/${U3}/kit`, { token: T, body: { ...kit.data?.info, kind: '雅房', rooms: 1, equipment: ['冷氣', '亂填'], depositMonths: 99, photos: ['/etc/passwd'] } });
  results.push({ ok: ks.data?.kind === '雅房' && ks.data?.equipment?.join() === '冷氣' && ks.data?.depositMonths === null && ks.data?.photos?.length === 0, method: 'CHECK', path: '591 刊登包欄位過濾', status: JSON.stringify(ks.data ?? {}).slice(0, 60), ms: 0, error: '' });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await call('POST', `/listings/units/${U3}/photos`, { token: T, body: { image: 'not-an-image' }, expect: [400], label: '/listings/units/:id/photos (格式錯)' });
  const ph = await call('POST', `/listings/units/${U3}/photos`, { token: T, body: { image: png } });
  const photo = ph.data?.photos?.[0];
  const served = photo ? await fetch(API + photo).then((r) => r.headers.get('content-type')).catch(() => '') : '';
  results.push({ ok: !!photo && String(served).startsWith('image/'), method: 'CHECK', path: '591 照片上傳並可經 /api 讀取', status: served || 'none', ms: 0, error: '' });
  if (photo) {
    await call('DELETE', `/listings/units/${U3}/photos`, { token: T, body: { path: '/uploads/listings/nope.png' }, expect: [404], label: '/listings/units/:id/photos (不存在)' });
    const pd = await call('DELETE', `/listings/units/${U3}/photos`, { token: T, body: { path: photo } });
    results.push({ ok: pd.data?.photos?.length === 0, method: 'CHECK', path: '591 照片刪除', status: pd.status, ms: 0, error: '' });
  }

  // ── 房務檔案＋訊息中心 ──
  await call('POST', '/property-files', { token: T, body: { propertyId: P, data: 'data:application/x-msdownload;base64,TVo=' }, expect: [400], label: '/property-files (不支援的格式)' });
  await call('POST', '/property-files', { token: T, body: { propertyId: 'nope', data: png }, expect: [404], label: '/property-files (別人的物件)' });
  const pf = await call('POST', '/property-files', { token: T, body: { propertyId: P, unitId: U1, name: '屋況.png', data: png } });
  results.push({ ok: pf.data?.category === 'PHOTO' && pf.data?.unitNumber === '101' && /^\/api\/uploads\/files\/\d+-[0-9a-f]{32}\.png$/.test(pf.data?.url ?? ''), method: 'CHECK', path: '房務照片上傳（自動分類、亂數檔名）', status: pf.data?.url ?? 'none', ms: 0, error: '' });
  const pdf = await call('POST', '/property-files', { token: T, body: { propertyId: P, name: '管理公告.pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' } });
  results.push({ ok: pdf.data?.category === 'DOC' && pdf.data?.unitId === null, method: 'CHECK', path: '房務文件上傳（整棟共用）', status: pdf.status, ms: 0, error: '' });
  const pfServed = pf.data?.url ? await fetch(API + pf.data.url.replace(/^\/api/, '')).then((r) => r.status).catch(() => 0) : 0;
  results.push({ ok: pfServed === 200, method: 'CHECK', path: '房務檔案可經 /api/uploads 讀取', status: pfServed, ms: 0, error: '' });
  await call('PUT', `/property-files/${pf.data?.id}`, { token: T, body: { name: '101 屋況', category: 'NOTICE', unitId: null } });
  await call('PUT', `/property-files/${pf.data?.id}`, { token: T, body: { unitId: 'nope' }, expect: [400], label: '/property-files/:id (房間不屬於物件)' });
  const pfl = await call('GET', `/property-files?propertyId=${P}`, { token: T });
  results.push({ ok: pfl.data?.length === 2 && pfl.data.some((f) => f.name === '101 屋況' && f.category === 'NOTICE' && f.unitId === null), method: 'CHECK', path: '房務檔案清單與修改', status: pfl.data?.length, ms: 0, error: '' });
  const rc = await call('GET', '/messages/recipients', { token: T });
  results.push({ ok: rc.data?.some((x) => x.id === T1 && x.active && x.unitNumber === '101' && x.lineBound === false), method: 'CHECK', path: '訊息收件人（含房號、LINE 綁定）', status: rc.data?.length, ms: 0, error: '' });
  await call('POST', '/messages', { token: T, body: { tenantIds: [], text: 'x' }, expect: [400], label: '/messages (沒選收件人)' });
  await call('POST', '/messages', { token: T, body: { tenantIds: [T1], text: '  ' }, expect: [400], label: '/messages (沒內容)' });
  await call('POST', '/messages', { token: T, body: { tenantIds: ['nope'], text: 'x' }, expect: [404], label: '/messages (別人的租客)' });
  const ms = await call('POST', '/messages', { token: T, body: { tenantIds: [T1, T2], text: '{{姓名}} 您好，{{房號}} 明天停水', fileIds: [pf.data?.id, pdf.data?.id] } });
  results.push({ ok: ms.data?.total === 2 && ms.data?.sent === 0 && ms.data?.notSent?.length === 2, method: 'CHECK', path: '發訊息（未綁 LINE 列為未送達）', status: JSON.stringify(ms.data ?? {}).slice(0, 60), ms: 0, error: '' });
  const mh = await call('GET', '/messages', { token: T });
  const mb = mh.data?.[0];
  results.push({ ok: mb?.recipients?.length === 2 && mb.attachments?.length === 2 && mb.recipients.some((x) => /^租客甲 您好，測試大樓\S* 101 明天停水$/.test(x.text)), method: 'CHECK', path: '發送紀錄（個人化、附件）', status: mh.data?.length, ms: 0, error: '' });
  await call('DELETE', `/property-files/${pdf.data?.id}`, { token: T });
  await call('DELETE', `/property-files/${pdf.data?.id}`, { token: T, expect: [404], label: '/property-files/:id (已刪除)' });
  await call('DELETE', `/property-files/${pf.data?.id}`, { token: T });
  const ch = await call('GET', '/dashboard/charts', { token: T });
  results.push({ ok: ch.data?.occupancy?.length === 2 && ch.data?.incomeExpense?.length === 12 && ch.data?.contractExpiry?.length === 12 && Array.isArray(ch.data?.byProperty), method: 'CHECK', path: '總覽圖表資料', status: ch.status, ms: 0, error: '' });

  // ── 行事曆 ──
  const day = new Date(Date.now() + 3 * 864e5);
  await call('POST', '/calendar/events', { token: T, body: { title: '', startAt: day.toISOString() }, expect: [400], label: '/calendar/events (沒標題)' });
  await call('POST', '/calendar/events', { token: T, body: { title: 'x', startAt: day.toISOString(), unitId: 'nope' }, expect: [400], label: '/calendar/events (別人的房間)' });
  const ev = await call('POST', '/calendar/events', { token: T, body: { title: '帶看 101', type: 'VIEWING', startAt: day.toISOString(), unitId: U1, remindMinutes: 60, notifyTenant: true } });
  results.push({ ok: ev.data?.propertyId === P && ev.data?.tenantId === T1 && ev.data?.notifyTenant === true, method: 'CHECK', path: '行程選房間自動帶入物件與現任租客', status: ev.status, ms: 0, error: '' });
  const moved = new Date(day.getTime() + 2 * 864e5);
  const evm = await call('PUT', `/calendar/events/${ev.data?.id}`, { token: T, body: { startAt: moved.toISOString() } });
  results.push({ ok: evm.data?.title === '帶看 101' && new Date(evm.data?.startAt).getTime() === moved.getTime() && evm.data?.remindMinutes === 60, method: 'CHECK', path: '拖曳改日期保留其他欄位', status: evm.status, ms: 0, error: '' });
  await call('PUT', `/calendar/events/${ev.data?.id}`, { token: T, body: { done: true } });
  const from = new Date(Date.now() - 40 * 864e5).toISOString();
  const to = new Date(Date.now() + 50 * 864e5).toISOString();
  const sch = await call('GET', `/calendar/schedule?from=${from}&to=${to}`, { token: T });
  results.push({ ok: sch.data?.some((i) => i.kind === 'EVENT' && i.done && i.room) && sch.data?.some((i) => i.kind === 'RENT'), method: 'CHECK', path: '行事曆含自訂行程與收租', status: sch.data?.length, ms: 0, error: '' });
  await call('GET', '/calendar/schedule?from=x&to=y', { token: T, expect: [400], label: '/calendar/schedule (日期錯)' });
  await call('DELETE', `/calendar/events/${ev.data?.id}`, { token: T });
  await call('DELETE', `/calendar/events/${ev.data?.id}`, { token: T, expect: [404], label: '/calendar/events/:id (已刪除)' });

  // ── LINE 設定（只測驗證，不呼叫 LINE）──
  const ls = await call('GET', '/settings/line', { token: T });
  results.push({ ok: ['OWN', 'SYSTEM', 'NONE'].includes(ls.data?.mode) && /\/api\/line\/webhook$/.test(ls.data?.systemWebhookUrl ?? ''), method: 'CHECK', path: 'LINE 設定狀態', status: ls.data?.mode, ms: 0, error: '' });
  await call('PUT', '/settings/line', { token: T, body: { channelId: 'abc', channelSecret: 'x', accessToken: 'y' }, expect: [400], label: '/settings/line (Channel ID 錯)' });
  await call('PUT', '/settings/line', { token: T, body: { channelId: '2001234567', channelSecret: 'x', accessToken: 'y' }, expect: [400], label: '/settings/line (secret 錯)' });
  await call('PUT', '/settings/line', { token: T, body: { channelId: '2001234567', channelSecret: '0123456789abcdef0123456789abcdef', accessToken: 'short' }, expect: [400], label: '/settings/line (token 太短)' });
  await call('POST', '/line/webhook/nope', { body: { events: [] }, expect: [404], label: '/line/webhook/:key (不存在)' });
  await call('POST', '/line/webhook', { body: { events: [] }, expect: [401], label: '/line/webhook (簽章錯)' });
  // ── LINE 自動通知開關、抄表、收據 ──
  const aus = await call('GET', '/settings/automation', { token: T });
  results.push({ ok: Array.isArray(aus.data?.items) && aus.data.items.length >= 10 && aus.data.items.find((i) => i.key === 'meter')?.on === false && aus.data.items.find((i) => i.key === 'receipt')?.on === true, method: 'CHECK', path: '自動通知預設值', status: aus.data?.items?.length, ms: 0, error: '' });
  await call('PUT', '/settings/automation', { token: T, body: { flags: { meter: true } }, expect: [400], label: '/settings/automation (抄表沒電價)' });
  await call('PUT', '/settings/automation', { token: T, body: { meterPrice: 500 }, expect: [400], label: '/settings/automation (電價錯)' });
  await call('PUT', '/settings/automation', { token: T, body: { meterDay: 40 }, expect: [400], label: '/settings/automation (抄表日錯)' });
  const au2 = await call('PUT', '/settings/automation', { token: T, body: { flags: { receipt: false, meter: true, bogus: true }, meterPrice: 5.5, moveInGuide: [{ title: 'Wi-Fi', body: 'abc' }, { title: '', body: 'x' }] } });
  results.push({ ok: au2.data?.items.find((i) => i.key === 'receipt')?.on === false && au2.data?.items.find((i) => i.key === 'meter')?.on === true && au2.data?.meterPrice === 5.5 && au2.data?.moveInGuide?.length === 1, method: 'CHECK', path: '自動通知開關儲存', status: au2.status, ms: 0, error: '' });
  await call('POST', '/settings/automation/preview', { token: T, body: { kind: 'x' }, expect: [400], label: '/settings/automation/preview (類型錯)' });
  const mrl = await call('GET', '/meter-readings', { token: T });
  results.push({ ok: Array.isArray(mrl.data?.readings) && Array.isArray(mrl.data?.units), method: 'CHECK', path: '抄表紀錄列表', status: mrl.status, ms: 0, error: '' });
  await call('POST', '/meter-readings', { token: T, body: { unitId: U1, reading: 'abc' }, expect: [400], label: '/meter-readings (度數錯)' });
  const mr1 = await call('POST', '/meter-readings', { token: T, body: { unitId: U1, reading: '1000' }, expect: [201] });
  await call('POST', `/meter-readings/${mr1.data?.id}/confirm`, { token: T });
  await call('POST', `/meter-readings/${mr1.data?.id}/confirm`, { token: T, expect: [400], label: '/meter-readings/:id/confirm (已確認)' });
  await call('POST', '/meter-readings', { token: T, body: { unitId: U1, reading: '900' }, expect: [400], label: '/meter-readings (比上次小)' });
  const mr2 = await call('POST', '/meter-readings', { token: T, body: { unitId: U1, reading: '1100' }, expect: [201] });
  results.push({ ok: mr2.data?.kwh === 100 && mr2.data?.amount === 550, method: 'CHECK', path: '抄表用量 × 電價', status: mr2.data?.amount, ms: 0, error: '' });
  await call('POST', `/meter-readings/${mr2.data?.id}/reject`, { token: T });
  await call('PUT', '/settings/automation', { token: T, body: { flags: { receipt: true, meter: false } } });
  await call('GET', '/receipts/nope?t=abc', { expect: [404], label: '/receipts/:id (簽章錯)' });
  const ur = await call('GET', '/messages/unread', { token: T });
  results.push({ ok: typeof ur.data?.count === 'number', method: 'CHECK', path: '未讀租客回覆數', status: ur.data?.count, ms: 0, error: '' });
  await call('POST', '/messages/read', { token: T, body: {} });

  // ── 金流對帳 ──
  await call('GET', `/contracts/${C2}/virtual-account`, { token: T });
  await call('POST', '/payments/simulate', { token: T, body: { contractId: C2, amount: 1234 }, expect: [200, 403] });
  await call('GET', '/payments/unmatched', { token: T });
  // 透過虛擬帳號入帳會自動對到該合約（金額不足記為部分繳納）；已銷帳的入帳不可刪
  const all = await call('GET', '/payments', { token: T });
  const pay = (Array.isArray(all.data) ? all.data : all.data?.payments ?? []).find((x) => x.contractId === C2);
  results.push({ ok: !!pay && ['MATCHED', 'MANUAL'].includes(pay.status), method: 'CHECK', path: '虛擬帳號入帳自動銷帳', status: pay?.status ?? 'none', ms: 0, error: pay ? '' : '找不到入帳' });
  if (pay) {
    await call('GET', `/payments/${pay.id}/suggestions`, { token: T });
    await call('DELETE', `/payments/${pay.id}`, { token: T, expect: [400], label: '/payments/:id (已銷帳不可刪)' });
  }
  await call('GET', '/payments', { token: T });

  // ── 租客回報已轉帳（付款連結 /pay/:token）──
  await call('PUT', '/settings/bank-info', { token: T, body: { bankInfo: '測試銀行 999\n帳號 123' } });
  const link = await call('GET', `/tenants/${T2}/pay-link`, { token: T });
  const PT = link.data?.token;
  const page = await call('GET', `/pay/${PT}`);
  results.push({ ok: page.data?.bankInfo === '測試銀行 999\n帳號 123', method: 'CHECK', path: '付款頁顯示收款帳戶', status: page.status, ms: 0, error: '' });
  await call('GET', '/pay/not-a-real-token', { expect: [404], label: '/pay/:token (無效連結)' });
  const today8 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
  await call('POST', `/pay/${PT}/report`, { body: { amount: 0, transferDate: today8 }, expect: [400], label: '/pay/:token/report (金額錯)' });
  await call('POST', `/pay/${PT}/report`, { body: { amount: 100, transferDate: today8, last5: '12' }, expect: [400], label: '/pay/:token/report (末五碼錯)' });
  const futRec = id(await call('POST', '/rent-records', { token: T, body: { contractId: C2, year: ym.year + 3, month: 3 } }));
  await call('POST', `/pay/${PT}/report`, { body: { rentRecordId: futRec, amount: 9000, transferDate: today8, last5: '12345', note: '煙霧測試' } });
  const pend = await call('GET', '/transfer-reports?status=PENDING', { token: T });
  const rep = (pend.data ?? []).find?.((r) => r.rentRecord?.id === futRec);
  results.push({ ok: !!rep && rep.last5 === '12345', method: 'CHECK', path: '轉帳回報出現在待確認', status: rep ? 'found' : 'none', ms: 0, error: '' });
  if (rep) {
    const conf = await call('POST', `/transfer-reports/${rep.id}/confirm`, { token: T });
    results.push({ ok: conf.data?.rentStatus === 'PAID', method: 'CHECK', path: '確認入帳 → 租金單已繳', status: conf.data?.rentStatus ?? conf.status, ms: 0, error: '' });
    await call('POST', `/transfer-reports/${rep.id}/confirm`, { token: T, expect: [404], label: '/transfer-reports/:id/confirm (重複確認)' });
  }
  await call('POST', `/pay/${PT}/report`, { body: { amount: 50, transferDate: today8 } });
  const pend2 = await call('GET', '/transfer-reports?status=PENDING', { token: T });
  const rep2 = (pend2.data ?? [])[0];
  if (rep2) await call('POST', `/transfer-reports/${rep2.id}/reject`, { token: T, body: { reason: '測試退回' } });
  const page2 = await call('GET', `/pay/${PT}`);
  const sts = (page2.data?.reports ?? []).map((r) => r.status).sort().join(',');
  results.push({ ok: sts === 'CONFIRMED,REJECTED', method: 'CHECK', path: '付款頁回報紀錄狀態', status: sts || 'none', ms: 0, error: '' });

  // ── 合約虛擬帳號／帳單／匯入對帳單 ──
  const vaNo = String(Date.now()).slice(-12).padStart(14, '9');
  await call('PUT', `/contracts/${C2}/bank-account`, { token: T, body: { bank: 'FUBON', accountNumber: '12' }, expect: [400], label: '/contracts/:id/bank-account (帳號錯)' });
  await call('PUT', `/contracts/${C2}/bank-account`, { token: T, body: { bank: 'FUBON', accountNumber: vaNo } });
  await call('PUT', `/contracts/${C1}/bank-account`, { token: T, body: { bank: 'ESUN', accountNumber: vaNo }, expect: [409], label: '/contracts/:id/bank-account (帳號重複)' });
  const cl = await call('GET', '/contracts', { token: T });
  const c2va = (cl.data ?? []).find?.((c) => c.id === C2)?.virtualAccount;
  results.push({ ok: c2va?.accountNumber === vaNo && c2va?.bankCode === '012', method: 'CHECK', path: '合約列表帶出虛擬帳號', status: c2va?.provider ?? 'none', ms: 0, error: '' });
  const st = await call('GET', `/contracts/${C2}/statement`, { token: T });
  results.push({ ok: String(st.data?.text ?? '').includes(vaNo) && String(st.data?.text ?? '').includes('/pay/'), method: 'CHECK', path: '帳單含虛擬帳號與付款連結', status: st.status, ms: 0, error: '' });
  await call('POST', `/contracts/${C2}/statement/send`, { token: T });
  await call('POST', '/statements/send-all', { token: T });
  const doc = await call('GET', `/contracts/${C2}/document`, { token: T, expect: [200, 404] });
  if (doc.status === 200) results.push({ ok: String(doc.data?.rendered ?? '').includes(vaNo), method: 'CHECK', path: '租約書帶出匯款帳號', status: 200, ms: 0, error: '' });
  const page3 = await call('GET', `/pay/${PT}`);
  results.push({ ok: String(page3.data?.bankInfo ?? '').includes(vaNo), method: 'CHECK', path: '付款頁顯示虛擬帳號', status: page3.status, ms: 0, error: '' });

  // 租客先回報一筆（金額＋末五碼），對帳單裡出現相符的入帳應自動確認
  await call('POST', `/pay/${PT}/report`, { body: { amount: 4321, transferDate: today8, last5: '54321' } });
  const roc = (d) => `${d.getFullYear() - 1911}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  const csv = [
    '台北富邦銀行 存款交易明細',
    '交易日期,摘要,支出金額,存入金額,餘額,備註',
    `${roc(new Date())},跨行轉入,,"5,000","105,000",虛擬帳號${vaNo}`,
    `${roc(new Date())},提款,"1,000",,"104,000",`,
    `${roc(new Date())},轉入,,"4,321","108,321",0081234554321 陳租客`,
    `${roc(new Date())},轉入,,777,"109,098",不明款項`,
  ].join('\r\n');
  const iconv = (await import('iconv-lite')).default;
  const file = iconv.encode(csv, 'big5').toString('base64');
  const pv = await call('POST', '/payments/import/preview', { token: T, body: { file, filename: 'fubon.csv' } });
  results.push({ ok: pv.data?.headerRow === 1 && pv.data?.mapping?.credit === 3 && pv.data?.mapping?.date === 0 && (pv.data?.headers ?? []).includes('摘要'), method: 'CHECK', path: '對帳單預覽（Big5、表頭偵測）', status: JSON.stringify(pv.data?.mapping ?? {}).slice(0, 80), ms: 0, error: '' });
  const imp = await call('POST', '/payments/import', { token: T, body: { file, filename: 'fubon.csv', bank: 'FUBON', headerRow: pv.data?.headerRow, mapping: pv.data?.mapping } });
  const rs = (imp.data?.results ?? []).map((r) => r.result).join(',');
  results.push({ ok: imp.data?.summary?.total === 3 && /^(MATCHED|PARTIAL),REPORT,UNMATCHED$/.test(rs), method: 'CHECK', path: '匯入對帳單：虛擬帳號／回報／未匹配', status: rs || 'none', ms: 0, error: JSON.stringify(imp.data?.results ?? imp.data).slice(0, 160) });
  const imp2 = await call('POST', '/payments/import', { token: T, body: { file, filename: 'fubon.csv', bank: 'FUBON', headerRow: pv.data?.headerRow, mapping: pv.data?.mapping } });
  results.push({ ok: imp2.data?.summary?.duplicate === 3, method: 'CHECK', path: '重複匯入不重複入帳', status: imp2.data?.summary?.duplicate ?? 'none', ms: 0, error: '' });
  const un = await call('GET', '/payments/unmatched', { token: T });
  const orphan = (un.data ?? []).find?.((p) => Number(p.amount) === 777);
  results.push({ ok: !!orphan, method: 'CHECK', path: '未匹配款項出現在對帳中心', status: orphan ? 'found' : 'none', ms: 0, error: '' });
  if (orphan) await call('GET', `/payments/${orphan.id}/suggestions`, { token: T });
  await call('DELETE', `/contracts/${C2}/bank-account`, { token: T });

  // ── 富邦虛擬帳號規則：自動配發＋檢查碼 ──
  const vaPre = '9' + String(Date.now()).slice(-4);
  const cd = (body) => String((10 - [...body].reduce((s, d, i) => s + Number(d) * [1, 3, 7][i % 3], 0) % 10) % 10); // MOD10C，權數 1,3,7
  await call('PUT', '/settings/va-config/fubon', { token: T, body: { prefix: '1', length: 14 }, expect: [400], label: '/settings/va-config/fubon (代號錯)' });
  await call('PUT', '/settings/va-config/fubon', { token: T, body: { prefix: vaPre, length: 14, checkMethod: 'MOD10C' }, expect: [400], label: '/settings/va-config/fubon (缺權數)' });
  const vc = await call('PUT', '/settings/va-config/fubon', { token: T, body: { prefix: vaPre, length: 14, checkMethod: 'MOD10C', weights: '1,3,7', nextSerial: 5 } });
  const body5 = vaPre + '5'.padStart(8, '0');
  results.push({ ok: vc.data?.next === body5 + cd(body5), method: 'CHECK', path: '富邦規則：下一組帳號與檢查碼', status: vc.data?.next ?? 'none', ms: 0, error: '' });
  const badCd = body5 + String((Number(cd(body5)) + 1) % 10);
  await call('PUT', `/contracts/${C1}/bank-account`, { token: T, body: { bank: 'FUBON', accountNumber: badCd }, expect: [400], label: '/contracts/:id/bank-account (檢查碼錯)' });
  await call('PUT', `/contracts/${C1}/bank-account`, { token: T, body: { bank: 'FUBON', accountNumber: '12345678901234' }, expect: [400], label: '/contracts/:id/bank-account (企業代號不符)' });
  const au = await call('POST', `/contracts/${C1}/bank-account/auto`, { token: T, body: { bank: 'FUBON' } });
  results.push({ ok: au.data?.accountNumber === body5 + cd(body5) && au.data?.bankCode === '012', method: 'CHECK', path: '自動配發富邦虛擬帳號', status: au.data?.accountNumber ?? au.status, ms: 0, error: '' });
  await call('POST', `/contracts/${C1}/bank-account/auto`, { token: T, body: { bank: 'FUBON' }, expect: [409], label: '/contracts/:id/bank-account/auto (已有帳號)' });
  const vc2 = await call('GET', '/settings/va-config/fubon', { token: T });
  results.push({ ok: vc2.data?.nextSerial === 6, method: 'CHECK', path: '配發後流水號遞增', status: vc2.data?.nextSerial ?? 'none', ms: 0, error: '' });
  await call('DELETE', `/contracts/${C1}/bank-account`, { token: T });
  await call('DELETE', '/settings/va-config/fubon', { token: T });

  // ── 報表／分析 ──
  for (const p of ['/calendar', '/collection-workbench', '/finance-overview', '/roi', `/tax-export/precheck?year=${ym.year}`, '/rent-comps', `/units/${U1}/pricing`, '/tenant-credit', `/tenants/${T1}/credit`]) {
    await call('GET', p, { token: T });
  }
  await call('GET', `/tax-export?year=${ym.year}`, { token: T });
  await call('GET', '/dashboard', { token: T });

  // ── AI ──
  await call('POST', '/ai/assistant', { token: T, body: { messages: [{ role: 'user', content: '這個月收了多少租金？請簡短回答' }] } });
  await call('GET', '/ai/insights', { token: T });
  await call('POST', '/ai/draft-clauses', { token: T, body: { propertyType: '套房', monthlyRent: 8000, petAllowed: false, notes: '' } });

  // ── 設定／通知 ──
  await call('GET', '/settings/reminder', { token: T });
  await call('PUT', '/settings/reminder', { token: T, body: { enabled: true, daysBefore: 3, remindOnDue: true, overdueEnabled: true, overdueInterval: 3 } });
  await call('POST', '/settings/reminder/trigger', { token: T });
  await call('GET', '/notification-rules', { token: T });
  await call('PUT', '/notification-rules/RENT_DUE', { token: T, body: { enabled: true, hour: 9, minute: 0, daysBefore: [3] } });
  await call('POST', '/notification-rules/RENT_DUE/trigger', { token: T });
  await call('GET', '/line/binding', { token: T });
  await call('POST', '/line/binding/generate', { token: T });
  await call('DELETE', '/line/binding', { token: T });
  await call('GET', '/line/tenants', { token: T });

  // ── 租客端 ──
  await call('GET', '/tenant/auth/config');
  const tl = await call('POST', '/tenant/auth/login', { body: { bindingCode: code?.code ?? code?.bindingCode } });
  const TT = tl.data?.token;
  for (const p of ['/tenant/me', '/tenant/contracts', '/tenant/rent-records', '/tenant/payment-info', '/tenant/maintenance', '/tenant/handovers', '/tenant/credit']) {
    await call('GET', p, { token: TT, label: `${p} (租客)` });
  }
  await call('POST', '/tenant/maintenance', { token: TT, body: { title: '燈壞了', description: '房間燈不亮', photos: [] }, label: 'POST /tenant/maintenance (租客)' });
  await call('GET', '/properties', { token: TT, expect: [401], label: '/properties (租客 token 應被拒)' });

  // ── 員工帳號與權限 ──
  await call('GET', '/users/modules', { token: T });
  const S = id(await call('POST', '/users', { token: T, body: { email: `zz-smoke-staff-${stamp}`, password: 'staff12345', name: '員工', permissions: ['finance'] } }));
  await call('GET', '/users', { token: T });
  const ST = (await call('POST', '/auth/login', { body: { email: `zz-smoke-staff-${stamp}`, password: 'staff12345' }, label: '/auth/login (員工)' })).data?.token;
  await call('GET', '/rent-alerts/today', { token: ST, label: '/rent-alerts/today (員工有權限)' });
  await call('GET', '/dorm-records', { token: ST, label: '/dorm-records (員工有權限)' });
  await call('GET', '/properties', { token: ST, expect: [403], label: '/properties (員工無權限)' });
  await call('POST', '/messages', { token: ST, body: { tenantIds: [T1], text: 'x' }, expect: [403], label: '/messages (員工無租客權限)' });
  await call('GET', '/property-files', { token: ST, expect: [403], label: '/property-files (員工無房務權限)' });
  await call('GET', '/users', { token: ST, expect: [403], label: '/users (員工非管理員)' });
  await call('PUT', `/users/${S}`, { token: T, body: { active: false } });
  await call('GET', '/rent-alerts/today', { token: ST, expect: [401], label: '/rent-alerts/today (員工已停用)' });
  await call('DELETE', `/users/${S}`, { token: T });

  // ── 續約 ──
  await call('POST', `/contracts/${C1}/renew`, { token: T, body: { monthlyRent: -5 }, expect: [400], label: '/contracts/:id/renew (租金錯)' });
  await call('POST', `/contracts/${C1}/renew`, { token: T, body: { months: 99 }, expect: [400], label: '/contracts/:id/renew (租期錯)' });
  await call('POST', '/contracts/nope/renew', { token: T, body: {}, expect: [400], label: '/contracts/:id/renew (不存在)' });
  const rn = await call('POST', `/contracts/${C1}/renew`, { token: T, body: { monthlyRent: 8300, sendInvite: true }, expect: [201] });
  const cl2 = await call('GET', '/contracts', { token: T });
  const oldC1 = (cl2.data ?? []).find?.((c) => c.id === C1);
  const newC1 = (cl2.data ?? []).find?.((c) => c.id === rn.data?.contractId);
  results.push({ ok: oldC1?.renewal?.id === newC1?.id && oldC1?.renewalStatus === 'RENEWED' && newC1?.status === 'PENDING' && Number(newC1?.monthlyRent) === 8300 && /\/sign\//.test(rn.data?.signUrl ?? ''), method: 'CHECK', path: '續約建立待生效新約與簽署連結', status: newC1?.status, ms: 0, error: '' });
  await call('POST', `/contracts/${C1}/renew`, { token: T, body: {}, expect: [400], label: '/contracts/:id/renew (已續約)' });
  await call('POST', `/contracts/${C1}/decline-renewal`, { token: T, body: {}, expect: [400], label: '/contracts/:id/decline-renewal (已續約)' });
  await call('POST', `/contracts/${rn.data?.contractId}/renew`, { token: T, body: {}, expect: [400], label: '/contracts/:id/renew (待生效不可再續)' });
  await call('POST', `/contracts/${C1}/renew`, { token: ST, body: {}, expect: [401, 403], label: '/contracts/:id/renew (員工已停用)' });

  // ── 連帶刪除 ──
  await call('DELETE', `/contracts/${C2}`, { token: T });
  await call('DELETE', `/tenants/${T2}`, { token: T });
  await call('DELETE', `/units/${U1}`, { token: T, label: '/units/:id (有合約、電費、報修)' });
  await call('GET', '/data/summary', { token: T });
  await call('POST', '/data/wipe', { token: T, body: { password: 'bad', confirmText: '清空全部資料' }, expect: [400], label: '/data/wipe (錯誤密碼)' });
  await call('POST', '/data/wipe', { token: T, body: { password: 'smoke12345', confirmText: '清空全部資料' } });
  const sum = (await call('GET', '/data/summary', { token: T, label: '/data/summary (清空後)' })).data;
  const left = Object.values(sum ?? {}).reduce((a, b) => a + b, 0);
  results.push({ ok: left === 0, method: 'CHECK', path: '清空後資料為 0', status: left, ms: 0, error: left === 0 ? '' : JSON.stringify(sum) });

  return reg.data?.user?.id;
}

const prisma = new PrismaClient();
let userId;
try {
  userId = await main();
} catch (e) {
  results.push({ ok: false, method: 'SCRIPT', path: '測試腳本中斷', status: 0, ms: 0, error: String(e?.stack ?? e).slice(0, 300) });
} finally {
  // 清掉臨時帳號（以及萬一中斷時留下的資料）
  const users = await prisma.user.findMany({ where: { email: { startsWith: `zz-smoke-` } }, select: { id: true } });
  for (const u of users) {
    const uid = u.id;
    const props = await prisma.property.findMany({ where: { userId: uid }, select: { id: true } });
    if (props.length) console.warn('⚠️ 腳本中斷留下資料，請用 /data/wipe 清除：', uid);
    await prisma.tenant.deleteMany({ where: { userId: uid, contracts: { none: {} } } });
    await prisma.lineBinding.deleteMany({ where: { userId: uid } });
    await prisma.reminderSetting.deleteMany({ where: { userId: uid } });
    await prisma.automationSetting.deleteMany({ where: { userId: uid } });
    if (!props.length) await prisma.user.deleteMany({ where: { OR: [{ id: uid }, { ownerId: uid }] } });
  }
  await prisma.$disconnect();
}

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? '✅' : '❌'} ${r.method.padEnd(6)} ${r.path.padEnd(52)} ${String(r.status).padStart(4)} ${String(r.ms).padStart(6)}ms ${r.error}`);
}
console.log(`\n共 ${results.length} 項，通過 ${results.length - failed.length}，失敗 ${failed.length}`);
process.exit(failed.length ? 1 : 0);
