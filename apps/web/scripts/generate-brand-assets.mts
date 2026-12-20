import { type Browser, chromium, type Page } from "@playwright/test";
import { Data, Effect, Either } from "effect";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(SCRIPT_DIR, "..");
const BRAND_DIR = resolve(WEB_ROOT, "brand");
const PUBLIC_DIR = resolve(WEB_ROOT, "public");
const TROPHY_PATH = resolve(BRAND_DIR, "trophy.svg");
const OG_TEMPLATE_PATH = resolve(BRAND_DIR, "og-card.template.svg");
const INSTALL_CHROMIUM_COMMAND = "pnpm --filter web exec playwright install chromium";
const TILE_SIZE = 512;
const DEFAULT_GLYPH_BOX = 320;
const MASKABLE_GLYPH_BOX = 240;
const OG_TILE_SIZE = 180;
const OG_TILE_X = 96;
const OG_TILE_Y = 225;
const OG_GLYPH_BOX = 160;
const OG_TEMPLATE_PLACEHOLDER = "<!-- {{ICON}} -->";

const BRAND_NAVY = "#001228";
const BRAND_YELLOW = "#FFCB05";

const SITE_MANIFEST = {
  background_color: BRAND_NAVY,
  icons: [
    { purpose: "any", sizes: "192x192", src: "/icon-192.png", type: "image/png" },
    { purpose: "any", sizes: "512x512", src: "/icon-512.png", type: "image/png" },
    { purpose: "maskable", sizes: "512x512", src: "/icon-maskable-512.png", type: "image/png" },
  ],
  name: "PokeDojo",
  short_name: "PokeDojo",
  theme_color: BRAND_NAVY,
};

type BrandAssetError = AssetWriteError | BrowserLaunchError | SourceReadError | SvgRenderError;

interface TileOptions {
  readonly glyphBox?: number;
  readonly rounded: boolean;
  readonly size: number;
}

interface Viewport {
  readonly height: number;
  readonly width: number;
}

class AssetWriteError extends Data.TaggedError("AssetWriteError")<{
  readonly cause: unknown;
  readonly path: string;
}> {}

class BrowserLaunchError extends Data.TaggedError("BrowserLaunchError")<{
  readonly cause: unknown;
}> {}

class SourceReadError extends Data.TaggedError("SourceReadError")<{
  readonly cause: unknown;
  readonly path: string;
}> {}

class SvgRenderError extends Data.TaggedError("SvgRenderError")<{
  readonly cause: unknown;
  readonly label: string;
}> {}

function buildIco(entries: readonly { readonly png: Buffer; readonly size: number }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(entries.length * 16);
  let imageOffset = 6 + entries.length * 16;
  for (const [index, entry] of entries.entries()) {
    const base = index * 16;
    directory.writeUInt8(entry.size >= 256 ? 0 : entry.size, base);
    directory.writeUInt8(entry.size >= 256 ? 0 : entry.size, base + 1);
    directory.writeUInt8(0, base + 2);
    directory.writeUInt8(0, base + 3);
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(entry.png.length, base + 8);
    directory.writeUInt32LE(imageOffset, base + 12);
    imageOffset += entry.png.length;
  }
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)]);
}

function buildOgSvg(templateSvg: string, glyphMarkup: string): string {
  const tileOffset = (OG_TILE_SIZE - OG_GLYPH_BOX) / 2;
  const iconMarkup = `<g transform="translate(${OG_TILE_X} ${OG_TILE_Y})">
    <rect width="${OG_TILE_SIZE}" height="${OG_TILE_SIZE}" rx="40" fill="${BRAND_YELLOW}" />
    <g transform="translate(${tileOffset} ${tileOffset}) scale(${OG_GLYPH_BOX / 24})">${glyphMarkup}</g>
  </g>`;
  return templateSvg.replace(OG_TEMPLATE_PLACEHOLDER, iconMarkup);
}

