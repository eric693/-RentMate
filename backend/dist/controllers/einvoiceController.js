"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportList = exports.send = exports.discard = exports.retry = exports.refresh = exports.voidAllowance = exports.allowance = exports.voidOne = exports.paper = exports.issue = exports.getOne = exports.list = exports.pending = exports.setAuto = exports.setMode = exports.testConfig = exports.saveConfig = exports.getConfig = void 0;
exports.publicProof = publicProof;
const XLSX = __importStar(require("xlsx"));
const svc = __importStar(require("../services/einvoice/service"));
const providers_1 = require("../services/einvoice/providers");
const wrap = (fn) => async (req, res, next) => {
    try {
        const out = await fn(req, res);
        if (!res.headersSent)
            res.json(out ?? { ok: true });
    }
    catch (e) {
        if (e instanceof svc.InvoiceError) {
            res.status(e.status).json({ error: e.message });
            return;
        }
        // 平台回的錯誤訊息（ProviderError）也直接顯示
        if (e instanceof providers_1.ProviderError) {
            res.status(502).json({ error: e.message });
            return;
        }
        next(e);
    }
};
const filters = (q) => ({
    from: typeof q.from === 'string' ? q.from : undefined,
    to: typeof q.to === 'string' ? q.to : undefined,
    status: typeof q.status === 'string' && q.status ? q.status : undefined,
    q: typeof q.q === 'string' && q.q ? q.q : undefined,
    kind: typeof q.kind === 'string' && q.kind ? q.kind : undefined,
    mode: typeof q.mode === 'string' && q.mode ? q.mode : undefined,
    contractId: typeof q.contractId === 'string' && q.contractId ? q.contractId : undefined,
});
exports.getConfig = wrap(async (req) => svc.publicConfig(await svc.getConfig(req.userId)));
exports.saveConfig = wrap(async (req) => svc.publicConfig(await svc.saveConfig(req.userId, req.body ?? {})));
exports.testConfig = wrap(async (req) => svc.testConfig(req.userId));
exports.setMode = wrap(async (req) => svc.publicConfig(await svc.setMode(req.userId, String(req.body?.mode))));
exports.setAuto = wrap(async (req) => svc.publicConfig(await svc.setAuto(req.userId, !!req.body?.on)));
exports.pending = wrap(async (req) => svc.pendingGroups(req.userId, { contractId: typeof req.query.contractId === 'string' ? req.query.contractId : undefined }));
exports.list = wrap(async (req) => svc.listInvoices(req.userId, filters(req.query)));
exports.getOne = wrap(async (req) => svc.getInvoice(req.userId, req.params.id));
exports.issue = wrap(async (req) => svc.issue(req.userId, req.authUserId, req.body ?? {}));
exports.paper = wrap(async (req) => svc.recordPaper(req.userId, req.authUserId, req.body ?? {}));
exports.voidOne = wrap(async (req) => svc.voidInvoice(req.userId, req.params.id, req.body?.reason));
exports.allowance = wrap(async (req) => svc.createAllowance(req.userId, req.params.id, req.body ?? {}));
exports.voidAllowance = wrap(async (req) => svc.voidAllowance(req.userId, req.params.aid, req.body?.reason));
exports.refresh = wrap(async (req) => svc.refresh(req.userId, req.params.id));
exports.retry = wrap(async (req) => svc.retry(req.userId, req.params.id));
exports.discard = wrap(async (req) => { await svc.discard(req.userId, req.params.id); return { ok: true }; });
exports.send = wrap(async (req) => svc.sendToTenant(req.userId, req.params.id));
exports.exportList = wrap(async (req, res) => {
    const rows = await svc.exportRows(req.userId, filters(req.query));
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
async function publicProof(req, res) {
    const id = req.params.id;
    if (!svc.checkProofSig(id, String(req.query.t ?? ''))) {
        res.status(404).json({ error: '連結無效' });
        return;
    }
    const p = await svc.proof(id);
    if (!p) {
        res.status(404).json({ error: '找不到這張發票' });
        return;
    }
    res.json(p);
}
