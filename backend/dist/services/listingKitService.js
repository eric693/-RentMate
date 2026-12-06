"use strict";
// 591 刊登包：房間的刊登資料（存在 Unit.listingInfo）。
// 591 沒有公開的刊登 API，系統把欄位整理好、一鍵複製，房東自己貼到 591 刊登頁。
Object.defineProperty(exports, "__esModule", { value: true });
exports.GENDERS = exports.EQUIPMENT = exports.KINDS = void 0;
exports.normalizeListingInfo = normalizeListingInfo;
exports.storedPhotos = storedPhotos;
exports.KINDS = ['整層住家', '獨立套房', '分租套房', '雅房', '車位', '其他'];
exports.EQUIPMENT = ['冷氣', '冰箱', '洗衣機', '電視', '熱水器', '網路', '第四台', '天然瓦斯', '床', '衣櫃', '沙發', '桌椅', '電梯', '車位', '陽台'];
exports.GENDERS = ['不限', '限男', '限女'];
const num = (v, min, max) => {
    if (v === null || v === undefined || v === '')
        return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const bool = (v) => v === true || v === 'true';
/** 只留認得的欄位、限制範圍與長度（照片路徑另由上傳 API 管理） */
function normalizeListingInfo(input, photos) {
    const i = input ?? {};
    return {
        kind: exports.KINDS.includes(i.kind) ? i.kind : '獨立套房',
        areaPing: num(i.areaPing, 0, 9999),
        totalFloors: num(i.totalFloors, 1, 200),
        rooms: num(i.rooms, 0, 20),
        livingRooms: num(i.livingRooms, 0, 20),
        bathrooms: num(i.bathrooms, 0, 20),
        depositMonths: num(i.depositMonths, 0, 12),
        managementFee: num(i.managementFee, 0, 1000000),
        minLeaseMonths: num(i.minLeaseMonths, 0, 120),
        moveIn: str(i.moveIn, 30),
        equipment: Array.isArray(i.equipment) ? [...new Set(i.equipment.filter((e) => exports.EQUIPMENT.includes(String(e))))] : [],
        cooking: bool(i.cooking),
        pets: bool(i.pets),
        rentSubsidy: bool(i.rentSubsidy),
        taxDeclaration: bool(i.taxDeclaration),
        household: bool(i.household),
        gender: exports.GENDERS.includes(i.gender) ? i.gender : '不限',
        transport: str(i.transport, 200),
        highlights: str(i.highlights, 2000),
        title: str(i.title, 60),
        photos,
    };
}
function storedPhotos(info) {
    const p = info?.photos;
    return Array.isArray(p) ? p.filter((x) => typeof x === 'string' && x.startsWith('/uploads/listings/')) : [];
}
