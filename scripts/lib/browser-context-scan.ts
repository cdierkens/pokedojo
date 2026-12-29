import { Option, Schema } from "effect";

export interface BrowserContextFinding {
  readonly path: string;
  readonly reasons: readonly string[];
}

export interface BrowserContextScanResult {
  readonly findings: readonly BrowserContextFinding[];
  readonly scannedFiles: number;
  readonly skippedFiles: number;
  readonly trackedFiles: number;
}

export interface ScannedTrackedFile {
  readonly content: null | string;
  readonly oversized?: boolean;
  readonly path: string;
}

const BROWSER_CONTEXT_DIRECTORY = /(^|\/)(?:browser-contexts|data\/contexts)\//;
const STORAGE_STATE_FILENAME = /(^|\/)storage[-_]?state[^/]*\.json$/i;
const PRIVATE_KEY_MATERIAL = /(?:-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----|-{4} BEGIN SSH2 ENCRYPTED PRIVATE KEY -{4})/;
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

const stripBom = (content: string): string =>
  content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;

const isBrowserContextPath = (filePath: string): boolean =>
  !filePath.endsWith("/.gitkeep") &&
  (BROWSER_CONTEXT_DIRECTORY.test(filePath) || STORAGE_STATE_FILENAME.test(filePath));

const isCookieShape = (value: unknown): boolean =>
  isRecord(value) && typeof value.name === "string" && typeof value.value === "string";

const isOriginShape = (value: unknown): boolean =>
  isRecord(value) && typeof value.origin === "string" && Array.isArray(value.localStorage);

const detectBrowserStorageState = (
  content: string,
): null | { readonly cookieCount: number; readonly originCount: number } => {
  const parsed = decodeJson(stripBom(content));
  if (Option.isNone(parsed)) return null;
  const value = parsed.value;

  if (Array.isArray(value)) {
    const cookieCount = value.filter(isCookieShape).length;
    return cookieCount > 0 ? { cookieCount, originCount: 0 } : null;
  }
  if (!isRecord(value)) return null;

  const cookies = Array.isArray(value.cookies) ? value.cookies : null;
  const origins = Array.isArray(value.origins) ? value.origins : null;
  const cookieCount = cookies?.filter(isCookieShape).length ?? 0;
  const originCount = origins?.filter(isOriginShape).length ?? 0;

  return cookieCount === 0 && originCount === 0 ? null : { cookieCount, originCount };
};

const hasCookieHeader = (headers: unknown): boolean =>
  Array.isArray(headers) &&
  headers.some(
    (header) =>
      isRecord(header) &&
      typeof header.name === "string" &&
      (header.name.toLowerCase() === "cookie" || header.name.toLowerCase() === "set-cookie") &&
      typeof header.value === "string" &&
      header.value.trim().length > 0,
  );

const detectHarCookies = (content: string): number => {
  const parsed = decodeJson(stripBom(content));
  if (Option.isNone(parsed) || !isRecord(parsed.value)) return 0;
  const { log } = parsed.value;
  if (!isRecord(log) || !Array.isArray(log.entries)) return 0;

  return log.entries.filter((entry) => {
    if (!isRecord(entry)) return false;
    const request = isRecord(entry.request) ? entry.request : null;
    const response = isRecord(entry.response) ? entry.response : null;
    const requestCookies = request?.cookies;
    const responseCookies = response?.cookies;
    return (
      (Array.isArray(requestCookies) && requestCookies.length > 0) ||
      (Array.isArray(responseCookies) && responseCookies.length > 0) ||
      hasCookieHeader(request?.headers) ||
      hasCookieHeader(response?.headers)
    );
  }).length;
};

const detectNetscapeCookieJar = (content: string): number => {
  const lines = stripBom(content)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && (line.startsWith("#HttpOnly_") || !line.startsWith("#")));
  if (lines.length === 0) return 0;

  const cookieLines = lines.filter((line) => {
    const unescaped = line.startsWith("#HttpOnly_") ? line.slice("#HttpOnly_".length) : line;
    const fields = unescaped.split("\t");
    if (fields.length < 7) return false;
    const [domain, includeSubdomains, , secure, expires] = fields;
    return (
      domain.length > 0 &&
      (includeSubdomains === "TRUE" || includeSubdomains === "FALSE") &&
      (secure === "TRUE" || secure === "FALSE") &&
      expires !== undefined &&
      /^\d+$/.test(expires)
    );
  });

  return cookieLines.length;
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

export interface ScannedBrowserContextFile {
  readonly finding: BrowserContextFinding | null;
  readonly scanned: boolean;
}

export const scanBrowserContextFile = (file: ScannedTrackedFile): ScannedBrowserContextFile => {
  const reasons: string[] = [];
  if (isBrowserContextPath(file.path)) reasons.push("browser context path");
  if (file.oversized === true) reasons.push("oversized tracked file not scanned");

  if (file.content !== null) {
    const storage = detectBrowserStorageState(file.content);
    if (storage !== null) {
      reasons.push(`browser storage state (${storage.cookieCount} cookies, ${storage.originCount} origins)`);
    }
    const harCookies = detectHarCookies(file.content);
    if (harCookies > 0) reasons.push(`HAR capture with cookies (${harCookies} entries)`);
    const jarCookies = detectNetscapeCookieJar(file.content);
    if (jarCookies > 0) reasons.push(`browser cookie jar (${jarCookies} cookies)`);

    if (hasServiceAccountPrivateKey(file.content)) reasons.push("service account private key");
    if (hasPrivateKeyMaterial(file.content)) reasons.push("private key material");
  }

  return {
    finding: reasons.length > 0 ? { path: file.path, reasons } : null,
    scanned: file.content !== null,
  };
};

export const scanBrowserContextFiles = (
  files: readonly ScannedTrackedFile[],
): BrowserContextScanResult => {
  const findings: BrowserContextFinding[] = [];
  let scannedFiles = 0;

  for (const file of files) {
    const result = scanBrowserContextFile(file);
    if (result.scanned) scannedFiles += 1;
    if (result.finding !== null) findings.push(result.finding);
  }

  return {
    findings,
    scannedFiles,
    skippedFiles: files.length - scannedFiles,
    trackedFiles: files.length,
  };
};

export const formatBrowserContextFindings = (findings: readonly BrowserContextFinding[]): string =>
  findings.map((finding) => `- ${finding.path}: ${finding.reasons.join(", ")}`).join("\n");
