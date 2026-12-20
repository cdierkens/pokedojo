import { Effect, Either } from "effect";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { buildOgSvg, extractGlyphMarkup } from "./brand-assets";
import { DEFAULT_OG_IMAGE } from "./meta";
import { siteLinks } from "./site-links";
import { articleJsonLd, organizationJsonLd } from "./structured-data";

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../public");

interface DecodedPng {
  colorType: number;
  height: number;
  pixel: (x: number, y: number) => { a: number; b: number; g: number; r: number };
  width: number;
}

interface PngChunk {
  data: Buffer;
  type: string;
}

function expectOpaqueFullBleedPng(png: DecodedPng) {
  expect(png.pixel(0, 0)).toMatchObject({ a: 255, b: 5, g: 203, r: 255 });
  expect(png.pixel(png.width - 1, png.height - 1)).toMatchObject({ a: 255, b: 5, g: 203, r: 255 });
  let yellowPixels = 0;
  let darkPixels = 0;
  let nonOpaquePixels = 0;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const pixel = png.pixel(x, y);
      if (pixel.a !== 255) nonOpaquePixels += 1;
      if (isBrandYellow(pixel)) yellowPixels += 1;
      if (pixel.r < 80 && pixel.g < 80 && pixel.b < 100) darkPixels += 1;
    }
  }
  expect(nonOpaquePixels).toBe(0);
  expect(yellowPixels).toBeGreaterThan(0);
  expect(darkPixels).toBeGreaterThan(0);
}

function expectRoundedTilePng(png: DecodedPng) {
  expect(png.pixel(0, 0).a).toBeLessThan(64);
  expect(png.pixel(png.width - 1, png.height - 1).a).toBeLessThan(64);
  let yellowPixels = 0;
  let darkPixels = 0;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const pixel = png.pixel(x, y);
      if (pixel.a < 200) continue;
      if (isBrandYellow(pixel)) {
        yellowPixels += 1;
      }
      if (pixel.r < 80 && pixel.g < 80 && pixel.b < 100) darkPixels += 1;
    }
  }
  expect(yellowPixels).toBeGreaterThan(0);
  expect(darkPixels).toBeGreaterThan(0);
}

function isBrandYellow(pixel: { b: number; g: number; r: number }): boolean {
  return Math.abs(pixel.r - 255) <= 12 && Math.abs(pixel.g - 203) <= 12 && Math.abs(pixel.b - 5) <= 12;
}

function paethPredictor(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return upLeft;
}

function readIcoPngs(buffer: Buffer): { png: Buffer; size: number }[] {
  expect(buffer.readUInt16LE(0)).toBe(0);
  expect(buffer.readUInt16LE(2)).toBe(1);
  const count = buffer.readUInt16LE(4);
  const entries: { png: Buffer; size: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const size = buffer.readUInt8(entry) === 0 ? 256 : buffer.readUInt8(entry);
    const byteLength = buffer.readUInt32LE(entry + 8);
    const imageOffset = buffer.readUInt32LE(entry + 12);
    entries.push({ png: buffer.subarray(imageOffset, imageOffset + byteLength), size });
  }
  return entries;
}

