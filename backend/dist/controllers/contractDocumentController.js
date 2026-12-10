"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getContractDocument = getContractDocument;
exports.updateContractDocument = updateContractDocument;
exports.resetContractDocument = resetContractDocument;
exports.sendContractDocument = sendContractDocument;
exports.parseWordTemplate = parseWordTemplate;
exports.getTemplates = getTemplates;
exports.createTemplate = createTemplate;
exports.deleteTemplate = deleteTemplate;
exports.previewDocument = previewDocument;
exports.getDocumentByToken = getDocumentByToken;
const crypto_1 = __importDefault(require("crypto"));
const rentService_1 = require("../services/rentService");
const app_1 = require("../app");
const wordTemplateService_1 = require("../services/wordTemplateService");
const lineService_1 = require("../services/lineService");
const lineFlex_1 = require("../services/lineFlex");
const contractController_1 = require("./contractController");
const contractDocumentService_1 = require("../services/contractDocumentService");
async function ownedContract(userId, contractId) {
    return app_1.prisma.contract.findFirst({
        where: { id: contractId, unit: { property: { userId } } },
        include: { tenant: true, unit: { include: { property: true } } },
    });
}
/** 取得租約書內容（原始 + 代入後 + 可用變數）。 */
async function getContractDocument(req, res) {
    const contract = await ownedContract(req.userId, req.params.id);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    res.json(await (0, contractDocumentService_1.getDocument)(contract.id));
}
/** 儲存租約書內容。已簽署的合約不可再改，否則簽的跟看的會不一致。 */
async function updateContractDocument(req, res) {
    const contract = await ownedContract(req.userId, req.params.id);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    if (contract.signedAt) {
        res.status(400).json({ error: '合約已完成簽署，內容不可再修改；如需變更請另立新約' });
        return;
    }
    const { body } = req.body;
    if (typeof body !== 'string' || body.trim().length === 0) {
        res.status(400).json({ error: '租約書內容不可空白' });
        return;
    }
    if (body.length > 50000) {
        res.status(400).json({ error: '租約書內容過長（上限 5 萬字）' });
        return;
    }
    await app_1.prisma.contract.update({
        where: { id: contract.id },
        data: { documentBody: body, documentUpdatedAt: new Date() },
    });
    res.json(await (0, contractDocumentService_1.getDocument)(contract.id));
}
/** 還原成系統預設範本。 */
async function resetContractDocument(req, res) {
    const contract = await ownedContract(req.userId, req.params.id);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    if (contract.signedAt) {
        res.status(400).json({ error: '合約已完成簽署，內容不可再修改' });
        return;
    }
    await app_1.prisma.contract.update({
        where: { id: contract.id },
        data: { documentBody: null, documentUpdatedAt: null },
    });
    res.json(await (0, contractDocumentService_1.getDocument)(contract.id));
}
/**
 * 傳送租約書給租客。
 * 一律附上簽署連結（未簽署才產生新 token），租客點進去可看到完整條款再簽名。
 */
