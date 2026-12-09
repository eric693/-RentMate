import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { FIELDS, ImportError, ImportType, guessMapping, parseFile, processImport, template } from '../services/importService';

// 匯入會同時建立物件、房客、合約或帳單，員工要有對應的每個模組權限
const NEEDS: Record<ImportType, string[]> = { lease: ['properties', 'tenants', 'contracts'], payment: ['finance'] };
const LABEL: Record<string, string> = { properties: '房務', tenants: '租客', contracts: '合約', finance: '帳務' };

function allowed(req: AuthRequest, res: Response, type: ImportType) {
  if (type !== 'lease' && type !== 'payment') { res.status(400).json({ error: '匯入類型不正確' }); return false; }
  if (req.role === 'STAFF' && type === 'lease' && req.propertyIds?.length) {
    res.status(403).json({ error: '限定物件的員工不能匯入租約名冊（會建立新物件），請由管理員匯入' }); return false;
  }
  if (req.role === 'STAFF') {
    const lack = NEEDS[type].filter((m) => !(req.permissions ?? []).includes(m));
    if (lack.length) { res.status(403).json({ error: `匯入需要「${lack.map((m) => LABEL[m]).join('、')}」權限，請聯絡管理員` }); return false; }
  }
  return true;
}

const handle = async (res: Response, fn: () => Promise<unknown> | unknown) => {
  try { res.json(await fn()); } catch (e) {
    if (e instanceof ImportError) { res.status(400).json({ error: e.message }); return; }
    throw e;
  }
};

export async function importFields(_req: AuthRequest, res: Response) {
  res.json(FIELDS);
}

export async function parseImport(req: AuthRequest, res: Response) {
  const type = req.body?.type as ImportType;
  if (!allowed(req, res, type)) return;
  await handle(res, () => {
    const out = parseFile(String(req.body?.file ?? ''), String(req.body?.filename ?? ''));
    return { ...out, sheets: out.sheets.map((s) => ({ ...s, mapping: guessMapping(type, s.headers) })) };
  });
}

export async function previewImport(req: AuthRequest, res: Response) {
  if (!allowed(req, res, req.body?.type)) return;
  await handle(res, () => processImport(req.userId!, req.body, false));
}

export async function runImport(req: AuthRequest, res: Response) {
  if (!allowed(req, res, req.body?.type)) return;
  await handle(res, () => processImport(req.userId!, req.body, true));
}

export async function importTemplate(req: AuthRequest, res: Response) {
  const type = (req.query.type === 'payment' ? 'payment' : 'lease') as ImportType;
  const name = type === 'lease' ? '匯入範例_租約名冊.xlsx' : '匯入範例_收款紀錄.xlsx';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(template(type));
}
