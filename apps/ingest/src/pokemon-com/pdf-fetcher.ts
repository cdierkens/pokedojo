/**
 * PDF fetcher — downloads PDFs from Imperva-protected sites by fetching
 * from within an active browser page context.
 *
 * Strategy: navigate Chrome to the parent page first (establishing the
 * Imperva session), then use page.evaluate(fetch(url)) to download the
 * PDF binary data through the browser's already-authenticated session.
 */
import type { ChildProcess } from "node:child_process";

import { Effect } from "effect";
import { spawn } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import * as path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chromium } from "playwright-core";

// --- Types ---

export interface PdfExtraction {
  readonly pageCount: number;
  readonly text: string;
  readonly totalChars: number;
}

export class PdfFetchError {
  readonly _tag = "PdfFetchError";
  constructor(
    readonly url: string,
    readonly reason: string,
  ) {}
}

// --- Constants ---

const CONTEXTS_DIR = path.resolve(import.meta.dirname, "..", "..", "data", "contexts");
const CDP_PORT = 9224; // Different port than BrowserScraper to avoid conflicts
const CHROME_PATHS: Record<string, string> = {
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  linux: "/usr/bin/google-chrome",
  win32: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
};

const PARENT_PAGE_URL =
  "https://www.pokemon.com/us/play-pokemon/about/tournaments-rules-and-resources";

// --- Public API ---

/**
 * Fetch a PDF from a WAF-protected URL using the browser's session context.
 * Returns extracted text content.
 */
export function fetchAndExtractPdf(
  pdfUrl: string,
): Effect.Effect<PdfExtraction, PdfFetchError> {
  return Effect.gen(function* () {
    // Verify context exists
    const ctxPath = path.join(CONTEXTS_DIR, "pokemon.json");
    yield* Effect.tryPromise({
      catch: () => new PdfFetchError(pdfUrl, `Context not found: ${ctxPath}`),
      try: () => access(ctxPath),
    });

    // Read cookies
    const contextJson = yield* Effect.tryPromise({
      catch: () => new PdfFetchError(pdfUrl, "Failed to read context file"),
      try: () => readFile(ctxPath, "utf-8").then(JSON.parse),
    });

    const cookies = Array.isArray(contextJson.cookies) ? contextJson.cookies : [];

    // Spawn Chrome
    const profileDir = path.join(CONTEXTS_DIR, ".chrome-profile-pokemon-pdf");
    const chromePath = CHROME_PATHS[process.platform] ?? CHROME_PATHS.linux;

    const chrome: ChildProcess = yield* Effect.try({
      catch: (e) => new PdfFetchError(pdfUrl, `Chrome launch failed: ${e}`),
      try: () => {
        const proc = spawn(chromePath, [
          `--remote-debugging-port=${CDP_PORT}`,
          `--user-data-dir=${profileDir}`,
          "--no-first-run",
          "--no-default-browser-check",
          "--window-position=10000,10000",
          "--window-size=1280,800",
          "about:blank",
        ], { stdio: "pipe" });
        return proc;
      },
    });

    // Wait for Chrome to start
    yield* Effect.sleep("3 seconds");

    // Connect and fetch
    const result = yield* Effect.tryPromise({
      catch: (e) => new PdfFetchError(pdfUrl, `CDP/fetch failed: ${e}`),
      try: async () => {
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
        const context = browser.contexts()[0];

        // Set cookies
        const cookiesToSet = cookies
          .filter((c: Record<string, unknown>) =>
            typeof c.domain === "string" && c.domain.includes("pokemon.com"),
          )
          .map((c: Record<string, unknown>) => ({
            domain: String(c.domain ?? ""),
            httpOnly: Boolean(c.httpOnly ?? false),
            name: String(c.name ?? ""),
            path: String(c.path ?? "/"),
            secure: Boolean(c.secure ?? false),
            value: String(c.value ?? ""),
          }));
        await context.addCookies(cookiesToSet);

        const page = context.pages()[0] ?? await context.newPage();

        // Navigate to parent page to establish session
        await page.goto(PARENT_PAGE_URL, {
          timeout: 30000,
          waitUntil: "domcontentloaded",
        });
        await page.waitForTimeout(5000);

        // Fetch PDF via page context (runs in browser — can't use Effect/Schema)
         
        const pdfResult = await page.evaluate(async (url: string) => {
          const response = await fetch(url);
          if (!response.ok) return { error: `HTTP ${response.status}` };
          const blob = await response.blob();
          const reader = new FileReader();
          // eslint-disable-next-line no-restricted-syntax
          return new Promise<{ data?: string; error?: string }>((resolve) => {
            reader.onload = () => {
              // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
              const dataUrl = reader.result as string;
              resolve({ data: dataUrl.split(",")[1] });
            };
            reader.onerror = () => resolve({ error: "FileReader failed" });
            reader.readAsDataURL(blob);
          });
        }, pdfUrl);

        await browser.close();
        return pdfResult;
      },
    }).pipe(
      Effect.ensuring(Effect.sync(() => { chrome.kill("SIGTERM"); })),
    );

    if (result.error || !result.data) {
      return yield* Effect.fail(
        new PdfFetchError(pdfUrl, result.error ?? "No data returned"),
      );
    }

    // Extract text from PDF buffer
    const buffer = Buffer.from(result.data, "base64");
    const extraction = yield* extractPdfText(buffer, pdfUrl);
    return extraction;
  });
}

/**
 * Extract text from a PDF buffer using pdfjs-dist.
 */
function extractPdfText(
  buffer: Buffer,
  url: string,
): Effect.Effect<PdfExtraction, PdfFetchError> {
  return Effect.tryPromise({
    catch: (e) => new PdfFetchError(url, `PDF text extraction failed: ${e}`),
    try: async () => {
      const pdf = await getDocument({ data: new Uint8Array(buffer) }).promise;
      const pageCount = pdf.numPages;
      let allText = "";

      for (let i = 1; i <= pageCount; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ");
        allText += `\n--- Page ${i} ---\n${pageText}`;
      }

      return {
        pageCount,
        text: allText.trim(),
        totalChars: allText.length,
      };
    },
  });
}