function buildTileSvg(glyphMarkup: string, { glyphBox = DEFAULT_GLYPH_BOX, rounded, size }: TileOptions): string {
  const radius = rounded ? 112 : 0;
  const offset = (TILE_SIZE - glyphBox) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${TILE_SIZE} ${TILE_SIZE}">
  <rect width="${TILE_SIZE}" height="${TILE_SIZE}" rx="${radius}" ry="${radius}" fill="${BRAND_YELLOW}" />
  <g transform="translate(${offset} ${offset}) scale(${glyphBox / 24})">${glyphMarkup}</g>
</svg>
`;
}

function extractGlyphMarkup(sourceSvg: string): string {
  const openingEnd = sourceSvg.indexOf(">");
  const closingStart = sourceSvg.lastIndexOf("</svg>");
  return sourceSvg.slice(openingEnd + 1, closingStart).trim();
}

const readSource = (path: string): Effect.Effect<string, SourceReadError> =>
  Effect.tryPromise({
    catch: (cause) => new SourceReadError({ cause, path }),
    try: () => readFile(path, "utf8"),
  });

const writeAsset = (relativePath: string, data: Buffer | string): Effect.Effect<void, AssetWriteError> => {
  const path = resolve(PUBLIC_DIR, relativePath);
  return Effect.tryPromise({
    catch: (cause) => new AssetWriteError({ cause, path }),
    try: async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, data);
    },
  });
};

const launchBrowser: Effect.Effect<Browser, BrowserLaunchError> = Effect.tryPromise({
  catch: (cause) => new BrowserLaunchError({ cause }),
  try: () => chromium.launch(),
});

const renderSvgToPng = (
  browser: Browser,
  svg: string,
  viewport: Viewport,
  label: string,
): Effect.Effect<Buffer, SvgRenderError> =>
  Effect.gen(function* () {
    const acquire = Effect.tryPromise({
      catch: (cause) => new SvgRenderError({ cause, label }),
      try: () =>
        browser.newPage({
          deviceScaleFactor: 1,
          viewport,
        }),
    });
    const render = (page: Page): Effect.Effect<Buffer, SvgRenderError> =>
      Effect.gen(function* () {
        yield* Effect.tryPromise({
          catch: (cause) => new SvgRenderError({ cause, label }),
          try: () =>
            page.setContent(
              `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent}svg{display:block}</style></head><body>${svg}</body></html>`,
              { waitUntil: "load" },
            ),
        });
        return yield* Effect.tryPromise({
          catch: (cause) => new SvgRenderError({ cause, label }),
          try: () => page.screenshot({ omitBackground: true, type: "png" }),
        });
      });
    return yield* Effect.acquireUseRelease(acquire, render, (page) =>
      Effect.promise(() => page.close()),
    );
  });

function formatError(error: BrandAssetError): string {
  if (error._tag === "BrowserLaunchError") {
    const cause = error.cause instanceof Error ? error.cause.message : String(error.cause);
    return [
      "Failed to launch Playwright Chromium for brand asset generation.",
      `Install the browser with: ${INSTALL_CHROMIUM_COMMAND}`,
      `Cause: ${cause}`,
    ].join("\n");
  }
  const cause = error.cause instanceof Error ? error.cause.message : String(error.cause);
  if (error._tag === "AssetWriteError") return `Failed to write ${error.path}: ${cause}`;
  if (error._tag === "SourceReadError") return `Failed to read ${error.path}: ${cause}`;
  return `Failed to render ${error.label}: ${cause}`;
}

const program = Effect.gen(function* () {
  const sourceSvg = yield* readSource(TROPHY_PATH);
  const ogTemplate = yield* readSource(OG_TEMPLATE_PATH);
  const glyphMarkup = extractGlyphMarkup(sourceSvg);
  const faviconSvg = buildTileSvg(glyphMarkup, { rounded: true, size: TILE_SIZE });
  yield* writeAsset("favicon.svg", faviconSvg);
  yield* writeAsset("site.webmanifest", `${JSON.stringify(SITE_MANIFEST, null, 2)}\n`);

  return yield* Effect.acquireUseRelease(
    launchBrowser,
    (browser) =>
      Effect.gen(function* () {
        const [png16, png32, appleTouch, icon192, icon512, iconMaskable512, ogDefault] = yield* Effect.all(
          [
            renderSvgToPng(
              browser,
              buildTileSvg(glyphMarkup, { rounded: true, size: 16 }),
              { height: 16, width: 16 },
              "favicon-16x16.png",
            ),
            renderSvgToPng(
              browser,
              buildTileSvg(glyphMarkup, { rounded: true, size: 32 }),
              { height: 32, width: 32 },
              "favicon-32x32.png",
            ),
            renderSvgToPng(
              browser,
              buildTileSvg(glyphMarkup, { rounded: false, size: 180 }),
              { height: 180, width: 180 },
              "apple-touch-icon.png",
            ),
            renderSvgToPng(
              browser,
              buildTileSvg(glyphMarkup, { rounded: false, size: 192 }),
              { height: 192, width: 192 },
              "icon-192.png",
            ),
            renderSvgToPng(
              browser,
              buildTileSvg(glyphMarkup, { rounded: false, size: 512 }),
              { height: 512, width: 512 },
              "icon-512.png",
            ),
            renderSvgToPng(
              browser,
              buildTileSvg(glyphMarkup, { glyphBox: MASKABLE_GLYPH_BOX, rounded: false, size: 512 }),
              { height: 512, width: 512 },
              "icon-maskable-512.png",
            ),
            renderSvgToPng(
              browser,
              buildOgSvg(ogTemplate, glyphMarkup),
              { height: 630, width: 1200 },
              "images/og-default.png",
            ),
          ],
          { concurrency: "unbounded" },
        );
        yield* writeAsset("favicon-16x16.png", png16);
        yield* writeAsset("favicon-32x32.png", png32);
        yield* writeAsset(
          "favicon.ico",
          buildIco([
            { png: png16, size: 16 },
            { png: png32, size: 32 },
          ]),
        );
        yield* writeAsset("apple-touch-icon.png", appleTouch);
        yield* writeAsset("icon-192.png", icon192);
        yield* writeAsset("icon-512.png", icon512);
        yield* writeAsset("icon-maskable-512.png", iconMaskable512);
        yield* writeAsset("images/og-default.png", ogDefault);
        yield* writeAsset("images/logo.png", icon512);
      }),
    (browser) => Effect.promise(() => browser.close()),
  );
});

const result = await Effect.runPromise(program.pipe(Effect.either));
if (Either.isLeft(result)) {
  process.stderr.write(`${formatError(result.left)}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Generated site identity assets.\n");
}
