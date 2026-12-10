import { AsyncLocalStorage } from 'async_hooks';
import { Prisma, PrismaClient } from '@prisma/client';

// 員工只能管理指定物件：requireAuth 把可管理的物件 id 放進這次請求的 context，
// Prisma 查詢攔截器替每個查詢自動加上物件範圍條件。
// 沒有 context（管理員、未限定的員工、排程、LINE webhook）一律不過濾。

interface Scope { propertyIds: string[]; contractIds?: Promise<string[]> }
export const scopeStore = new AsyncLocalStorage<Scope>();

export const currentScope = () => scopeStore.getStore() ?? null;

type Where = Record<string, unknown>;

/** 各 model 的範圍條件；沒列到的 model 不受物件範圍影響（例如 User、設定） */
function filterFor(model: string, ids: string[], contractIds: () => Promise<string[]>): Where | Promise<Where> | null {
  const inIds = { in: ids };
  const unit = { propertyId: inIds };
  const contract = { unit };
  // 租客：有租約在範圍內，或還沒有任何租約（員工剛建立的新房客）
  const tenant = { OR: [{ contracts: { some: contract } }, { contracts: { none: {} } }] };
  switch (model) {
    case 'Property': return { id: inIds };
    case 'Unit': return unit;
    case 'Contract': return contract;
    case 'RentRecord': return { contract };
    case 'Tenant': return tenant;
    case 'MaintenanceRequest': return { unit };
    case 'Expense': return { OR: [{ propertyId: inIds }, { unit }] };
    case 'UtilityBill': return { propertyId: inIds };
    case 'UtilityAllocation': return { unit };
    case 'PropertyFile': return { propertyId: inIds };
    case 'ListingRecord': return { unit };
    case 'Handover': return { contract };
    case 'PrepaidRecord': return { unit };
    case 'MeterReading': return { unit };
    case 'Parcel': return { OR: [{ unit }, { unitId: null }] };
    case 'Payment': return { OR: [{ contract }, { contractId: null }] };
    case 'DepositRefund': return { contract };
    case 'VirtualAccount': return { contract };
    case 'ContractSignature': return { contract };
    case 'TransferReport': return { tenant };
    case 'TenantMessage': return { tenant };
    case 'CalendarEvent': return { OR: [{ propertyId: null }, { propertyId: inIds }] };
    case 'Task': return { OR: [{ propertyId: null }, { propertyId: inIds }] };
    case 'EInvoice': return contractIds().then((cids) => ({ OR: [{ contractId: { in: cids } }, { contractId: null }] }));
    case 'EInvoiceLink': return { rentRecord: { contract } };
    default: return null;
  }
}

const READ_WRITE = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy',
  'update', 'updateMany', 'delete', 'deleteMany',
]);

export function installPropertyScope(prisma: PrismaClient) {
  prisma.$use(async (params: Prisma.MiddlewareParams, next) => {
    const scope = scopeStore.getStore();
    if (!scope || !params.model || !READ_WRITE.has(params.action)) return next(params);
    const contractIds = () => {
      // 只查一次，且查的時候要跳出 context（避免遞迴套用範圍）
      scope.contractIds ??= scopeStore.exit(() => prisma.contract.findMany({ where: { unit: { propertyId: { in: scope.propertyIds } } }, select: { id: true } }).then((r) => r.map((c) => c.id)));
      return scope.contractIds;
    };
    const f = await filterFor(params.model, scope.propertyIds, contractIds);
    if (!f) return next(params);
    const args = (params.args ??= {});
    const where = args.where as Where | undefined;
    // findUnique／update／delete 的 where 要保留唯一鍵在最外層（Prisma 5 允許額外加條件）
    if (where && Object.keys(where).length) {
      const prev = where.AND;
      args.where = { ...where, AND: [...(Array.isArray(prev) ? prev : prev ? [prev] : []), f] };
    } else {
      args.where = f;
    }
    return next(params);
  });
}
