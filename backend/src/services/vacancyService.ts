// 即將空出的房間：合約 N 天內到期（含提前解約改過的到期日）、不是不定期、沒有續約、也還沒簽下一位房客。
// 空房刊登可以提前招租；每天的刊登提醒也用這個判斷，避免把「提前刊登」當成已出租而自動下架。
import { prisma } from '../app';

export const UPCOMING_DAYS = 60;

export interface UpcomingVacancy {
  unitId: string;
  contractId: string;
  tenantName: string;
  endDate: Date;
  availableFrom: Date; // 到期日隔天
  declined: boolean; // 房客已表示不續約
}

export async function upcomingVacancies(where: { userId?: string; unitIds?: string[] }, now = new Date(), days = UPCOMING_DAYS) {
  const until = new Date(now.getTime() + days * 86400_000);
  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      openEnded: false,
      endDate: { gte: new Date(now.getTime() - 86400_000), lte: until },
      renewal: null,
      OR: [{ renewalStatus: null }, { renewalStatus: { not: 'RENEWED' } }],
      unit: { status: 'OCCUPIED', ...(where.userId ? { property: { userId: where.userId } } : {}), ...(where.unitIds ? { id: { in: where.unitIds } } : {}) },
    },
    include: { tenant: { select: { name: true } } },
    orderBy: { endDate: 'asc' },
  });
  if (!contracts.length) return new Map<string, UpcomingVacancy>();
  // 同一間房已經簽了下一份（待生效或接續的生效中合約）→ 不算空出
  const next = await prisma.contract.findMany({
    where: { unitId: { in: contracts.map((c) => c.unitId) }, status: { in: ['PENDING', 'ACTIVE'] }, id: { notIn: contracts.map((c) => c.id) } },
    select: { unitId: true, startDate: true },
  });
  const out = new Map<string, UpcomingVacancy>();
  for (const c of contracts) {
    if (out.has(c.unitId)) continue;
    if (next.some((n) => n.unitId === c.unitId && n.startDate >= c.startDate)) continue;
    out.set(c.unitId, {
      unitId: c.unitId, contractId: c.id, tenantName: c.tenant.name, endDate: c.endDate,
      availableFrom: new Date(c.endDate.getTime() + 86400_000), declined: c.renewalStatus === 'DECLINED',
    });
  }
  return out;
}

/** 台北日期 M/D */
export const mdTaipei = (d: Date) => {
  const t = new Date(d.getTime() + 8 * 3600_000);
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()}`;
};