function readPng(buffer: Buffer): DecodedPng {
  expect(buffer.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer.readUInt8(24);
  const colorType = buffer.readUInt8(25);
  expect(bitDepth).toBe(8);
  expect([2, 6]).toContain(colorType);
  const channels = colorType === 6 ? 4 : 3;
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    chunks.push({ data: buffer.subarray(offset + 8, offset + 8 + length), type });
    offset += 12 + length;
  }
  const idat = chunks.filter((chunk) => chunk.type === "IDAT").map((chunk) => chunk.data);
  const raw = inflateSync(Buffer.concat(idat));
  const rowBytes = width * channels;
  const pixels = Buffer.alloc(rowBytes * height);
  let rawOffset = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw.readUInt8(rawOffset);
    rawOffset += 1;
    const rowStart = y * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const byte = raw.readUInt8(rawOffset + x);
      const left = x >= channels ? pixels.readUInt8(rowStart + x - channels) : 0;
      const up = y > 0 ? pixels.readUInt8(rowStart - rowBytes + x) : 0;
      const upLeft = y > 0 && x >= channels ? pixels.readUInt8(rowStart - rowBytes + x - channels) : 0;
      let value: number;
      if (filter === 0) value = byte;
      else if (filter === 1) value = byte + left;
      else if (filter === 2) value = byte + up;
      else if (filter === 3) value = byte + Math.floor((left + up) / 2);
      else value = byte + paethPredictor(left, up, upLeft);
      pixels.writeUInt8(value & 0xff, rowStart + x);
    }
    rawOffset += rowBytes;
  }

  const pixel = (x: number, y: number) => {
    const index = (y * width + x) * channels;
    return {
      a: channels === 4 ? pixels.readUInt8(index + 3) : 255,
      b: pixels.readUInt8(index + 2),
      g: pixels.readUInt8(index + 1),
      r: pixels.readUInt8(index),
    };
  };

  return { colorType, height, pixel, width };
}

