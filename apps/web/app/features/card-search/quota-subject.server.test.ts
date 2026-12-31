// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CARD_SEARCH_UNKNOWN_IP, clientIpForQuota } from "./quota-subject.server";

describe("clientIpForQuota", () => {
  it("returns a single trimmed IP", () => {
    expect(clientIpForQuota(new Headers({ "x-forwarded-for": " 203.0.113.9 " }))).toBe("203.0.113.9");
  });

  it("returns only the final entry from a comma list", () => {
    expect(clientIpForQuota(new Headers({ "x-forwarded-for": "198.51.100.7, 203.0.113.9" }))).toBe(
      "203.0.113.9",
    );
  });

  it("maps different caller-controlled leading entries to the same final IP", () => {
    const first = clientIpForQuota(new Headers({ "x-forwarded-for": "198.51.100.7, 203.0.113.9" }));
    const second = clientIpForQuota(new Headers({ "x-forwarded-for": "192.0.2.44, 203.0.113.9" }));
    expect(first).toBe("203.0.113.9");
    expect(second).toBe(first);
  });

  it("uses unknown when the final token is invalid even if a leading token is valid", () => {
    expect(clientIpForQuota(new Headers({ "x-forwarded-for": "203.0.113.9, not-an-ip" }))).toBe(
      CARD_SEARCH_UNKNOWN_IP,
    );
  });

  it("uses unknown when the header is missing or empty", () => {
    expect(clientIpForQuota(new Headers())).toBe("unknown");
    expect(clientIpForQuota(new Headers({ "x-forwarded-for": "   " }))).toBe("unknown");
  });

  it("returns an IPv6 final entry", () => {
    expect(clientIpForQuota(new Headers({ "x-forwarded-for": "203.0.113.9, 2001:DB8::1" }))).toBe(
      "2001:DB8::1",
    );
  });
});
