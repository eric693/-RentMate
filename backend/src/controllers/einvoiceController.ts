import { Request, Response, NextFunction } from 'express';
import * as XLSX from 'xlsx';
import { AuthRequest } from '../middleware/auth';
import * as svc from '../services/einvoice/service';
import { ProviderError } from '../services/einvoice/providers';

// 發票管理 API。錯誤訊息直接給房東看，所以 InvoiceError 一律轉成 4xx。

type H = (req: AuthRequest, res: Response) => Promise<unknown>;
const wrap = (fn: H) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof svc.InvoiceError) { res.status(e.status).json({ error: e.message }); return; }
    // 平台回的錯誤訊息（ProviderError）也直接顯示
    if (e instanceof ProviderError) { res.status(502).json({ error: e.message }); return; }
    next(e);
  }
};

const filters = (q: Request['query']): svc.ListFilter => ({
  from: typeof q.from === 'string' ? q.from : undefined,
  to: typeof q.to === 'string' ? q.to : undefined,
  status: typeof q.status === 'string' && q.status ? q.status : undefined,
  q: typeof q.q === 'string' && q.q ? q.q : undefined,
  kind: typeof q.kind === 'string' && q.kind ? q.kind : undefined,
  mode: typeof q.mode === 'string' && q.mode ? q.mode : undefined,
  contractId: typeof q.contractId === 'string' && q.contractId ? q.contractId : undefined,
});

export const getConfig = wrap(async (req) => svc.publicConfig(await svc.getConfig(req.userId!)));
export const saveConfig = wrap(async (req) => svc.publicConfig(await svc.saveConfig(req.userId!, req.body ?? {})));
export const testConfig = wrap(async (req) => svc.testConfig(req.userId!));
export const setMode = wrap(async (req) => svc.publicConfig(await svc.setMode(req.userId!, String(req.body?.mode))));
export const setAuto = wrap(async (req) => svc.publicConfig(await svc.setAuto(req.userId!, !!req.body?.on)));

export const pending = wrap(async (req) => svc.pendingGroups(req.userId!, { contractId: typeof req.query.contractId === 'string' ? req.query.contractId : undefined }));
export const list = wrap(async (req) => svc.listInvoices(req.userId!, filters(req.query)));
export const getOne = wrap(async (req) => svc.getInvoice(req.userId!, req.params.id));
export const issue = wrap(async (req) => svc.issue(req.userId!, req.authUserId, req.body ?? {}));
export const paper = wrap(async (req) => svc.recordPaper(req.userId!, req.authUserId, req.body ?? {}));
export const voidOne = wrap(async (req) => svc.voidInvoice(req.userId!, req.params.id, req.body?.reason));
export const allowance = wrap(async (req) => svc.createAllowance(req.userId!, req.params.id, req.body ?? {}));
export const voidAllowance = wrap(async (req) => svc.voidAllowance(req.userId!, req.params.aid, req.body?.reason));
export const refresh = wrap(async (req) => svc.refresh(req.userId!, req.params.id));
export const retry = wrap(async (req) => svc.retry(req.userId!, req.params.id));
export const discard = wrap(async (req) => { await svc.discard(req.userId!, req.params.id); return { ok: true }; });
export const send = wrap(async (req) => svc.sendToTenant(req.userId!, req.params.id));

export const exportList = wrap(async (req, res) => {
  const rows = await svc.exportRows(req.userId!, filters(req.query));
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 發票號碼: '（這段期間沒有發票）' }]);
  ws['!cols'] = [12, 11, 10, 8, 18, 10, 16, 16, 11, 8, 11, 8, 18, 40, 16].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '發票清冊');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const name = `發票清冊_${req.query.from ?? ''}_${req.query.to ?? ''}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(buf);
});

/** 公開：租客看發票明細（憑簽章） */
export async function publicProof(req: Request, res: Response) {
  const id = req.params.id;
  if (!svc.checkProofSig(id, String(req.query.t ?? ''))) { res.status(404).json({ error: '連結無效' }); return; }
  const p = await svc.proof(id);
  if (!p) { res.status(404).json({ error: '找不到這張發票' }); return; }
  res.json(p);
}
