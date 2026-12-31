import { Context, Data, type Effect } from "effect";

const parseIpv4 = (value: string): null | readonly number[] => {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/u.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    octets.push(octet);
  }
  return octets;
};

const parseIpv6Groups = (value: string): null | readonly number[] => {
  let normalized = value;
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1) {
    const tail = normalized.slice(lastColon + 1);
    if (tail.includes(".")) {
      const ipv4 = parseIpv4(tail);
      if (ipv4 === null) return null;
      const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
      const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
      normalized = `${normalized.slice(0, lastColon)}:${high}:${low}`;
    }
  }
  if (!/^[0-9a-fA-F:]+$/u.test(normalized)) return null;
  const parts = normalized.split("::");
  if (parts.length > 2) return null;
  const parseGroups = (part: string): null | number[] => {
    if (part === "") return [];
    const groups: number[] = [];
    for (const token of part.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/u.test(token)) return null;
      groups.push(Number.parseInt(token, 16));
    }
    return groups;
  };
  const left = parseGroups(parts[0]);
  if (left === null) return null;
  const right = parts.length === 2 ? parseGroups(parts[1]) : [];
  if (right === null) return null;
  if (parts.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    return [...left, ...Array.from({ length: missing }, () => 0), ...right];
  }
  return left.length === 8 ? left : null;
};

export const canonicalizeCardSearchQuotaIp = (ip: string): string => {
  const trimmed = ip.trim();
  const ipv4 = parseIpv4(trimmed);
  if (ipv4 !== null) return ipv4.join(".");
  const groups = parseIpv6Groups(trimmed);
  if (groups === null) return trimmed;
  const isMapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (isMapped) {
    return [
      groups[6] >> 8,
      groups[6] & 0xff,
      groups[7] >> 8,
      groups[7] & 0xff,
    ].join(".");
  }
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
};

export const CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR = 60;
export const CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR = 600;
export const CARD_SEARCH_QUOTA_RETENTION_MS = 24 * 60 * 60 * 1000;

export type CardSearchQuotaBucket = "ip" | "uid";

export interface CardSearchQuotaContext {
  readonly ip: string;
  readonly now: number;
  readonly uid: null | string;
}

export interface CardSearchQuotaStoreService {
  readonly consume: (
    context: CardSearchQuotaContext,
  ) => Effect.Effect<void, CardSearchQuotaExceededError | CardSearchQuotaStoreError>;
}

export class CardSearchQuotaExceededError extends Data.TaggedError("CardSearchQuotaExceededError")<{
  readonly bucket: CardSearchQuotaBucket;
  readonly retryAfterSeconds: number;
}> {}

export class CardSearchQuotaStore extends Context.Tag("CardSearchQuotaStore")<
  CardSearchQuotaStore,
  CardSearchQuotaStoreService
>() {}

export class CardSearchQuotaStoreError extends Data.TaggedError("CardSearchQuotaStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
