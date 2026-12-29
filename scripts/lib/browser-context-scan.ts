import { Option, Schema } from "effect";

export interface BrowserContextFinding {
  readonly path: string;
  readonly reasons: readonly string[];
}

export interface BrowserContextScanResult {
  readonly findings: readonly BrowserContextFinding[];
  readonly scannedFiles: number;
}

export interface ScannedTrackedFile {
  readonly content: string;
  readonly path: string;
}

const BROWSER_CONTEXT_DIRECTORY = /(^|\/)(?:browser-contexts|data\/contexts)\//;
const STORAGE_STATE_FILENAME = /(^|\/)storage[-_]?state[^/]*\.json$/i;
const PRIVATE_KEY_MATERIAL = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/;
const SERVICE_ACCOUNT_TYPE = /"type"\s*:\s*"service_account"/;
const SERVICE_ACCOUNT_PRIVATE_KEY = /"private_key"\s*:/;

const BINARY_EXTENSIONS = new Set([
  ".avif",
  ".bin",
  ".dll",
  ".dylib",
  ".eot",
  ".exe",
  ".gif",
  ".gz",
  ".ico",
  ".jar",
  ".jpeg",
  ".jpg",
  ".mov",
  ".mp3",
  ".mp4",
  ".otf",
  ".pdf",
  ".png",
  ".so",
  ".tgz",
  ".ttf",
  ".wasm",
  ".wav",
  ".webm",
  ".webp",
  ".woff",
  ".woff2",
  ".zip",
]);

const decodeJson = Schema.decodeUnknownOption(Schema.parseJson(Schema.Unknown));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBrowserContextPath = (filePath: string): boolean =>
  !filePath.endsWith("/.gitkeep") &&
  (BROWSER_CONTEXT_DIRECTORY.test(filePath) || STORAGE_STATE_FILENAME.test(filePath));

const detectBrowserStorageState = (content: string): null | { readonly cookieCount: number; readonly originCount: number } => {
  const parsed = decodeJson(content);
  if (Option.isNone(parsed)) return null;
  const value = parsed.value;
  if (!isRecord(value)) return null;

  const { cookies, origins } = value;
  if (!Array.isArray(cookies) || !Array.isArray(origins)) return null;
  if (cookies.length === 0 && origins.length === 0) return null;

  const cookieShape = cookies.every(
    (cookie) =>
      isRecord(cookie) &&
      typeof cookie.name === "string" &&
      typeof cookie.value === "string" &&
      typeof cookie.domain === "string",
  );
  const originShape = origins.every(
    (origin) => isRecord(origin) && typeof origin.origin === "string" && Array.isArray(origin.localStorage),
  );

  return cookieShape && originShape
    ? { cookieCount: cookies.length, originCount: origins.length }
    : null;
};

const hasServiceAccountPrivateKey = (content: string): boolean =>
  SERVICE_ACCOUNT_TYPE.test(content) && SERVICE_ACCOUNT_PRIVATE_KEY.test(content);

const hasPrivateKeyMaterial = (content: string): boolean => PRIVATE_KEY_MATERIAL.test(content);

export const isScannableTrackedPath = (filePath: string): boolean => {
  const base = filePath.slice(filePath.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  const extension = dot === -1 ? "" : base.slice(dot).toLowerCase();
  return !BINARY_EXTENSIONS.has(extension);
};

export const scanBrowserContextFiles = (
  files: readonly ScannedTrackedFile[],
): BrowserContextScanResult => {
  const findings: BrowserContextFinding[] = [];

  for (const file of files) {
    const reasons: string[] = [];
    if (isBrowserContextPath(file.path)) reasons.push("browser context path");

    const storage = detectBrowserStorageState(file.content);
    if (storage !== null) {
      reasons.push(`browser storage state (${storage.cookieCount} cookies, ${storage.originCount} origins)`);
    } else if (hasServiceAccountPrivateKey(file.content)) {
      reasons.push("service account private key");
    } else if (hasPrivateKeyMaterial(file.content)) {
      reasons.push("private key material");
    }

    if (reasons.length > 0) findings.push({ path: file.path, reasons });
  }

  return { findings, scannedFiles: files.length };
};

export const formatBrowserContextFindings = (findings: readonly BrowserContextFinding[]): string =>
  findings.map((finding) => `- ${finding.path}: ${finding.reasons.join(", ")}`).join("\n");