async function sendContractDocument(req, res) {
    const contract = await ownedContract(req.userId, req.params.id);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    if (!contract.tenant.lineUserId) {
        res.status(400).json({ error: '租客尚未綁定 LINE，無法傳送；請先到租客管理產生綁定碼' });
        return;
    }
    let token = contract.signToken;
    if (!contract.signedAt) {
        token = crypto_1.default.randomBytes(24).toString('hex');
        await app_1.prisma.contract.update({ where: { id: contract.id }, data: { signToken: token } });
    }
    const baseUrl = process.env.APP_URL ?? 'http://localhost:6000';
    const link = `${baseUrl}/sign/${token}`;
    const propName = contract.unit.property.name;
    const unitNum = contract.unit.unitNumber;
    const text = contract.signedAt
        ? `📄 租約書\n\n${contract.tenant.name} 您好，\n以下是 ${propName} ${unitNum} 的租賃契約內容，供您留存查閱。\n\n${link}`
        : `📄 租約書與簽署邀請\n\n${contract.tenant.name} 您好，\n房東已備妥 ${propName} ${unitNum} 的租賃契約。\n\n📋 租期：${contract.startDate.toLocaleDateString('zh-TW')} ～ ${(0, rentService_1.isOpenEnd)(contract.endDate) ? '不定期' : contract.endDate.toLocaleDateString('zh-TW')}\n💰 月租金：NT$${Number(contract.monthlyRent).toLocaleString()}\n\n請點擊連結詳閱條款並完成電子簽署：\n${link}\n\n⚠️ 連結僅供本次簽署使用，請勿轉發。`;
    const sent = await (0, lineService_1.sendTenantMessages)(contract.tenant.id, [(0, lineFlex_1.signInviteFlex)({
            tenantName: contract.tenant.name, room: `${propName} ${unitNum}`, address: contract.unit.property.address,
            start: contract.startDate, end: contract.endDate, rent: Number(contract.monthlyRent), deposit: Number(contract.depositAmount),
            url: link, signed: Boolean(contract.signedAt),
        })], text);
    if (!sent) {
        res.status(502).json({ error: 'LINE 傳送失敗，請稍後再試' });
        return;
    }
    await app_1.prisma.contract.update({
        where: { id: contract.id },
        data: { documentSentAt: new Date(), ...(contract.signedAt ? {} : { signViewedAt: null }) },
    });
    res.json({ message: `已傳送給 ${contract.tenant.name}`, link, signed: Boolean(contract.signedAt) });
}
// ── 租約書範本 ────────────────────────────────────────────────────
/** 上傳 Word（.docx）→ 轉成範本文字，常見空白自動換成變數。只解析不存檔，前端確認後再存成範本 */
async function parseWordTemplate(req, res) {
    const b64 = String(req.body?.file ?? '').replace(/^data:[^,]*,/, '');
    const name = String(req.body?.filename ?? '');
    if (!b64) {
        res.status(400).json({ error: '請選擇 Word 檔' });
        return;
    }
    if (name && !/\.docx?$/i.test(name)) {
        res.status(400).json({ error: '請上傳 Word 檔（.docx）' });
        return;
    }
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: '檔案超過 10MB' });
        return;
    }
    try {
        res.json((0, wordTemplateService_1.wordToTemplate)(buf));
    }
    catch (e) {
        if (e instanceof wordTemplateService_1.WordError) {
            res.status(400).json({ error: e.message });
            return;
        }
        throw e;
    }
}
async function getTemplates(req, res) {
    const templates = await app_1.prisma.contractTemplate.findMany({
        where: { userId: req.userId },
        orderBy: { createdAt: 'desc' },
    });
    res.json({
        variables: contractDocumentService_1.DOCUMENT_VARIABLES,
        system: { id: 'system', name: '系統預設範本', body: contractDocumentService_1.DEFAULT_TEMPLATE, isDefault: true },
        templates,
    });
}
async function createTemplate(req, res) {
    const { name, body } = req.body;
    if (!name || typeof body !== 'string' || body.trim().length === 0) {
        res.status(400).json({ error: '請填寫範本名稱與內容' });
        return;
    }
    const template = await app_1.prisma.contractTemplate.create({
        data: { userId: req.userId, name, body },
    });
    res.json(template);
}
async function deleteTemplate(req, res) {
    const template = await app_1.prisma.contractTemplate.findFirst({
        where: { id: req.params.templateId, userId: req.userId },
    });
    if (!template) {
        res.status(404).json({ error: '找不到範本' });
        return;
    }
    await app_1.prisma.contractTemplate.delete({ where: { id: template.id } });
    res.json({ ok: true });
}
/** 預覽任意內容代入某合約後的樣子，存檔前先確認變數有沒有打錯。 */
async function previewDocument(req, res) {
    const contract = await ownedContract(req.userId, req.params.id);
    if (!contract) {
        res.status(404).json({ error: '找不到合約' });
        return;
    }
    const { body } = req.body;
    if (typeof body !== 'string') {
        res.status(400).json({ error: '缺少內容' });
        return;
    }
    const doc = await (0, contractDocumentService_1.getDocument)(contract.id);
    const ctx = Object.fromEntries(doc.variables.map((v) => [v.key, v.value]));
    res.json({ rendered: (0, contractDocumentService_1.renderTemplate)(body, ctx) });
}
/** 租客端／簽署頁用的完稿（無需登入，靠 signToken 授權）。 */
async function getDocumentByToken(req, res) {
    const found = await (0, contractController_1.resolveSignToken)(req.params.token);
    if (!found) {
        res.status(404).json({ error: '連結無效或已過期' });
        return;
    }
    // 共同承租人簽過就給簽署當下的全文，跟存證一致
    if (found.coSigner?.signedAt && found.coSigner.document) {
        res.json({ rendered: found.coSigner.document });
        return;
    }
    res.json({ rendered: await (0, contractDocumentService_1.renderDocument)(found.contract.id) });
}
