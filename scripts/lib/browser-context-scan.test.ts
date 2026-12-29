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

  it("flags browser context paths even when the JSON is empty or malformed", () => {
    const result = scanBrowserContextFiles([
      { content: "{}", path: "apps/ingest/browser-contexts/empty.json" },
      { content: "not json", path: "apps/ingest/data/contexts/broken.json" },
    ]);

    expect(result.findings).toEqual([
      { path: "apps/ingest/browser-contexts/empty.json", reasons: ["browser context path"] },
      { path: "apps/ingest/data/contexts/broken.json", reasons: ["browser context path"] },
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
      { path: "service-account.json", reasons: ["service account private key"] },
    ]);

    const output = formatBrowserContextFindings(result.findings);
    expect(output).not.toContain("MIIEprivate-key-body");
    expect(output).not.toContain("scanner@example.iam.gserviceaccount.com");
  });

  it("passes ordinary config, code, and test fixtures", () => {
    const result = scanBrowserContextFiles([
      { content: "plain text", path: "README.md" },
      { content: "export const config = { retries: 3 };", path: "src/config.ts" },
      { content: JSON.stringify({ cookies: "not a storage state" }), path: "fixtures/config.json" },
      { content: "{}", path: "apps/ingest/data/contexts/.gitkeep" },
    ]);

    expect(result.findings).toEqual([]);
  });

  it("skips binary asset paths from tracked file reads", () => {
    expect(isScannableTrackedPath("apps/web/public/image.png")).toBe(false);
    expect(isScannableTrackedPath("apps/web/app/routes/index.tsx")).toBe(true);
    expect(isScannableTrackedPath("apps/ingest/browser-contexts/pokemoncard.json")).toBe(true);
  });
});
