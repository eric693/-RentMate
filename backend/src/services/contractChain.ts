import { prisma } from '../app';

/**
 * 續約鏈：這份合約 + 它續約前的舊約（一路往前）。
 * 續約後帳單、虛擬帳號銷帳、轉帳回報都要連舊約沒繳清的租金一起算，避免欠款被新約蓋掉。
 */
export async function contractChainIds(contractId: string): Promise<string[]> {
  const ids = [contractId];
  let cur: string | null = contractId;
  for (let i = 0; i < 20 && cur; i++) {
    const c: { renewedFromId: string | null } | null = await prisma.contract.findUnique({ where: { id: cur }, select: { renewedFromId: true } });
    cur = c?.renewedFromId ?? null;
    if (cur && !ids.includes(cur)) ids.push(cur);
    else break;
  }
  return ids;
}

/** 往後找：這份合約續約後目前生效的那份（沒有續約或新約還沒生效就回自己） */
export async function latestContractId(contractId: string): Promise<string> {
  let cur = contractId;
  for (let i = 0; i < 20; i++) {
    const next: { id: string; status: string } | null = await prisma.contract.findUnique({ where: { renewedFromId: cur }, select: { id: true, status: true } });
    if (!next || next.status !== 'ACTIVE') break;
    cur = next.id;
  }
  return cur;
}
