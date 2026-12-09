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
exports.FIELDS = exports.ImportError = void 0;
exports.parseFile = parseFile;
exports.guessMapping = guessMapping;
exports.parseDate = parseDate;
exports.parsePeriod = parsePeriod;
exports.parseMoney = parseMoney;
exports.parseCycle = parseCycle;
exports.processImport = processImport;
exports.template = template;
const XLSX = __importStar(require("xlsx"));
const app_1 = require("../app");
const dates_1 = require("../utils/dates");
const rentService_1 = require("./rentService");
// Excel／CSV 匯入：租約名冊（物件、房間、房客、租約）與收款紀錄。
// 流程：parse（讀檔、猜欄位）→ preview（逐列模擬，不寫入）→ run（實際寫入，略過有錯的列）。
// preview 與 run 走同一套邏輯，只差最後要不要寫入，避免預覽跟結果不一致。
class ImportError extends Error {
}
exports.ImportError = ImportError;
// avoid：「包含」比對時，標題含這些字就不算（例：「戶籍地址」不能被當成物件地址）
exports.FIELDS = {
    lease: [
        { key: 'property', label: '物件名稱', required: true, hints: ['物件', '物件名稱', '建物', '大樓', '房屋', '房產', '社區', '案名', 'property', 'building'] },
        { key: 'address', label: '地址', hints: ['地址', '物件地址', 'address'], avoid: ['戶籍', '通訊', '聯絡', '公司', '寄送'] },
        { key: 'unitNumber', label: '房號', required: true, hints: ['房號', '房間', '房間號碼', '戶別', '室', 'room', 'unit'] },
        { key: 'floor', label: '樓層', hints: ['樓層', '樓', 'floor'] },
        { key: 'monthlyRent', label: '月租金', hints: ['月租金', '租金', '月租', '每月租金', 'rent'] },
        { key: 'tenantName', label: '房客姓名', hints: ['房客', '房客姓名', '租客', '租客姓名', '承租人', '姓名', 'tenant', 'name'] },
        { key: 'phone', label: '電話', hints: ['電話', '手機', '聯絡電話', '行動電話', 'phone', 'mobile'], avoid: ['緊急'] },
        { key: 'email', label: 'Email', hints: ['email', 'e-mail', '信箱', '電子郵件'] },
        { key: 'idNumber', label: '身分證字號', hints: ['身分證', '身分證字號', '身份證', '證號', 'id'] },
        { key: 'emergencyPhone', label: '緊急聯絡電話', hints: ['緊急聯絡電話', '緊急聯絡人電話', '緊急電話', '緊急聯絡手機'] },
        { key: 'emergencyContact', label: '緊急聯絡人', hints: ['緊急聯絡人', '緊急聯絡'] },
        { key: 'birthday', label: '生日', hints: ['生日', '出生日期', '出生年月日', 'birthday'] },
        { key: 'registeredAddress', label: '戶籍地址', hints: ['戶籍地址', '戶籍地', '戶籍'] },
        { key: 'mailingAddress', label: '通訊地址', hints: ['通訊地址', '聯絡地址', '通訊處', '寄送地址'] },
        { key: 'companyName', label: '公司名稱（承租人是公司時）', hints: ['公司名稱', '承租公司', '法人名稱', '公司'] },
        { key: 'companyTaxId', label: '統一編號', hints: ['統一編號', '統編', '公司統編'] },
        { key: 'leaseType', label: '租約類型（定期／不定期）', hints: ['租約類型', '租期類型', '合約類型', '租約種類', '定期不定期'] },
        { key: 'startDate', label: '租約起日', hints: ['起租日', '租約起日', '開始日', '起日', '租期開始', '入住日', '開始日期', 'start'] },
        { key: 'endDate', label: '租約迄日（空白＝不定期）', hints: ['到期日', '租約迄日', '結束日', '迄日', '租期結束', '到期', '結束日期', 'end'] },
        { key: 'billingCycle', label: '繳費週期', hints: ['繳費週期', '繳租週期', '付款週期', '收租週期', '繳別', '週期'] },
        { key: 'deposit', label: '押金', hints: ['押金', '保證金', 'deposit'] },
        { key: 'rentDueDay', label: '每月繳租日', hints: ['繳租日', '繳費日', '每月繳租日', '應繳日', '收租日'] },
        { key: 'depositPaid', label: '押金已收', hints: ['押金已收', '押金狀態', '已收押金'] },
        { key: 'notes', label: '備註', hints: ['備註', '說明', 'note', 'notes'] },
    ],
    payment: [
        { key: 'property', label: '物件名稱', hints: ['物件', '物件名稱', '建物', '大樓', '房屋', '房產', 'property'] },
        { key: 'unitNumber', label: '房號', required: true, hints: ['房號', '房間', '戶別', 'room', 'unit'] },
        { key: 'tenantName', label: '房客姓名', hints: ['房客', '租客', '承租人', '姓名', 'tenant'] },
        { key: 'period', label: '期別（年月）', hints: ['期別', '月份', '年月', '帳期', '租期月份', 'period', 'month'] },
        { key: 'year', label: '年（期別分兩欄時）', hints: ['年', '年度', 'year'] },
        { key: 'month', label: '月（期別分兩欄時）', hints: ['月'] },
        { key: 'amount', label: '應繳金額', hints: ['應繳', '應繳金額', '應收', '應收金額', '帳單金額', '金額'] },
        { key: 'paidAmount', label: '實收金額', required: true, hints: ['實收', '實收金額', '已收', '已收金額', '收款金額', '繳款金額', '已繳金額', '已繳'] },
        { key: 'paidDate', label: '收款日', hints: ['收款日', '繳款日', '入帳日', '付款日', '繳費日期', '收款日期'] },
        { key: 'method', label: '付款方式', hints: ['付款方式', '收款方式', '繳費方式', '方式'] },
        { key: 'notes', label: '備註', hints: ['備註', '說明', 'note'] },
    ],
};
// ── 讀檔 ────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
/** 把一個工作表轉成字串二維陣列；日期格一律輸出 YYYY-MM-DD（不受伺服器時區影響） */
function sheetRows(ws) {
    if (!ws['!ref'])
        return [];
    const range = XLSX.utils.decode_range(ws['!ref']);
    const rows = [];
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 5000); r++) {
        const row = [];
        for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 60); c++) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })];
            if (!cell || cell.v === undefined || cell.v === null) {
                row.push('');
                continue;
            }
            if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
                const d = XLSX.SSF.parse_date_code(cell.v);
                row.push(d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : String(cell.v));
            }
            else if (cell.t === 'd' && cell.v instanceof Date) {
                row.push(cell.v.toISOString().slice(0, 10));
            }
            else {
                row.push(String(cell.v).trim());
            }
        }
        rows.push(row);
    }
    while (rows.length && rows[rows.length - 1].every((x) => !x))
        rows.pop();
    return rows;
}
function parseFile(base64, filename) {
    if (!base64)
        throw new ImportError('請選擇檔案');
    const buf = Buffer.from(base64, 'base64');
    if (buf.length > 8 * 1024 * 1024)
        throw new ImportError('檔案太大（上限 8 MB）');
    let wb;
    try {
        const isCsv = /\.csv$/i.test(filename);
        // CSV 常見 Big5（Excel 另存）：先試 UTF-8，有亂碼再用 Big5
        if (isCsv) {
            let text = buf.toString('utf8').replace(/^﻿/, '');
            if (text.includes('�'))
                text = new TextDecoder('big5').decode(buf);
            wb = XLSX.read(text, { type: 'string', cellDates: false, raw: true });
        }
        else {
            wb = XLSX.read(buf, { type: 'buffer', cellDates: false, cellNF: true });
        }
    }
    catch {
        throw new ImportError('讀不出這個檔案，請存成 Excel（.xlsx）或 CSV 再試');
    }
    const sheets = wb.SheetNames.map((name) => {
        const all = sheetRows(wb.Sheets[name]);
        // 第一列至少兩格有值的當標題列
        const h = all.findIndex((r) => r.filter((x) => x).length >= 2);
        if (h < 0)
            return { name, headers: [], rows: [] };
        const width = Math.max(...all.slice(h).map((r) => r.length));
        const headers = Array.from({ length: width }, (_, i) => all[h][i] || `第 ${i + 1} 欄`);
        const rows = all.slice(h + 1).filter((r) => r.some((x) => x)).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
        return { name, headers, rows };
    }).filter((s) => s.headers.length);
    if (!sheets.length)
        throw new ImportError('檔案裡沒有資料');
    return { sheets };
}
/** 依標題猜欄位對應：完全相同優先，再來包含關係 */
function guessMapping(type, headers) {
    const norm = (s) => s.replace(/[\s（）()＊*:：]/g, '').toLowerCase();
    const map = {};
    const used = new Set();
    for (const pass of ['exact', 'contains']) {
        for (const f of exports.FIELDS[type]) {
            if (map[f.key] !== undefined)
                continue;
            const idx = headers.findIndex((h, i) => !used.has(i) && f.hints.some((k) => (pass === 'exact' ? norm(h) === norm(k)
                : norm(h).includes(norm(k)) && norm(k).length >= 2 && !(f.avoid ?? []).some((a) => norm(h).includes(norm(a))))));
            if (idx >= 0) {
                map[f.key] = idx;
                used.add(idx);
            }
        }
    }
    return map;
}
// ── 值的解析 ────────────────────────────────────────────
/** 支援 2026/1/5、2026-01-05、115/01/05（民國）、115.1.5、20260105、1150105、2026年1月5日 */
function parseDate(s) {
    const t = s.trim().replace(/[年月.]/g, '/').replace(/日/g, '').replace(/-/g, '/');
    if (!t)
        return null;
    let y, m, d;
    let mm = t.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})/);
    if (mm)
        [y, m, d] = [Number(mm[1]), Number(mm[2]), Number(mm[3])];
    else if ((mm = t.match(/^(\d{4})(\d{2})(\d{2})$/)))
        [y, m, d] = [Number(mm[1]), Number(mm[2]), Number(mm[3])];
    else if ((mm = t.match(/^(\d{3})(\d{2})(\d{2})$/)))
        [y, m, d] = [Number(mm[1]), Number(mm[2]), Number(mm[3])];
    else if (/^\d{5}(\.\d+)?$/.test(t)) { // Excel 日期序號（CSV 或文字格式時）
        const p = XLSX.SSF.parse_date_code(Number(t));
        if (!p)
            return null;
        [y, m, d] = [p.y, p.m, p.d];
    }
    else
        return null;
    if (y < 1911)
        y += 1911;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1 || y < 1950 || y > 2100)
        return null;
    return `${y}-${pad(m)}-${pad(d)}`;
}
/** 期別：2026/11、2026-11、115/11、202611、11511、2026年11月、或一個日期 */
function parsePeriod(s) {
    const t = s.trim().replace(/[年.\-]/g, '/').replace(/月份?/g, '');
    if (!t)
        return null;
    let mm = t.match(/^(\d{2,4})\/(\d{1,2})$/) ?? t.match(/^(\d{4})(\d{2})$/) ?? t.match(/^(\d{3})(\d{2})$/);
    if (!mm) {
        const d = parseDate(s);
        if (!d)
            return null;
        mm = d.match(/^(\d{4})-(\d{2})/);
    }
    let year = Number(mm[1]);
    const month = Number(mm[2]);
    if (year < 1911)
        year += 1911;
    if (month < 1 || month > 12 || year < 1950 || year > 2100)
        return null;
    return { year, month };
}
function parseMoney(s) {
    const t = s.replace(/NT\$|\$|元|,|，|\s/gi, '');
    if (!t)
        return null;
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n) : NaN;
}
const yes = (s) => /^(是|有|已收|已繳|y|yes|true|v|✓|✔|1|o)$/i.test(s.trim());
const digits = (s) => s.replace(/\D/g, '');
const key = (s) => s.trim().toLowerCase().replace(/\s+/g, '');
const ymd = (d) => d.toISOString().slice(0, 10);
const todayStr = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
/** 同一次匯入裡的資料：先查 DB，新建的放進快取，讓後面的列沿用 */
class Ctx {
    constructor(userId, db, commit) {
        this.userId = userId;
        this.db = db;
        this.commit = commit;
        this.properties = new Map();
        this.units = new Map();
        this.tenants = new Map();
        this.allTenants = null;
        /** 房間 → 已有／本次新增的租約期間 */
        this.contracts = new Map();
    }
    async property(name, address) {
        const k = key(name);
        if (this.properties.has(k))
            return { ref: this.properties.get(k), created: false };
        const found = await this.db.property.findFirst({ where: { userId: this.userId, name: { equals: name.trim(), mode: 'insensitive' } } });
        if (found) {
            this.properties.set(k, found);
            return { ref: found, created: false };
        }
        const ref = this.commit ? await this.db.property.create({ data: { userId: this.userId, name: name.trim(), address: address.trim() || name.trim() } }) : 'new';
        this.properties.set(k, ref);
        return { ref, created: true };
    }
    async unit(propRef, propName, unitNumber, floor, rent) {
        const k = `${key(propName)}|${key(unitNumber)}`;
        if (this.units.has(k))
            return { ref: this.units.get(k), created: false };
        if (propRef !== 'new') {
            const found = await this.db.unit.findFirst({ where: { propertyId: propRef.id, unitNumber: { equals: unitNumber.trim(), mode: 'insensitive' } } });
            if (found) {
                const v = { id: found.id, monthlyRent: Number(found.monthlyRent) };
                this.units.set(k, v);
                const cs = await this.db.contract.findMany({ where: { unitId: found.id }, include: { tenant: true } });
                this.contracts.set(k, cs.map((c) => ({ tenantKey: tenantKeyOf(c.tenant.name, c.tenant.phone), start: ymd(c.startDate), end: ymd(c.endDate), status: c.status })));
                return { ref: v, created: false };
            }
        }
        const ref = this.commit && propRef !== 'new'
            ? await this.db.unit.create({ data: { propertyId: propRef.id, unitNumber: unitNumber.trim(), floor, monthlyRent: rent ?? 0 } }).then((u) => ({ id: u.id, monthlyRent: Number(u.monthlyRent) }))
            : 'new';
        this.units.set(k, ref);
        this.contracts.set(k, []);
        return { ref, created: true };
    }
    async tenant(name, phone, extra) {
        const k = tenantKeyOf(name, phone);
        if (this.tenants.has(k))
            return { ref: this.tenants.get(k), created: false };
        const p = digits(phone);
        // 電話比對只看數字（系統裡可能存成 0912-345-678）；沒電話就用姓名找沒電話的房客
        if (!this.allTenants)
            this.allTenants = await this.db.tenant.findMany({ where: { userId: this.userId }, select: { id: true, name: true, phone: true } });
        const found = this.allTenants.find((t) => (p ? digits(t.phone) === p : !digits(t.phone) && key(t.name) === key(name)));
        if (found) {
            this.tenants.set(k, found);
            const filled = this.commit ? await fillBlanks(this.db, found.id, extra) : [];
            return { ref: found, created: false, filled };
        }
        const ref = this.commit
            ? await this.db.tenant.create({ data: { userId: this.userId, name: name.trim(), phone: p || '', ...tenantData(extra) } })
            : 'new';
        this.tenants.set(k, ref);
        return { ref, created: true };
    }
}
function tenantData(x) {
    const company = !!(x.companyName || x.companyTaxId);
    return {
        email: x.email || null, idNumber: x.idNumber?.toUpperCase() || null, emergencyContact: x.emergencyContact || null,
        emergencyPhone: x.emergencyPhone || null, birthday: x.birthday ? new Date(x.birthday) : null,
        registeredAddress: x.registeredAddress || null, mailingAddress: x.mailingAddress || null,
        tenantType: company ? 'COMPANY' : 'PERSON', companyName: x.companyName || null, companyTaxId: x.companyTaxId || null,
    };
}
/** 已存在的房客：只補系統裡還空著的欄位，不覆蓋已經有的資料 */
async function fillBlanks(db, id, x) {
    const cur = await db.tenant.findUnique({ where: { id } });
    if (!cur)
        return [];
    const want = tenantData(x);
    const data = {};
    for (const [k, v] of Object.entries(want)) {
        if (k === 'tenantType')
            continue;
        if (v != null && cur[k] == null)
            data[k] = v;
    }
    if ((data.companyName || data.companyTaxId) && cur.tenantType !== 'COMPANY')
        data.tenantType = 'COMPANY';
    if (Object.keys(data).length)
        await db.tenant.update({ where: { id }, data });
    return Object.keys(data).filter((k) => k !== 'tenantType');
}
const CYCLE_WORDS = [[/^(1|月|月繳|每月|單月|1個?月)$/, 1], [/^(2|雙月|雙月繳|兩個?月|2個?月)$/, 2], [/^(3|季|季繳|每季|3個?月|三個?月)$/, 3], [/^(6|半年|半年繳|6個?月|六個?月)$/, 6], [/^(12|年|年繳|每年|一年|12個?月)$/, 12]];
function parseCycle(s) {
    const t = s.trim().replace(/\s/g, '');
    if (!t)
        return 1;
    for (const [re, n] of CYCLE_WORDS)
        if (re.test(t))
            return n;
    return null;
}
const OPEN_WORDS = /^(不定期|無|無期限|-|—|－|n\/?a)$/i;
const tenantKeyOf = (name, phone) => (digits(phone) ? `p:${digits(phone)}` : `n:${key(name)}`);
function pick(row, mapping, k) {
    const i = mapping[k];
    return i === undefined || i < 0 ? '' : (row[i] ?? '').trim();
}
async function leaseRow(ctx, row, m, opts, r) {
    const v = (k) => pick(row, m, k);
    const propName = v('property');
    const unitNumber = v('unitNumber');
    if (!propName)
        r.errors.push('沒有物件名稱');
    if (!unitNumber)
        r.errors.push('沒有房號');
    const floorRaw = v('floor').replace(/[樓fF]/g, '');
    const floor = floorRaw ? (/^-?\d+$/.test(floorRaw) ? Number(floorRaw) : NaN) : null;
    if (floor !== null && Number.isNaN(floor))
        r.errors.push(`樓層「${v('floor')}」要是整數`);
    const rent = parseMoney(v('monthlyRent'));
    if (Number.isNaN(rent))
        r.errors.push(`月租金「${v('monthlyRent')}」不是數字`);
    const tenantName = v('tenantName');
    const phone = v('phone');
    const email = v('email');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        r.warnings.push(`Email「${email}」格式怪怪的，照樣匯入`);
    const startRaw = v('startDate');
    const endRaw = v('endDate');
    const typeRaw = v('leaseType');
    const start = startRaw ? parseDate(startRaw) : null;
    if (typeRaw && !/^(不?定期|定期租約|不定期租約)$/.test(typeRaw.replace(/\s/g, '')))
        r.errors.push(`租約類型「${typeRaw}」要填「定期」或「不定期」`);
    const saysOpen = /不定期/.test(typeRaw) || OPEN_WORDS.test(endRaw);
    const end = endRaw && !OPEN_WORDS.test(endRaw) ? parseDate(endRaw) : null;
    if (startRaw && !start)
        r.errors.push(`租約起日「${startRaw}」看不懂（例：2026/1/1 或 115/1/1）`);
    if (endRaw && !OPEN_WORDS.test(endRaw) && !end)
        r.errors.push(`租約迄日「${endRaw}」看不懂`);
    if (saysOpen && end && /不定期/.test(typeRaw))
        r.warnings.push('租約類型填不定期，迄日不採用');
    const cycle = parseCycle(v('billingCycle'));
    if (cycle === null)
        r.errors.push(`繳費週期「${v('billingCycle')}」看不懂（月繳、雙月繳、季繳、半年繳、年繳）`);
    const birthdayRaw = v('birthday');
    const birthday = birthdayRaw ? parseDate(birthdayRaw) : null;
    if (birthdayRaw && !birthday)
        r.warnings.push(`生日「${birthdayRaw}」看不懂，不匯入生日`);
    const taxId = v('companyTaxId').replace(/\s/g, '');
    if (taxId && !/^\d{8}$/.test(taxId))
        r.warnings.push(`統一編號「${taxId}」不是 8 碼數字，照樣匯入`);
    if (start && end && end <= start && !/不定期/.test(typeRaw))
        r.errors.push('租約迄日要晚於起日');
    const deposit = parseMoney(v('deposit'));
    if (Number.isNaN(deposit))
        r.errors.push(`押金「${v('deposit')}」不是數字`);
    const dueRaw = v('rentDueDay').replace(/[號日每月]/g, '');
    const dueDay = dueRaw ? Number(dueRaw) : start ? Number(start.slice(8, 10)) : 5;
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)
        r.errors.push(`繳租日「${v('rentDueDay')}」要是 1～31`);
    const wantsContract = !!tenantName && (!!start || !!end || (saysOpen && !!startRaw));
    if (tenantName && !wantsContract)
        r.warnings.push('沒有租約起迄日，只建立房客資料');
    if (wantsContract && !start)
        r.errors.push('租約起日要填');
    // 有起日、沒迄日：當成不定期租約（明寫「不定期」就不另外提醒）
    const fixedTerm = /^定期/.test(typeRaw.replace(/\s/g, ''));
    const openEnded = wantsContract && !!start && (/不定期/.test(typeRaw) || (!end && !fixedTerm));
    if (openEnded && !saysOpen && !/不定期/.test(typeRaw))
        r.warnings.push('沒有填迄日，視為不定期租約');
    if (wantsContract && !openEnded && fixedTerm && !end)
        r.errors.push('定期租約要填迄日');
    if (wantsContract && !(rent && rent > 0))
        r.errors.push('有租約的列要填月租金');
    if (!tenantName && (phone || start))
        r.errors.push('有電話或租期但沒有房客姓名');
    if (tenantName && !digits(phone))
        r.warnings.push('沒有電話，之後綁 LINE、聯絡會不方便');
    if (r.errors.length)
        return;
    const endStr = openEnded ? '2099-12-31' : end;
    r.summary = [propName, unitNumber, tenantName, start && openEnded ? `${start}～不定期` : start && end ? `${start}～${end}` : '', rent ? `$${rent.toLocaleString()}${cycle && cycle > 1 ? `（${{ 2: '雙月繳', 3: '季繳', 6: '半年繳', 12: '年繳' }[cycle]}）` : ''}` : ''].filter(Boolean).join('・');
    const prop = await ctx.property(propName, v('address'));
    if (prop.created)
        r.actions.push(`新增物件「${propName}」`);
    const unit = await ctx.unit(prop.ref, propName, unitNumber, floor, rent);
    if (unit.created)
        r.actions.push(`新增房間 ${unitNumber}`);
    if (!tenantName) {
        if (!prop.created && !unit.created) {
            r.status = 'skip';
            r.actions.push('房間已存在，略過');
        }
        return;
    }
    const ten = await ctx.tenant(tenantName, phone, {
        email, idNumber: v('idNumber'), emergencyContact: v('emergencyContact'), emergencyPhone: v('emergencyPhone'),
        birthday, registeredAddress: v('registeredAddress'), mailingAddress: v('mailingAddress'), companyName: v('companyName'), companyTaxId: taxId,
    });
    r.actions.push(ten.created ? `新增房客「${tenantName}」${v('companyName') || taxId ? '（公司）' : ''}` : `沿用房客「${tenantName}」${ten.filled?.length ? '（補上空白欄位）' : ''}`);
    if (!wantsContract)
        return;
    const uk = `${key(propName)}|${key(unitNumber)}`;
    const tk = tenantKeyOf(tenantName, phone);
    const existing = ctx.contracts.get(uk) ?? [];
    if (existing.some((c) => c.tenantKey === tk && c.start === start)) {
        r.actions.push('租約已存在，略過');
        if (!prop.created && !unit.created && !ten.created)
            r.status = 'skip';
        return;
    }
    const today = todayStr();
    const status = endStr < today ? 'EXPIRED' : 'ACTIVE';
    if (status === 'ACTIVE') {
        const clash = existing.find((c) => ['ACTIVE', 'PENDING'].includes(c.status) && c.tenantKey !== tk && c.start <= endStr && c.end >= start);
        if (clash) {
            r.errors.push(`這間 ${clash.start}～${clash.end >= '2099-12-31' ? '不定期' : clash.end} 已經有別人的租約，期間重疊`);
            r.actions = [];
            r.status = 'error';
            return;
        }
    }
    r.actions.push(`新增${openEnded ? '不定期' : ''}租約（${status === 'EXPIRED' ? '已到期' : '生效中'}）`);
    if (deposit === null)
        r.warnings.push('沒填押金，記為 0');
    existing.push({ tenantKey: tk, start: start, end: endStr, status });
    ctx.contracts.set(uk, existing);
    if (!ctx.commit)
        return;
    const unitId = unit.ref.id;
    const tenantId = ten.ref.id;
    const contract = await ctx.db.contract.create({
        data: {
            unitId, tenantId, startDate: new Date(start), endDate: openEnded ? rentService_1.OPEN_END : new Date(end), openEnded, billingCycle: cycle ?? 1,
            monthlyRent: rent, depositAmount: deposit ?? 0, depositPaid: yes(v('depositPaid')), rentDueDay: dueDay, status, notes: v('notes') || null,
        },
    });
    if (status === 'ACTIVE')
        await ctx.db.unit.update({ where: { id: unitId }, data: { status: 'OCCUPIED' } });
    await createBills(ctx.db, contract, opts.pastBills ?? 'skip');
}
/** 匯入的租約要產生哪些帳單：照合約的繳費週期排帳期，預設只從本期起（不把過去月份全變欠租） */
async function createBills(db, c, past) {
    const now = new Date(Date.now() + 8 * 3600e3);
    const thisMonth = (0, rentService_1.monthIndex)(now.getUTCFullYear(), now.getUTCMonth() + 1);
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const data = [];
    for (const p of (0, rentService_1.periodsOf)(c, thisMonth + 2)) {
        const due = (0, dates_1.rentDueDate)(p.year, p.month, c.rentDueDay);
        const isPast = (0, rentService_1.monthIndex)(p.year, p.month) + p.months - 1 < thisMonth; // 整期都在本月之前
        if (isPast && past === 'skip')
            continue;
        if (c.status === 'EXPIRED' && past === 'skip')
            continue;
        const paid = isPast && past === 'paid';
        const { amount, items } = (0, rentService_1.billFor)(c, p.months, p);
        data.push({
            contractId: c.id, year: p.year, month: p.month, months: p.months, dueDate: due, amount, items: items,
            ...(paid ? { status: 'PAID', paidAmount: amount, paidDate: due, paymentMethod: 'TRANSFER', notes: '匯入：過去月份視為已繳' } : { status: due < today ? 'OVERDUE' : 'PENDING' }),
        });
    }
    if (data.length)
        await db.rentRecord.createMany({ data, skipDuplicates: true });
}
const METHODS = [[/現金|cash/i, 'CASH'], [/虛擬/, 'VIRTUAL_ACCOUNT'], [/line/i, 'LINE_PAY'], [/信用卡|刷卡/, 'CREDIT_CARD'], [/轉帳|匯款|atm|銀行/i, 'TRANSFER']];
async function paymentRow(ctx, row, m, r) {
    const v = (k) => pick(row, m, k);
    const unitNumber = v('unitNumber');
    const propName = v('property');
    if (!unitNumber)
        r.errors.push('沒有房號');
    let period = v('period') ? parsePeriod(v('period')) : null;
    if (!period && v('year') && v('month'))
        period = parsePeriod(`${v('year')}/${v('month').replace(/月/, '')}`);
    if (!period)
        r.errors.push(v('period') ? `期別「${v('period')}」看不懂（例：2026/11 或 115/11）` : '沒有期別（年月）');
    const paid = parseMoney(v('paidAmount'));
    if (paid === null || Number.isNaN(paid) || paid < 0)
        r.errors.push(`實收金額「${v('paidAmount')}」不是數字`);
    const amount = parseMoney(v('amount'));
    if (Number.isNaN(amount))
        r.errors.push(`應繳金額「${v('amount')}」不是數字`);
    const paidDateRaw = v('paidDate');
    const paidDate = paidDateRaw ? parseDate(paidDateRaw) : null;
    if (paidDateRaw && !paidDate)
        r.errors.push(`收款日「${paidDateRaw}」看不懂`);
    if (r.errors.length)
        return;
    if (paid === 0) {
        r.status = 'skip';
        r.summary = `${propName} ${unitNumber} ${period.year}/${pad(period.month)}`;
        r.actions.push('實收 0，略過');
        return;
    }
    const units = await ctx.db.unit.findMany({
        where: { unitNumber: { equals: unitNumber, mode: 'insensitive' }, property: { userId: ctx.userId, ...(propName ? { name: { equals: propName, mode: 'insensitive' } } : {}) } },
        include: { property: true },
    });
    if (!units.length) {
        r.errors.push(`找不到房間「${propName ? `${propName} ` : ''}${unitNumber}」，請先匯入租約名冊`);
        return;
    }
    if (units.length > 1) {
        r.errors.push(`有 ${units.length} 個物件都有房號 ${unitNumber}，請加上物件名稱欄`);
        return;
    }
    const unit = units[0];
    const { year, month } = period;
    const mStart = new Date(Date.UTC(year, month - 1, 1));
    const mEnd = new Date(Date.UTC(year, month, 0));
    const contracts = await ctx.db.contract.findMany({
        where: { unitId: unit.id, startDate: { lte: mEnd }, endDate: { gte: mStart } },
        include: { tenant: true }, orderBy: { startDate: 'desc' },
    });
    const tn = v('tenantName');
    const contract = tn ? contracts.find((c) => key(c.tenant.name) === key(tn)) : contracts[0];
    r.summary = `${unit.property.name} ${unit.unitNumber}・${year}/${pad(month)}・實收 $${paid.toLocaleString()}`;
    if (!contract) {
        r.errors.push(contracts.length ? `${year}/${pad(month)} 這間的租約房客不是「${tn}」` : `${year}/${pad(month)} 這間沒有租約，請先匯入租約名冊`);
        return;
    }
    const existing = await ctx.db.rentRecord.findUnique({ where: { contractId_year_month: { contractId: contract.id, year, month } } });
    const due = amount ?? (existing ? Number(existing.amount) : Number(contract.monthlyRent));
    const prevPaid = Number(existing?.paidAmount ?? 0);
    if (existing && prevPaid >= paid) {
        r.status = 'skip';
        r.actions.push(`這期已記收款 $${prevPaid.toLocaleString()}，略過`);
        return;
    }
    if (paid > due)
        r.warnings.push(`實收比應繳多 $${(paid - due).toLocaleString()}`);
    r.actions.push(existing ? `更新 ${contract.tenant.name} ${year}/${pad(month)} 帳單收款` : `新增 ${contract.tenant.name} ${year}/${pad(month)} 帳單並記收款`);
    if (!ctx.commit)
        return;
    const method = METHODS.find(([re]) => re.test(v('method')))?.[1] ?? existing?.paymentMethod ?? 'TRANSFER';
    const data = {
        amount: due, paidAmount: paid, paidDate: paidDate ? new Date(paidDate) : existing?.paidDate ?? (0, dates_1.rentDueDate)(year, month, contract.rentDueDay),
        status: paid >= due ? 'PAID' : 'PARTIAL', paymentMethod: method,
        notes: [existing?.notes, v('notes')].filter(Boolean).join('；') || null,
    };
    if (existing)
        await ctx.db.rentRecord.update({ where: { id: existing.id }, data });
    else
        await ctx.db.rentRecord.create({ data: { contractId: contract.id, year, month, dueDate: (0, dates_1.rentDueDate)(year, month, contract.rentDueDay), ...data } });
}
async function processImport(userId, input, commit) {
    const type = input.type;
    if (type !== 'lease' && type !== 'payment')
        throw new ImportError('匯入類型不正確');
    if (!Array.isArray(input.rows) || !input.rows.length)
        throw new ImportError('沒有資料列');
    if (input.rows.length > 2000)
        throw new ImportError('一次最多匯入 2000 列，請分批');
    const mapping = Object.fromEntries(Object.entries(input.mapping ?? {}).filter(([, i]) => Number.isInteger(i) && i >= 0));
    const missing = exports.FIELDS[type].filter((f) => f.required && mapping[f.key] === undefined && !(f.key === 'period' && mapping.year !== undefined));
    if (missing.length)
        throw new ImportError(`請對應必填欄位：${missing.map((f) => f.label).join('、')}`);
    if (type === 'payment' && mapping.period === undefined && (mapping.year === undefined || mapping.month === undefined))
        throw new ImportError('請對應「期別」欄，或「年」「月」兩欄');
    const exclude = new Set(input.exclude ?? []);
    const headerRow = input.headerRow ?? 1;
    const run = async (db) => {
        const ctx = new Ctx(userId, db, commit);
        const out = [];
        for (let i = 0; i < input.rows.length; i++) {
            const r = { row: headerRow + 1 + i, status: 'ok', summary: '', actions: [], warnings: [], errors: [] };
            if (exclude.has(i)) {
                r.status = 'skip';
                r.actions.push('不匯入（已取消勾選）');
                out.push(r);
                continue;
            }
            const row = (input.rows[i] ?? []).map((x) => String(x ?? ''));
            if (type === 'lease')
                await leaseRow(ctx, row, mapping, input.options ?? {}, r);
            else
                await paymentRow(ctx, row, mapping, r);
            if (r.errors.length)
                r.status = 'error';
            out.push(r);
        }
        return out;
    };
    const rows = commit ? await app_1.prisma.$transaction((tx) => run(tx), { timeout: 180000, maxWait: 10000 }) : await run(app_1.prisma);
    return {
        rows,
        counts: {
            ok: rows.filter((r) => r.status === 'ok').length,
            skip: rows.filter((r) => r.status === 'skip').length,
            error: rows.filter((r) => r.status === 'error').length,
        },
    };
}
function template(type) {
    const sample = {
        lease: [
            ['物件名稱', '地址', '房號', '樓層', '月租金', '房客姓名', '電話', 'Email', '身分證字號', '生日', '戶籍地址', '通訊地址', '緊急聯絡人', '緊急聯絡電話', '公司名稱', '統一編號', '租約類型', '租約起日', '租約迄日', '繳費週期', '押金', '每月繳租日', '押金已收', '備註'],
            ['幸福公寓', '台北市大安區和平東路一段 1 號', 'A101', 1, 12000, '王小明', '0912345678', 'ming@example.com', '', '1995/04/12', '', '', '王媽媽', '0911222333', '', '', '定期', '2026/01/01', '2026/12/31', '月繳', 24000, 5, '是', ''],
            ['幸福公寓', '台北市大安區和平東路一段 1 號', 'A102', 1, 11500, '陳美麗', '0922333444', '', '', '', '', '', '', '', '', '', '定期', '115/03/01', '116/02/28', '季繳', 23000, 1, '是', '民國年也可以'],
            ['幸福公寓', '台北市大安區和平東路一段 1 號', 'A103', 1, 15000, '林經理', '0933444555', '', '', '', '', '', '', '', '好棒股份有限公司', '12345675', '不定期', '2026/06/01', '', '月繳', 30000, 5, '是', '公司承租、不定期：迄日留空'],
            ['幸福公寓', '台北市大安區和平東路一段 1 號', 'A201', 2, 13000, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '空房：只建房間'],
        ],
        payment: [
            ['物件名稱', '房號', '房客姓名', '期別', '應繳金額', '實收金額', '收款日', '付款方式', '備註'],
            ['幸福公寓', 'A101', '王小明', '2026/11', 12820, 12820, '2026/11/04', '轉帳', '含電費 820'],
            ['幸福公寓', 'A102', '陳美麗', '115/11', 11500, 6000, '115/11/08', '現金', '部分繳款'],
        ],
    };
    const ws = XLSX.utils.aoa_to_sheet(sample[type]);
    ws['!cols'] = sample[type][0].map((h) => ({ wch: Math.max(10, String(h).length * 2 + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, type === 'lease' ? '租約名冊' : '收款紀錄');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
