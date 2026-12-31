import { isIP } from "node:net";

export const CARD_SEARCH_UNKNOWN_IP = "unknown";

export const clientIpForQuota = (headers: Pick<Headers, "get">): string => {
  const raw = headers.get("x-forwarded-for");
  if (raw === null) return CARD_SEARCH_UNKNOWN_IP;
  const trimmed = raw.trim();
  if (trimmed === "") return CARD_SEARCH_UNKNOWN_IP;
  const parts = trimmed.split(",");
  const last = parts[parts.length - 1]?.trim() ?? "";
  return isIP(last) !== 0 ? last : CARD_SEARCH_UNKNOWN_IP;
};