describe("site identity assets", () => {
  it("links the favicon assets from root and serves the files", () => {
    const result = siteLinks();
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ href: "/favicon.svg", rel: "icon" }),
        expect.objectContaining({ href: "/favicon-32x32.png", rel: "icon", sizes: "32x32" }),
        expect.objectContaining({ href: "/favicon-16x16.png", rel: "icon", sizes: "16x16" }),
        expect.objectContaining({ href: "/favicon.ico", rel: "icon" }),
        expect.objectContaining({ href: "/apple-touch-icon.png", rel: "apple-touch-icon", sizes: "180x180" }),
        expect.objectContaining({ href: "/site.webmanifest", rel: "manifest" }),
        expect.objectContaining({ href: "/feed.xml", rel: "alternate" }),
      ]),
    );
    for (const href of [
      "/favicon.svg",
      "/favicon-32x32.png",
      "/favicon-16x16.png",
      "/favicon.ico",
      "/apple-touch-icon.png",
      "/site.webmanifest",
    ]) {
      expect(existsSync(join(PUBLIC_DIR, href.slice(1)))).toBe(true);
    }
  });

  it("generates opaque full-bleed app icons", () => {
    const icons = [
      { height: 180, name: "apple-touch-icon.png", width: 180 },
      { height: 192, name: "icon-192.png", width: 192 },
      { height: 512, name: "icon-512.png", width: 512 },
    ];
    for (const icon of icons) {
      const png = readPng(readFileSync(join(PUBLIC_DIR, icon.name)));
      expect(png.width).toBe(icon.width);
      expect(png.height).toBe(icon.height);
      expectOpaqueFullBleedPng(png);
    }
  }, 30_000);

  it("keeps maskable icon glyph pixels inside the central safe circle", () => {
    const png = readPng(readFileSync(join(PUBLIC_DIR, "icon-maskable-512.png")));
    expect(png.width).toBe(512);
    expect(png.height).toBe(512);
    expect(png.colorType).toBe(2);
    let nonBackgroundPixels = 0;
    let nonOpaquePixels = 0;
    let maxDistance = 0;
    for (let y = 0; y < png.height; y += 1) {
      for (let x = 0; x < png.width; x += 1) {
        const pixel = png.pixel(x, y);
        if (pixel.a !== 255) nonOpaquePixels += 1;
        if (isBrandYellow(pixel)) continue;
        nonBackgroundPixels += 1;
        const distance = Math.hypot(x + 0.5 - 256, y + 0.5 - 256);
        maxDistance = Math.max(maxDistance, distance);
      }
    }
    expect(nonOpaquePixels).toBe(0);
    expect(nonBackgroundPixels).toBeGreaterThan(0);
    expect(maxDistance).toBeLessThanOrEqual(204.8);
  }, 30_000);

  it("serves an icons-only web manifest whose icon paths exist", () => {
    const expected = {
      background_color: "#001228",
      icons: [
        { purpose: "any", sizes: "192x192", src: "/icon-192.png", type: "image/png" },
        { purpose: "any", sizes: "512x512", src: "/icon-512.png", type: "image/png" },
        { purpose: "maskable", sizes: "512x512", src: "/icon-maskable-512.png", type: "image/png" },
      ],
      name: "PokeDojo",
      short_name: "PokeDojo",
      theme_color: "#001228",
    };
    const manifest = JSON.parse(readFileSync(join(PUBLIC_DIR, "site.webmanifest"), "utf8"));
    expect(manifest).toEqual(expected);
    for (const icon of expected.icons) {
      expect(existsSync(join(PUBLIC_DIR, icon.src.slice(1)))).toBe(true);
    }
  });

  it("serves a committed OG template with placeholder and copy", () => {
    const template = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../brand/og-card.template.svg"),
      "utf8",
    );
    expect(template).toContain("<!-- {{ICON}} -->");
    const document = new DOMParser().parseFromString(template, "image/svg+xml");
    expect(document.querySelector("parsererror")).toBeNull();
    expect(document.documentElement.getAttribute("width")).toBe("1200");
    expect(document.documentElement.getAttribute("height")).toBe("630");
    expect(document.documentElement.textContent).toContain("PokeDojo");
    expect(document.documentElement.textContent).toContain("Master Every Matchup.");
  });

  it("generates a 512px logo matching icon-512 and opaque full-bleed background", () => {
    const logoBuffer = readFileSync(join(PUBLIC_DIR, "images/logo.png"));
    const iconBuffer = readFileSync(join(PUBLIC_DIR, "icon-512.png"));
    expect(Buffer.compare(logoBuffer, iconBuffer)).toBe(0);
    const png = readPng(logoBuffer);
    expect(png.width).toBe(512);
    expect(png.height).toBe(512);
    expectOpaqueFullBleedPng(png);
  }, 30_000);

  it("generates the 1200x630 OG card with navy background, yellow tile, and copy", () => {
    const png = readPng(readFileSync(join(PUBLIC_DIR, "images/og-default.png")));
    expect(png.width).toBe(1200);
    expect(png.height).toBe(630);
    expect(png.colorType).toBe(2);
    expect(png.pixel(0, 0)).toMatchObject({ a: 255, b: 40, g: 18, r: 0 });
    expect(png.pixel(1199, 629)).toMatchObject({ a: 255, b: 40, g: 18, r: 0 });
    let tileYellowPixels = 0;
    let wordmarkYellowPixels = 0;
    let taglineLightPixels = 0;
    for (let y = 0; y < png.height; y += 1) {
      for (let x = 0; x < png.width; x += 1) {
        const pixel = png.pixel(x, y);
        if (x >= 96 && x < 276 && y >= 225 && y < 405 && isBrandYellow(pixel)) tileYellowPixels += 1;
        if (x >= 320 && x < 1000 && y >= 210 && y < 330 && isBrandYellow(pixel)) wordmarkYellowPixels += 1;
        if (x >= 320 && x < 900 && y >= 340 && y < 390 && pixel.r > 200 && pixel.g > 200 && pixel.b > 200) {
          taglineLightPixels += 1;
        }
      }
    }
    expect(tileYellowPixels).toBeGreaterThan(100);
    expect(wordmarkYellowPixels).toBeGreaterThan(100);
    expect(taglineLightPixels).toBeGreaterThan(100);
  });

  it("rejects malformed glyph source and missing OG placeholder", async () => {
    const missingClose = await Effect.runPromise(
      Effect.either(extractGlyphMarkup("<svg><g /></svg", "/tmp/trophy.svg")),
    );
    expect(Either.isLeft(missingClose)).toBe(true);
    if (Either.isLeft(missingClose)) {
      expect(missingClose.left._tag).toBe("SourceFormatError");
    }

    const emptyGlyph = await Effect.runPromise(
      Effect.either(extractGlyphMarkup("<svg>   </svg>", "/tmp/trophy.svg")),
    );
    expect(Either.isLeft(emptyGlyph)).toBe(true);

    const validGlyph = await Effect.runPromise(
      Effect.either(extractGlyphMarkup("<svg>\n  <g />\n</svg>", "/tmp/trophy.svg")),
    );
    expect(Either.isRight(validGlyph)).toBe(true);
    if (Either.isRight(validGlyph)) {
      expect(validGlyph.right).toBe("<g />");
    }

    const missingPlaceholder = await Effect.runPromise(
      Effect.either(buildOgSvg("<svg width=\"1200\"></svg>", "<g />", "/tmp/og.svg")),
    );
    expect(Either.isLeft(missingPlaceholder)).toBe(true);

    const validTemplate = await Effect.runPromise(
      Effect.either(buildOgSvg("<svg><!-- {{ICON}} --></svg>", "<g />", "/tmp/og.svg")),
    );
    expect(Either.isRight(validTemplate)).toBe(true);
    if (Either.isRight(validTemplate)) {
      expect(validTemplate.right).toContain("<rect");
    }
  });

  it("leaves existing assets untouched when generation fails before rendering", () => {
    const faviconPath = join(PUBLIC_DIR, "favicon.svg");
    const manifestPath = join(PUBLIC_DIR, "site.webmanifest");
    const oldTime = new Date("2000-01-01T00:00:00Z");
    utimesSync(faviconPath, oldTime, oldTime);
    utimesSync(manifestPath, oldTime, oldTime);

    const result = spawnSync(process.execPath, ["scripts/generate-brand-assets.mts"], {
      cwd: join(dirname(fileURLToPath(import.meta.url)), "../.."),
      encoding: "utf8",
      env: {
        ...process.env,
        PLAYWRIGHT_BROWSERS_PATH: join(PUBLIC_DIR, ".missing-browsers"),
      },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("pnpm --filter web exec playwright install chromium");
    expect(statSync(faviconPath).mtimeMs).toBe(oldTime.getTime());
    expect(statSync(manifestPath).mtimeMs).toBe(oldTime.getTime());
  });

  it("resolves every image URL emitted by meta and structured data", () => {
    expect(DEFAULT_OG_IMAGE).toBe("https://pokedojo.pro/images/og-default.png");
    const organizationLogo = organizationJsonLd().logo.url;
    const articleLogo = articleJsonLd({
      description: "Test",
      publishedAt: "2026-12-20",
      title: "Test",
      url: "https://pokedojo.pro/articles/test",
    }).publisher.logo.url;
    const expected = [
      { path: "images/og-default.png", url: DEFAULT_OG_IMAGE },
      { path: "images/logo.png", url: organizationLogo },
      { path: "images/logo.png", url: articleLogo },
    ];
    for (const entry of expected) {
      expect(entry.url).toBe(`https://pokedojo.pro/${entry.path}`);
      expect(existsSync(join(PUBLIC_DIR, entry.path))).toBe(true);
    }
  });

  it("generates 16px and 32px rounded-tile favicon PNGs", () => {
    for (const size of [16, 32]) {
      const png = readPng(readFileSync(join(PUBLIC_DIR, `favicon-${size}x${size}.png`)));
      expect(png.width).toBe(size);
      expect(png.height).toBe(size);
      expectRoundedTilePng(png);
    }
  });

  it("embeds 16px and 32px rounded-tile PNGs in favicon.ico", () => {
    const entries = readIcoPngs(readFileSync(join(PUBLIC_DIR, "favicon.ico")));
    expect(entries.map((entry) => entry.size).toSorted((a, b) => a - b)).toEqual([16, 32]);
    for (const entry of entries) {
      const png = readPng(entry.png);
      expect(png.width).toBe(entry.size);
      expect(png.height).toBe(entry.size);
      expectRoundedTilePng(png);
    }
  });

  it("serves a parsed rounded-tile favicon.svg with brand colors", () => {
    const svg = readFileSync(join(PUBLIC_DIR, "favicon.svg"), "utf8");
    expect(svg).toContain("#FFCB05");
    expect(svg).toContain("#001228");
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(document.querySelector("parsererror")).toBeNull();
    const root = document.documentElement;
    expect(root.tagName).toBe("svg");
    expect(root.getAttribute("viewBox")).toBe("0 0 512 512");
    expect(root.querySelector("rect")?.getAttribute("fill")).toBe("#FFCB05");
  });
});
