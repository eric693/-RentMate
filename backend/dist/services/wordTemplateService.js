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
exports.WordError = void 0;
exports.docxToText = docxToText;
exports.autoVariables = autoVariables;
exports.wordToTemplate = wordToTemplate;
const XLSX = __importStar(require("xlsx"));
// 從 Word（.docx）建立租約範本：把文件轉成純文字（段落、表格、編號、換行），
// 再把常見的空白欄位（出租人、承租人、租期、租金、押金…）自動換成 {{變數}}。
// 換不到的空白保留原樣，讓房東自己在編輯區補。
class WordError extends Error {
}
exports.WordError = WordError;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
/** 一個段落的文字：w:t、tab、換行；畫了底線的空白轉成「＿」（Word 表單常用底線空白當填寫欄） */
function paraText(p) {
    let out = '';
    const runs = p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) ?? [];
    for (const r of runs) {
        const underline = /<w:u\b(?![^>]*w:val="none")[^>]*\/?>/.test(r);
        const parts = r.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>|<w:t\/>|<w:tab\/>|<w:br\b[^>]*\/>|<w:cr\/>|<w:noBreakHyphen\/>/g) ?? [];
        for (const x of parts) {
            if (x.startsWith('<w:tab'))
                out += underline ? '＿＿＿＿' : '\t';
            else if (x.startsWith('<w:br') || x === '<w:cr/>')
                out += '\n';
            else if (x === '<w:noBreakHyphen/>')
                out += '-';
            else if (x === '<w:t/>')
                continue;
            else {
                const t = decode(x.replace(/^<w:t(?:\s[^>]*)?>|<\/w:t>$/g, ''));
                out += underline && /^[\s　]+$/.test(t) ? '＿'.repeat(Math.max(2, Math.ceil(t.length / 2))) : t;
            }
        }
    }
    return out;
}
const CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
function docxToText(buf) {
    if (buf.length < 4)
        throw new WordError('檔案是空的');
    if (buf.subarray(0, 4).toString('hex') === 'd0cf11e0')
        throw new WordError('這是舊版 Word 檔（.doc），請在 Word 用「另存新檔」存成 .docx 再上傳');
    if (buf.subarray(0, 2).toString() !== 'PK')
        throw new WordError('看不懂這個檔案，請上傳 Word 的 .docx 檔');
    let xml;
    try {
        const zip = XLSX.CFB.read(buf, { type: 'buffer' });
        const f = XLSX.CFB.find(zip, 'word/document.xml') ?? XLSX.CFB.find(zip, '/word/document.xml');
        if (!f?.content)
            throw new Error('no document');
        xml = Buffer.from(f.content).toString('utf8');
    }
    catch {
        throw new WordError('這個檔案不是 Word 的 .docx（或已損壞），請重新存檔再上傳');
    }
    const body = xml.slice(xml.indexOf('<w:body'), xml.lastIndexOf('</w:body>'));
    const lines = [];
    const counters = new Map();
    let paragraphs = 0;
    let tables = 0;
    for (const m of body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\/>|<w:p[ >][\s\S]*?<\/w:p>/g)) {
        const block = m[0];
        if (block.startsWith('<w:tbl')) {
            tables++;
            for (const row of block.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []) {
                const cells = (row.match(/<w:tc>[\s\S]*?<\/w:tc>|<w:tc [\s\S]*?<\/w:tc>/g) ?? [])
                    .map((c) => (c.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map(paraText).join(' ').trim());
                let line = '';
                for (const c of cells) {
                    if (!c)
                        continue;
                    line += line && !/[：:]$/.test(line) ? `　${c}` : c;
                }
                lines.push(line);
            }
            lines.push('');
            continue;
        }
        if (block === '<w:p/>') {
            lines.push('');
            continue;
        }
        paragraphs++;
        let t = paraText(block);
        // 自動編號（Word 的清單）：依清單與層級各自計數
        const num = block.match(/<w:numPr>[\s\S]*?<w:ilvl w:val="(\d+)"\/>[\s\S]*?<w:numId w:val="(\d+)"\/>/) ?? block.match(/<w:numPr>[\s\S]*?<w:numId w:val="(\d+)"\/>/);
        if (num && t.trim()) {
            const [lvl, id] = num.length === 3 ? [num[1], num[2]] : ['0', num[1]];
            if (id !== '0') {
                const k = `${id}:${lvl}`;
                const n = (counters.get(k) ?? 0) + 1;
                counters.set(k, n);
                for (const key of counters.keys())
                    if (key.startsWith(`${id}:`) && Number(key.split(':')[1]) > Number(lvl))
                        counters.delete(key);
                t = `${lvl === '0' ? `${n <= 10 ? CN[n - 1] : n}、` : `（${n}）`}${t}`;
            }
        }
        lines.push(t.replace(/[ \t]+$/g, ''));
    }
    const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!text)
        throw new WordError('文件裡沒有文字（可能是掃描的圖片檔），請改用可編輯的 Word 檔');
    return { text, paragraphs, tables };
}
// ── 自動換成變數 ─────────────────────────────────────────────
const BL = '(?:[＿_﹍]{2,}|[○〇]{2,})';
const LABELS = {
    landlord: '出租人姓名', tenant: '承租人姓名', address: '房屋地址', area: '坪數', startDate: '起租日', endDate: '到期日', months: '租期月數',
    rent: '月租金', deposit: '押金', dueDay: '每月繳租日', tenantId: '承租人身分證字號', tenantAddress: '承租人戶籍地址',
    tenantMailing: '承租人通訊地址', tenantPhone: '承租人電話', emergency: '緊急聯絡人', today: '簽約日期',
};
function autoVariables(text) {
    const counts = new Map();
    const hit = (k) => counts.set(k, (counts.get(k) ?? 0) + 1);
    const R = (src) => new RegExp(src, 'g');
    let party = null;
    const out = text.split('\n').map((raw) => {
        let line = raw;
        const s = line.trim();
        // 簽名區、立約人段落：記住目前在講甲方還是乙方，身分證、地址、電話才知道是誰的
        if (/^(?:立契約書人)?\s*(?:出租人|甲方)/.test(s))
            party = 'L';
        else if (/^(?:承租人|乙方)/.test(s))
            party = 'T';
        else if (!/[：:]/.test(s) || s.length > 40 || /^第.{1,4}條/.test(s))
            party = null;
        const sub = (re, key, fn) => {
            line = line.replace(re, (...m) => { hit(key); return fn(...m); });
        };
        // 租期：民國 ＿ 年 ＿ 月 ＿ 日起至民國 ＿ 年 ＿ 月 ＿ 日
        const date = `(?:中華民國|民國)?\\s*${BL}\\s*年\\s*${BL}\\s*月\\s*${BL}\\s*日`;
        if (R(`${date}(\\s*起?\\s*至\\s*)${date}`).test(line)) {
            sub(R(`${date}(\\s*起?\\s*至\\s*)${date}`), 'startDate', (_m, mid) => { hit('endDate'); return `{{startDate}}${mid.includes('起') ? mid : ` 起至 `}{{endDate}}`; });
        }
        if (/^\s*(?:中華民國|民國)\s*/.test(line) && R(`^\\s*${date}\\s*$`).test(line))
            sub(R(`^\\s*${date}\\s*$`), 'today', () => '中華民國 {{today}}');
        sub(R(`((?:出租人|甲方)(?:（[^）\\n]{0,12}）|\\([^)\\n]{0,12}\\))?\\s*(?:姓名|名稱)?\\s*[：:]\\s*)${BL}`), 'landlord', (_m, a) => `${a}{{landlord}}`);
        sub(R(`((?:承租人|乙方)(?:（[^）\\n]{0,12}）|\\([^)\\n]{0,12}\\))?\\s*(?:姓名|名稱)?\\s*[：:]\\s*)${BL}`), 'tenant', (_m, a) => `${a}{{tenant}}`);
        sub(R(`((?:月租金|租金)[^\\n。，,]{0,12}?(?:新[臺台]幣|NT\\$)\\s*)${BL}(\\s*元)`), 'rent', (_m, a, b) => `${a}{{rent}}${b}`);
        sub(R(`((?:押金|擔保金|保證金)[^\\n。，,]{0,12}?(?:新[臺台]幣|NT\\$)\\s*)${BL}(\\s*元)`), 'deposit', (_m, a, b) => `${a}{{deposit}}${b}`);
        sub(R(`(每(?:個)?月\\s*)${BL}(\\s*[日號])`), 'dueDay', (_m, a, b) => `${a}{{dueDay}}${b}`);
        sub(R(`(共計?\\s*)${BL}(\\s*個?月)`), 'months', (_m, a, b) => `${a}{{months}}${b}`);
        sub(R(`(面積[^\\n]{0,10}?)${BL}(\\s*坪)`), 'area', (_m, a, b) => `${a}{{area}}${b}`);
        sub(R(`((?:房屋坐落|坐落|門牌|租賃住宅地址|房屋地址)[^：:\\n]{0,6}[：:]?\\s*)${BL}`), 'address', (_m, a) => `${a}{{address}}`);
        // 乙方自己的資料（明寫「乙方／承租人」或在乙方的簽名區）
        const tenantCtx = (pre) => party === 'T' || /承租人|乙方/.test(pre);
        line = line.replace(R(`([^\\n]*?)((?:戶籍地址|戶籍地|戶籍)\\s*[：:]\\s*)${BL}`), (m, pre, a) => (tenantCtx(pre) ? (hit('tenantAddress'), `${pre}${a}{{tenantAddress}}`) : m));
        line = line.replace(R(`([^\\n]*?)((?:通訊地址|聯絡地址)\\s*[：:]\\s*)${BL}`), (m, pre, a) => (tenantCtx(pre) ? (hit('tenantMailing'), `${pre}${a}{{tenantMailing}}`) : m));
        line = line.replace(R(`([^\\n]*?)((?:身分證統一編號|身分證字號|身分證號碼|統一編號)\\s*[：:]\\s*)${BL}`), (m, pre, a) => (tenantCtx(pre) ? (hit('tenantId'), `${pre}${a}{{tenantId}}`) : m));
        line = line.replace(R(`([^\\n]*?)((?:聯絡電話|行動電話|電話|手機)\\s*[：:]\\s*)${BL}`), (m, pre, a) => (tenantCtx(pre) && !/緊急/.test(pre) ? (hit('tenantPhone'), `${pre}${a}{{tenantPhone}}`) : m));
        line = line.replace(R(`([^\\n]*?)(緊急聯絡人\\s*[：:]\\s*)${BL}`), (m, pre, a) => (hit('emergency'), `${pre}${a}{{emergency}}`));
        // 沒有甲乙方脈絡的「地址：＿」當成房屋地址
        if (party === null)
            sub(R(`^(\\s*地址\\s*[：:]\\s*)${BL}`), 'address', (_m, a) => `${a}{{address}}`);
        return line;
    }).join('\n');
    const blanksLeft = (out.match(R(BL)) ?? []).length;
    return {
        text: out,
        replaced: [...counts.entries()].map(([key, count]) => ({ key, label: LABELS[key] ?? key, count })),
        blanksLeft,
    };
}
function wordToTemplate(buf) {
    const doc = docxToText(buf);
    const v = autoVariables(doc.text);
    return { text: v.text, replaced: v.replaced, blanksLeft: v.blanksLeft, paragraphs: doc.paragraphs, tables: doc.tables };
}
