import { describe, expect, it } from "vitest";

import { formatBrowserContextFindings, isScannableTrackedPath, scanBrowserContextFiles } from "./browser-context-scan.js";

const STORAGE_STATE = JSON.stringify({
  cookies: [
    {
      domain: "example.com",
      httpOnly: true,
      name: "session",
      path: "/",
      secure: true,
      value: "super-secret-cookie-value",
    },
  ],
  origins: [
    {
      localStorage: [{ name: "token", value: "super-secret-local-value" }],
      origin: "https://example.com",
    },
  ],
});

describe("browser context scan", () => {
  it("flags browser storage state and formats findings without leaking values or names", () => {
    const result = scanBrowserContextFiles([{ content: STORAGE_STATE, path: "capture.json" }]);

    expect(result.scannedFiles).toBe(1);
    expect(result.findings).toEqual([
      {
        path: "capture.json",
        reasons: ["browser storage state (1 cookies, 1 origins)"],
      },
    ]);

    const output = formatBrowserContextFindings(result.findings);
    expect(output).toContain("capture.json");
    expect(output).toContain("browser storage state (1 cookies, 1 origins)");
    expect(output).not.toContain("super-secret-cookie-value");
    expect(output).not.toContain("super-secret-local-value");
    expect(output).not.toContain("session");
    expect(output).not.toContain("token");
  });

  it("flags cookies-only, origins-only, BOM-prefixed, partial, and cookie-array captures", () => {
    const cookiesOnly = JSON.stringify({
      cookies: [{ domain: "example.com", name: "session", value: "secret-one" }],
    });
    const originsOnly = JSON.stringify({
      origins: [{ localStorage: [{ name: "token", value: "secret-two" }], origin: "https://example.com" }],
    });
    const bom = `\uFEFF${STORAGE_STATE}`;
    const cookieArray = JSON.stringify([{ domain: "example.com", name: "session", value: "secret-three" }]);
    const partial = JSON.stringify({
      cookies: [{ name: "session", value: "secret-four" }, { name: "broken" }],
      origins: [{ localStorage: [], origin: "https://example.com" }, { origin: "https://bad.example" }],
    });

    const result = scanBrowserContextFiles([
      { content: cookiesOnly, path: "cookies-only.json" },
      { content: originsOnly, path: "origins-only.json" },
      { content: bom, path: "bom.json" },
      { content: cookieArray, path: "cookie-array.json" },
      { content: partial, path: "partial.json" },
    ]);

    expect(result.findings).toEqual([
      { path: "cookies-only.json", reasons: ["browser storage state (1 cookies, 0 origins)"] },
      { path: "origins-only.json", reasons: ["browser storage state (0 cookies, 1 origins)"] },
      { path: "bom.json", reasons: ["browser storage state (1 cookies, 1 origins)"] },
      { path: "cookie-array.json", reasons: ["browser storage state (1 cookies, 0 origins)"] },
      { path: "partial.json", reasons: ["browser storage state (1 cookies, 1 origins)"] },
    ]);

    const output = formatBrowserContextFindings(result.findings);
    expect(output).not.toContain("secret-one");
    expect(output).not.toContain("secret-two");
    expect(output).not.toContain("secret-three");
    expect(output).not.toContain("secret-four");
    expect(output).not.toContain("super-secret-cookie-value");
  });

  it("flags HAR captures and Netscape cookie jars without leaking values", () => {
    const har = JSON.stringify({
      log: {
        entries: [
          { request: { cookies: [{ name: "session", value: "har-secret" }] } },
          { response: { cookies: [] } },
          { request: { headers: [{ name: "Cookie", value: "session=header-secret" }] } },
        ],
      },
    });
    const jar = [
      "# Netscape HTTP Cookie File",
      ".example.com\tTRUE\t/\tTRUE\t1999999999\tsession\tjar-secret",
      "#HttpOnly_.example.com\tTRUE\t/\tTRUE\t1999999999\thttpOnlySession\thttponly-secret",
      "not-a-valid-cookie-line",
    ].join("\n");

    const result = scanBrowserContextFiles([
      { content: har, path: "capture.har" },
      { content: jar, path: "cookies.txt" },
    ]);

    expect(result.findings).toEqual([
      { path: "capture.har", reasons: ["HAR capture with cookies (2 entries)"] },
      { path: "cookies.txt", reasons: ["browser cookie jar (2 cookies)"] },
    ]);

    const output = formatBrowserContextFindings(result.findings);
    expect(output).not.toContain("har-secret");
    expect(output).not.toContain("header-secret");
    expect(output).not.toContain("jar-secret");
    expect(output).not.toContain("httponly-secret");
    expect(output).not.toContain("session");
  });

  it("flags an HttpOnly-only cookie jar and combined storage/HAR content independently", () => {
    const httpOnlyJar =
      "# Netscape HTTP Cookie File\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t1999999999\tsession\tjar-secret";
    const combined = JSON.stringify({
      cookies: [{ domain: "example.com", name: "session", value: "secret-one" }],
      log: { entries: [{ request: { headers: [{ name: "Cookie", value: "a=b" }] } }] },
    });

    const result = scanBrowserContextFiles([
      { content: httpOnlyJar, path: "cookies.txt" },
      { content: combined, path: "combined.json" },
    ]);

    expect(result.findings).toEqual([
      { path: "cookies.txt", reasons: ["browser cookie jar (1 cookies)"] },
      {
        path: "combined.json",
        reasons: [
          "browser storage state (1 cookies, 0 origins)",
          "HAR capture with cookies (1 entries)",
        ],
      },
    ]);
  });

  it("flags browser context paths even when the JSON is empty, malformed, or content was skipped", () => {
    const result = scanBrowserContextFiles([
      { content: "{}", path: "apps/ingest/browser-contexts/empty.json" },
      { content: "not json", path: "apps/ingest/data/contexts/broken.json" },
      { content: null, path: "apps/ingest/browser-contexts/capture.png" },
      { content: null, oversized: true, path: "captures/big.har" },
    ]);

    expect(result.trackedFiles).toBe(4);
    expect(result.scannedFiles).toBe(2);
    expect(result.skippedFiles).toBe(2);
    expect(result.findings).toEqual([
      { path: "apps/ingest/browser-contexts/empty.json", reasons: ["browser context path"] },
      { path: "apps/ingest/data/contexts/broken.json", reasons: ["browser context path"] },
      { path: "apps/ingest/browser-contexts/capture.png", reasons: ["browser context path"] },
      { path: "captures/big.har", reasons: ["oversized tracked file not scanned"] },
    ]);
  });

  it("flags PEM private key and service account material without printing values", () => {
    const privateKey = `${["-----BEGIN", "RSA", "PRIVATE KEY-----"].join(" ")}\nMIIEprivate-key-body\n-----END RSA PRIVATE KEY-----`;
    const serviceAccount = JSON.stringify({
      client_email: "scanner@example.iam.gserviceaccount.com",
      private_key: privateKey,
      type: "service_account",
    });

    const result = scanBrowserContextFiles([
      { content: privateKey, path: "key.pem" },
      { content: serviceAccount, path: "service-account.json" },
    ]);

    expect(result.findings).toEqual([
      { path: "key.pem", reasons: ["private key material"] },
      {
        path: "service-account.json",
        reasons: ["service account private key", "private key material"],
      },
    ]);

    const output = formatBrowserContextFindings(result.findings);
    expect(output).not.toContain("MIIEprivate-key-body");
    expect(output).not.toContain("scanner@example.iam.gserviceaccount.com");
  });

  it("passes ordinary config, code, test fixtures, and malformed JSON", () => {
    const result = scanBrowserContextFiles([
      { content: "plain text", path: "README.md" },
      { content: "export const config = { retries: 3 };", path: "src/config.ts" },
      { content: JSON.stringify({ cookies: "not a storage state" }), path: "fixtures/config.json" },
      { content: "not json", path: "fixtures/broken.json" },
      { content: "{}", path: "apps/ingest/data/contexts/.gitkeep" },
    ]);

    expect(result.findings).toEqual([]);
  });

  it("skips binary asset paths from tracked file reads", () => {
    expect(isScannableTrackedPath("apps/web/public/image.png")).toBe(false);
    expect(isScannableTrackedPath("apps/web/app/routes/index.tsx")).toBe(true);
    expect(isScannableTrackedPath("apps/ingest/browser-contexts/pokemoncard.json")).toBe(true);
    expect(isScannableTrackedPath("fixtures/cookies.jar")).toBe(true);
  });
});
