"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TONE = exports.BRAND = void 0;
exports.row = row;
exports.uriButton = uriButton;
exports.msgButton = msgButton;
exports.card = card;
exports.flex = flex;
exports.textToFlex = textToFlex;
exports.statementFlex = statementFlex;
exports.signInviteFlex = signInviteFlex;
exports.welcomeFlex = welcomeFlex;
exports.helpFlex = helpFlex;
exports.BRAND = '#3F6B4E'; // 系統主色（深綠）
const INK = '#1F2937';
const INK2 = '#6B7280';
const INK3 = '#9CA3AF';
const LINE_COLOR = '#E5E7EB';
const BG = '#F7F5F0';
exports.TONE = {
    brand: { bar: exports.BRAND, soft: '#EEF3EF' },
    success: { bar: '#15803D', soft: '#ECFDF3' },
    danger: { bar: '#B91C1C', soft: '#FEF2F2' },
    warning: { bar: '#B45309', soft: '#FFFBEB' },
    info: { bar: '#1D4ED8', soft: '#EFF6FF' },
};
const txt = (text, o = {}) => ({ type: 'text', text: text || ' ', wrap: true, size: 'sm', color: INK, ...o });
const box = (layout, contents, o = {}) => ({ type: 'box', layout, contents, ...o });
const sep = () => ({ type: 'separator', color: LINE_COLOR, margin: 'md' });
function row(label, value, o = {}) {
    return box('horizontal', [
        txt(label, { color: INK2, flex: 4, size: o.big ? 'md' : 'sm' }),
        txt(value, { flex: 6, align: 'end', weight: o.bold ? 'bold' : 'regular', color: o.color ?? INK, size: o.big ? 'lg' : 'sm' }),
    ], { margin: 'sm' });
}
function uriButton(label, uri, primary = true) {
    return { type: 'button', style: primary ? 'primary' : 'secondary', color: primary ? exports.BRAND : undefined, height: 'sm', action: { type: 'uri', label: label.slice(0, 20), uri } };
}
function msgButton(label, text, primary = false) {
    return { type: 'button', style: primary ? 'primary' : 'secondary', color: primary ? exports.BRAND : undefined, height: 'sm', action: { type: 'message', label: label.slice(0, 20), text } };
}
/** 標準卡片：彩色標題列 + 內容 + 按鈕 */
function card(o) {
    const t = exports.TONE[o.tone ?? 'brand'];
    return {
        type: 'bubble',
        size: 'mega',
        header: box('vertical', [
            txt(o.title, { color: '#FFFFFF', weight: 'bold', size: 'lg' }),
            ...(o.subtitle ? [txt(o.subtitle, { color: '#FFFFFFCC', size: 'xs', margin: 'xs' })] : []),
        ], { backgroundColor: t.bar, paddingAll: '16px' }),
        body: box('vertical', o.body.length ? o.body : [txt(' ')], { paddingAll: '16px', spacing: 'none' }),
        ...(o.buttons?.length || o.note
            ? {
                footer: box('vertical', [
                    ...(o.buttons ?? []),
                    ...(o.note ? [txt(o.note, { size: 'xxs', color: INK3, align: 'center', margin: 'sm' })] : []),
                ], { spacing: 'sm', paddingAll: '12px', backgroundColor: BG }),
            }
            : {}),
        styles: { footer: { separator: false } },
    };
}
function flex(altText, bubble) {
    return { type: 'flex', altText: altText.slice(0, 390) || '通知', contents: bubble };
}
// ── 文字通知自動轉卡片 ─────────────────────────────────────────
function toneOf(title, text) {
    if (/^✅|成功|已收到|已確認|完成/.test(title))
        return 'success';
    if (/逾期|退回|失敗|⚠️|❗|🚨|不足|查無/.test(title))
        return 'danger';
    if (/提醒|即將|到期|⏰|📢|⌛/.test(title) || /到期/.test(text.slice(0, 40)))
        return 'warning';
    if (/📄|合約|租約|📥/.test(title))
        return 'info';
    return 'brand';
}
function buttonLabel(url) {
    if (/\/pay\//.test(url))
        return '查看帳單・回報轉帳';
    if (/\/sign\//.test(url))
        return '查看並簽署合約';
    if (/\/finance\/transfers/.test(url))
        return '到後台確認入帳';
    if (/\/finance|\/contracts|\/maintenance|crownai\.ink\/?$/.test(url))
        return '開啟管理後台';
    if (/591\.com\.tw/.test(url))
        return '開啟 591';
    if (/\/uploads\//.test(url))
        return '開啟附件';
    return '開啟連結';
}
/**
 * 把「第一行標題 + 內文」的通知文字排成 Flex 卡片：
 *  - 「項目：內容」→ 左右對齊的欄位
 *  - ──── → 分隔線；網址 → 底部按鈕；其他行 → 段落
 */
function textToFlex(text) {
    const lines = text.replace(/\r/g, '').split('\n');
    const title = (lines.shift() ?? '通知').trim();
    const urls = [];
    const body = [];
    let para = [];
    const flush = () => {
        if (para.length)
            body.push(txt(para.join('\n'), { margin: body.length ? 'md' : 'none', color: INK }));
        para = [];
    };
    for (const raw of lines) {
        const l = raw.trim();
        const urlOnly = /^(?:👉\s*)?(https?:\/\/\S+)$/.exec(l);
        const inlineUrl = /(https?:\/\/\S+)/.exec(l);
        if (urlOnly) {
            urls.push(urlOnly[1]);
            continue;
        }
        if (!l) {
            flush();
            continue;
        }
        if (/^[─━-]{4,}$/.test(l)) {
            flush();
            body.push(sep());
            continue;
        }
        const kv = /^([^：:\n]{1,12})[：:]\s*(.+)$/.exec(l);
        if (kv && !inlineUrl && !/[，。！？]$/.test(kv[1])) {
            flush();
            const label = kv[1].replace(/^[•・\s]+/, '');
            const value = kv[2];
            const emph = /合計|應繳|金額|總計|尚欠/.test(label);
            body.push(row(label, value, { bold: emph, color: /逾期/.test(value) ? exports.TONE.danger.bar : undefined }));
            continue;
        }
        if (inlineUrl)
            urls.push(inlineUrl[1]);
        para.push(inlineUrl ? l.replace(inlineUrl[1], '').trim() || ' ' : l);
    }
    flush();
    const uniq = [...new Set(urls)].slice(0, 3);
    const bubble = card({
        title: title.slice(0, 60),
        tone: toneOf(title, text),
        body,
        buttons: uniq.map((u, i) => uriButton(buttonLabel(u), u, i === 0)),
    });
    return flex(`${title}\n${lines.filter(Boolean).slice(0, 4).join(' ')}`, bubble);
}
const NT = (n) => `NT$${Math.round(n).toLocaleString()}`;
const md = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(d);
/** 帳單：各期金額、合計、匯款帳號、查看帳單按鈕 */
function statementFlex(st, headline) {
    const anyOverdue = st.items.some((i) => i.overdue);
    const [title, ...more] = (headline ?? '🧾 租金帳單').split('\n');
    const subtitle = more.join('　') || st.room;
    if (!st.items.length) {
        return flex(`${title}：目前沒有未繳款項`, card({
            title, subtitle, tone: 'success',
            body: [txt(`${st.tenantName} 您好，目前沒有未繳的款項，謝謝您！`)],
        }));
    }
    const body = [
        txt(`${st.tenantName} 您好`, { color: INK2, size: 'xs' }),
        box('vertical', [
            txt('合計應繳', { color: INK2, size: 'xs' }),
            txt(NT(st.total), { size: 'xxl', weight: 'bold', color: anyOverdue ? exports.TONE.danger.bar : INK }),
        ], { margin: 'md' }),
        sep(),
        ...st.items.map((i) => box('horizontal', [
            box('vertical', [
                txt(i.label, { size: 'sm' }),
                txt(i.overdue ? '已逾期' : `${md(i.dueDate)} 到期`, { size: 'xxs', color: i.overdue ? exports.TONE.danger.bar : INK3 }),
            ], { flex: 6 }),
            txt(NT(i.remaining), { flex: 4, align: 'end', gravity: 'center', weight: 'bold', color: i.overdue ? exports.TONE.danger.bar : INK }),
        ], { margin: 'md' })),
    ];
    if (st.account) {
        body.push(sep(), box('vertical', [
            txt('💳 匯款帳號', { size: 'xs', color: INK2 }),
            txt(st.account, { size: 'sm', weight: 'bold', margin: 'xs' }),
        ], { margin: 'md', backgroundColor: exports.TONE.brand.soft, cornerRadius: '8px', paddingAll: '10px' }));
    }
    return flex(`${title}｜${st.room} 合計應繳 ${NT(st.total)}`, card({
        title,
        subtitle,
        tone: anyOverdue || /逾期/.test(title) ? 'danger' : /提醒/.test(title) ? 'warning' : 'brand',
        body,
        buttons: [uriButton('查看帳單・回報已轉帳', st.url), msgButton('我已轉帳', '已轉帳')],
        note: '轉帳後也可以直接傳轉帳截圖',
    }));
}
/** 合約簽署邀請 */
function signInviteFlex(o) {
    const ymd = (d) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
    const body = [
        txt(o.signed ? `${o.tenantName} 您好，以下是您已簽署的租約，供您留存查閱。` : `${o.tenantName} 您好，房東已備妥租賃契約，請詳閱條款後在簽名欄簽名。`, { color: INK2 }),
        sep(),
        row('物件', o.room),
        ...(o.address ? [row('地址', o.address)] : []),
        row('租期', `${ymd(o.start)}～${ymd(o.end)}`),
        row('月租金', NT(o.rent), { bold: true }),
        ...(o.deposit ? [row('押金', NT(o.deposit))] : []),
    ];
    return flex(o.signed ? `📄 租約書｜${o.room}` : `📄 請簽署租約｜${o.room}`, card({
        title: o.signed ? '📄 租約書' : '📄 租約簽署邀請',
        subtitle: o.room,
        tone: 'info',
        body,
        buttons: [uriButton(o.signed ? '查看租約' : '查看並簽署合約', o.url)],
        note: o.signed ? undefined : '連結僅供本人簽署使用，請勿轉發',
    }));
}
/** 綁定成功歡迎＋功能選單 */
function welcomeFlex(name, role) {
    if (role === 'landlord') {
        return flex(`✅ 綁定成功，歡迎 ${name}`, card({
            title: '✅ LINE 綁定成功',
            subtitle: `歡迎 ${name}`,
            tone: 'success',
            body: [
                txt('之後這些通知會用 LINE 傳給您：', { color: INK2 }),
                txt('• 租客回報已轉帳、線上簽約完成\n• 逾期彙整、合約到期\n• 報修、預付電費不足\n• 對帳單匯入結果、刊登到期', { margin: 'md' }),
            ],
        }));
    }
    return flex(`✅ 綁定成功，${name} 您好`, card({
        title: '✅ 綁定成功',
        subtitle: `${name} 您好`,
        tone: 'success',
        body: [
            txt('之後繳租提醒、帳單、房東公告都會用 LINE 通知您。', { color: INK2 }),
            txt('也可以直接傳文字：', { margin: 'md', size: 'xs', color: INK3 }),
            txt('「帳單」查應繳金額與匯款帳號\n「已轉帳 9000 12345」回報轉帳（金額、末五碼）\n或直接傳轉帳截圖', { margin: 'sm' }),
        ],
        buttons: [msgButton('查詢帳單', '帳單', true), msgButton('使用說明', '說明')],
    }));
}
/** 租客說明選單 */
function helpFlex() {
    return flex('📋 可以使用的功能：帳單、已轉帳', card({
        title: '📋 使用說明',
        tone: 'brand',
        body: [
            row('查帳單', '傳「帳單」'),
            row('回報轉帳', '傳「已轉帳 金額 末五碼」'),
            row('附轉帳截圖', '直接傳圖片'),
            sep(),
            txt('例：已轉帳 9000 12345\n房東確認入帳後會再通知您。', { margin: 'md', size: 'xs', color: INK2 }),
        ],
        buttons: [msgButton('查詢帳單', '帳單', true), msgButton('我已轉帳', '已轉帳')],
    }));
}
