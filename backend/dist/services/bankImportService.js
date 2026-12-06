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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.readSheet = readSheet;
exports.guessMapping = guessMapping;
exports.parseDate = parseDate;
exports.parseAmount = parseAmount;
exports.importStatement = importStatement;
const crypto_1 = __importDefault(require("crypto"));
const XLSX = __importStar(require("xlsx"));
const app_1 = require("../app");
const paymentService_1 = require("./paymentService");
const lineService_1 = require("./lineService");
const transferReportController_1 = require("../controllers/transferReportController");
const bankVaService_1 = require("./bankVaService");
/** 讀檔：xlsx/xls 直接解析；CSV 先試 UTF-8，亂碼就改用 Big5（台灣銀行常見） */
function readSheet(base64, filename) {
    const buf = Buffer.from(base64.replace(/^data:[^,]*,/, ''), 'base64');
    if (buf.length === 0)
        throw new Error('檔案是空的');
    if (buf.length > 10 * 1024 * 1024)
        throw new Error('檔案太大（上限 10MB）');
    const isText = /\.(csv|txt)$/i.test(filename);
    let wb;
    if (isText) {
        let text = new TextDecoder('utf-8').decode(buf);
        if (text.includes('�'))
            text = new TextDecoder('big5').decode(buf);
        wb = XLSX.read(text.replace(/^﻿/, ''), { type: 'string', raw: true });
    }
    else {
        wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
    }
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet)
        throw new Error('檔案裡沒有工作表');
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
    return rows.map((r) => r.map((c) => String(c ?? '').trim())).filter((r) => r.some((c) => c !== ''));
}
const KEY = {
    date: /(交易|帳務|入帳|記帳)?(日期|日)|時間|date/i,
    credit: /存入|收入|轉入|貸方|入帳金額|credit|deposit/i,
    debit: /支出|提出|轉出金額|借方|debit|withdraw/i,
    amount: /金額|amount/i,
    balance: /餘額|結餘|balance/i,
    name: /戶名|姓名|匯款人|付款人|對方名稱|name/i,
    text: /摘要|備註|說明|附言|帳號|對方|虛擬|memo|remark|note|account/i,
};
/** 猜表頭在哪一列、各欄位是什麼 */
function guessMapping(rows) {
    let headerRow = 0;
    for (let i = 0; i < Math.min(rows.length, 20); i++) {
        const r = rows[i];
        if (r.some((c) => KEY.date.test(c)) && r.some((c) => KEY.credit.test(c) || KEY.amount.test(c))) {
            headerRow = i;
            break;
        }
    }
    const h = rows[headerRow] ?? [];
    const find = (re, not) => h.findIndex((c) => re.test(c) && !(not && not.test(c)));
    const date = find(KEY.date);
    let credit = find(KEY.credit);
    if (credit < 0)
        credit = find(KEY.amount, KEY.debit);
    const balance = find(KEY.balance);
    const name = find(KEY.name);
    const text = h
        .map((c, i) => (KEY.text.test(c) || KEY.name.test(c) ? i : -1))
        .filter((i) => i >= 0 && i !== date && i !== credit && i !== balance);
    return {
        rows,
        headerRow,
        mapping: {
            date: date >= 0 ? date : undefined,
            credit: credit >= 0 ? credit : undefined,
            text,
            name: name >= 0 ? name : null,
            balance: balance >= 0 ? balance : null,
        },
    };
}
/** 2026/12/04、2026-12-04、115/12/04（民國）、20261204、Excel 序號，可帶時間 */
function parseDate(s) {
    const t = s.trim();
    if (/^\d{5}(\.\d+)?$/.test(t)) {
        const d = XLSX.SSF.parse_date_code(Number(t));
        return d ? new Date(`${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}T12:00:00+08:00`) : null;
    }
    const m = /^(\d{2,4})[/.\-年]?(\d{1,2})[/.\-月]?(\d{1,2})/.exec(t.replace(/\s+/g, ' '));
    if (!m)
        return null;
    let y = Number(m[1]);
    if (y < 1911)
        y += 1911; // 民國年
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31)
        return null;
    const dt = new Date(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T12:00:00+08:00`);
    return isNaN(dt.getTime()) ? null : dt;
}
function parseAmount(s) {
    const t = s.replace(/[,\s]|NT\$|\$|元/gi, '');
    if (!t || t === '-')
        return NaN;
    return Number(t);
}
async function importStatement(userId, rows, headerRow, map, bank) {
    const vas = await app_1.prisma.virtualAccount.findMany({
        where: { provider: { not: 'SANDBOX' }, contract: { unit: { property: { userId } } } },
        include: { contract: { include: { tenant: true, unit: true } } },
    });
    const reports = await app_1.prisma.transferReport.findMany({ where: { userId, status: 'PENDING' }, orderBy: { createdAt: 'asc' } });
    const usedReports = new Set();
    const seen = new Map();
    const results = [];
    const provider = `IMPORT_${bank}`;
    const rule = bank === 'OTHER' ? null : await (0, bankVaService_1.getRule)(userId, bank);
    for (let i = headerRow + 1; i < rows.length; i++) {
        const r = rows[i];
        const date = parseDate(r[map.date] ?? '');
        const amount = parseAmount(r[map.credit] ?? '');
        if (!date || !Number.isFinite(amount) || amount <= 0)
            continue; // 支出、空白、小計列略過
        const text = map.text.map((c) => r[c] ?? '').filter(Boolean).join(' ');
        const payerName = map.name != null && map.name >= 0 ? r[map.name] || undefined : undefined;
        const balance = map.balance != null && map.balance >= 0 ? r[map.balance] ?? '' : '';
        const ymd = date.toISOString().slice(0, 10);
        // 指紋：同一份檔案裡完全相同的交易（同日同額同摘要）用出現次序區分
        const base = [userId, ymd, amount, text, balance].join('|');
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        const txnId = 'IMPORT:' + crypto_1.default.createHash('sha256').update(`${base}|${n}`).digest('hex').slice(0, 40);
        const raw = { bank, row: i + 1, cells: r };
        const out = { row: i + 1, date: ymd, amount, text: [payerName, text].filter(Boolean).join(' ') };
        if (await app_1.prisma.payment.findUnique({ where: { providerTxnId: txnId } })) {
            results.push({ ...out, result: 'DUPLICATE', detail: '之前已匯入過' });
            continue;
        }
        // 1. 虛擬帳號
        const digits = (text.match(/\d{8,16}/g) ?? []);
        const va = vas.find((v) => digits.some((d) => d === v.accountNumber || (d.length >= 10 && (d.endsWith(v.accountNumber) || v.accountNumber.endsWith(d)))));
        if (va) {
            const rr = await (0, paymentService_1.reconcilePayment)({ accountNumber: va.accountNumber, amount, paidAt: date, providerTxnId: txnId, payerName, raw }, { notifyLandlord: false, userId });
            const who = `${va.contract.unit.unitNumber} ${va.contract.tenant.name}`;
            results.push({
                ...out,
                result: rr.status === 'MATCHED' ? 'MATCHED' : rr.status === 'PARTIAL' ? 'PARTIAL' : rr.status === 'DUPLICATE' ? 'DUPLICATE' : 'UNMATCHED',
                detail: rr.status === 'UNMATCHED' ? `${who}：${rr.message}` : `${who}：${rr.message}`,
            });
            continue;
        }
        // 2. 租客轉帳回報（金額相同＋末五碼出現在明細裡）
        const rep = reports.find((p) => !usedReports.has(p.id) && Number(p.amount) === amount && p.last5 && text.replace(/\D/g, ' ').split(' ').some((d) => d.endsWith(p.last5)));
        if (rep) {
            const ar = await (0, transferReportController_1.applyTransferReport)(rep.id, userId, { payment: { providerTxnId: txnId, provider, payerName, raw } });
            if (ar.ok) {
                usedReports.add(rep.id);
                results.push({ ...out, result: 'REPORT', detail: `與租客回報相符（末五碼 ${rep.last5}），已確認入帳${ar.rentStatus === 'PAID' ? '，本期繳清' : '（部分）'}` });
                continue;
            }
        }
        // 3. 未匹配 → 對帳中心（明細裡有符合房東規則、但還沒設定到合約的虛擬帳號就提示）
        const orphanVa = rule ? digits.find((d) => !(0, bankVaService_1.validateAccount)(rule, d)) : undefined;
        await app_1.prisma.payment.create({
            data: {
                userId,
                amount,
                paidAt: date,
                provider,
                providerTxnId: txnId,
                payerName: payerName ?? (text.slice(0, 60) || null),
                status: 'UNMATCHED',
                rawPayload: raw,
                note: (orphanVa ? `虛擬帳號 ${orphanVa} 尚未設定到合約｜` : '') + text.slice(0, 180) || null,
            },
        });
        results.push({ ...out, result: 'UNMATCHED', detail: orphanVa ? `虛擬帳號 ${orphanVa} 還沒設定到任何合約，到對帳中心手動銷帳` : '到對帳中心看建議並手動銷帳' });
    }
    const count = (k) => results.filter((r) => r.result === k).length;
    const summary = {
        total: results.length,
        matched: count('MATCHED') + count('PARTIAL') + count('REPORT'),
        unmatched: count('UNMATCHED'),
        duplicate: count('DUPLICATE'),
    };
    if (summary.matched + summary.unmatched > 0) {
        await (0, lineService_1.sendLandlordMessage)(userId, `📥 對帳單匯入完成\n\n共 ${summary.total} 筆入帳\n✅ 自動銷帳：${summary.matched} 筆\n❓ 待人工處理：${summary.unmatched} 筆${summary.duplicate ? `\n↩️ 重複略過：${summary.duplicate} 筆` : ''}`);
    }
    return { summary, results };
}
