import { existParentDomain, normalizeDomain } from "./base";

export { normalizeDomain };

/**
 * 域名匹配范围去重
 */
export function domainDedup(list: string[]): string[] {
  if (!list || list.length === 0) {
    return [];
  }
  const normalized: string[] = [];
  for (const item of list) {
    const host = normalizeDomain(item);
    if (host) normalized.push(host);
  }
  const sorted = normalized.sort((a, b) => a.length - b.length);
  const result: string[] = [];
  for (const v of sorted) {
    if (!existParentDomain(result, v)) {
      result.push(v);
    }
  }
  return result;
}

/**
 * 域名合并去重
 */
export function domainMergeDedup(...list: (string[] | undefined | null)[]): string[] {
  return domainDedup(list.filter((v): v is string[] => Array.isArray(v)).flat());
}