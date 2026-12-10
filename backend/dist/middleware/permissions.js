"use strict";
// 模組權限：員工（STAFF）只能呼叫有權限模組的 API。管理員不受限。
Object.defineProperty(exports, "__esModule", { value: true });
exports.MODULE_KEYS = exports.MODULES = void 0;
exports.moduleForPath = moduleForPath;
exports.sanitizePermissions = sanitizePermissions;
exports.MODULES = [
    { key: 'dashboard', label: '總覽' },
    { key: 'properties', label: '房務' },
    { key: 'tenants', label: '租客' },
    { key: 'contracts', label: '合約' },
    { key: 'finance', label: '帳務（收租、水電、電費、統計、鈴聲）' },
    { key: 'invoices', label: '發票管理（開立、作廢、折讓）' },
    { key: 'maintenance', label: '報修' },
    { key: 'parcels', label: '包裹代收' },
    { key: 'tasks', label: '任務管理' },
    { key: 'owners', label: '屋主對帳與撥款' },
    { key: 'listings', label: '空房刊登' },
    { key: 'roi', label: '投報分析' },
    { key: 'market', label: '租金行情' },
    { key: 'settings', label: '設定（通知、LINE 綁定）' },
];
exports.MODULE_KEYS = exports.MODULES.map((m) => m.key);
/**
 * API 路徑前綴 → 模組。依序比對，先中先贏（較長、較特定的放前面）。
 * 沒列到的路徑（例如 /auth/me）只要登入即可。
 */
const PATH_MODULES = [
    [/^\/dashboard/, 'dashboard'],
    [/^\/calendar/, 'dashboard'],
    [/^\/units\/[^/]+\/pricing/, 'market'],
    [/^\/(properties|units|property-files|import)/, 'properties'],
    [/^\/tenants\/[^/]+\/credit/, 'tenants'],
    [/^\/(tenants|tenant-credit|line\/tenants|messages)/, 'tenants'],
    [/^\/(contracts|handovers|contract-templates)/, 'contracts'],
    [/^\/(rent-records|rent-alerts|stats|dorm-records|collection-workbench|finance-overview|utility-bills|expenses|payments|prepaid|prepaid-records|tax-export|ai|transfer-reports|statements|meter-readings)/, 'finance'],
    [/^\/(einvoices|einvoice-config)/, 'invoices'],
    [/^\/maintenance/, 'maintenance'],
    [/^\/parcels/, 'parcels'],
    [/^\/tasks/, 'tasks'],
    [/^\/(owners|owner-statements)/, 'owners'],
    [/^\/payment-gateway/, 'settings'],
    [/^\/online-orders/, 'finance'],
    [/^\/listings/, 'listings'],
    [/^\/roi/, 'roi'],
    [/^\/rent-comps/, 'market'],
    [/^\/(settings|notification-rules|line\/binding)/, 'settings'],
];
function moduleForPath(path) {
    for (const [re, key] of PATH_MODULES)
        if (re.test(path))
            return key;
    return null;
}
function sanitizePermissions(input) {
    if (!Array.isArray(input))
        return [];
    return [...new Set(input.filter((k) => typeof k === 'string' && exports.MODULE_KEYS.includes(k)))];
}
