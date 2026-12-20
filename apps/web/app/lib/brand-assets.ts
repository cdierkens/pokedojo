import { Data, Effect } from "effect";

export const BRAND_NAVY = "#001228";
export const BRAND_YELLOW = "#FFCB05";

const OG_TILE_SIZE = 180;
const OG_TILE_X = 96;
const OG_TILE_Y = 225;
const OG_GLYPH_BOX = 160;
const OG_TEMPLATE_PLACEHOLDER = "<!-- {{ICON}} -->";

export class SourceFormatError extends Data.TaggedError("SourceFormatError")<{
  readonly path: string;
  readonly reason: string;
}> {}

export const extractGlyphMarkup = (
  sourceSvg: string,
  path: string,
): Effect.Effect<string, SourceFormatError> => {
  const match = /^\s*<svg\b[^>]*>([\s\S]*)<\/svg>\s*$/.exec(sourceSvg);
  if (!match) {
    return Effect.fail(
      new SourceFormatError({ path, reason: "expected a single <svg>...</svg> document" }),
    );
  }
  const glyphMarkup = match[1].trim();
  if (!glyphMarkup) {
    return Effect.fail(new SourceFormatError({ path, reason: "glyph markup is empty" }));
  }
  return Effect.succeed(glyphMarkup);
};

export const buildOgSvg = (
  templateSvg: string,
  glyphMarkup: string,
  path: string,
): Effect.Effect<string, SourceFormatError> => {
  if (!templateSvg.includes(OG_TEMPLATE_PLACEHOLDER)) {
    return Effect.fail(
      new SourceFormatError({ path, reason: `missing ${OG_TEMPLATE_PLACEHOLDER} placeholder` }),
    );
  }
  if (!glyphMarkup.trim()) {
    return Effect.fail(new SourceFormatError({ path, reason: "glyph markup is empty" }));
  }
  const tileOffset = (OG_TILE_SIZE - OG_GLYPH_BOX) / 2;
  const iconMarkup = `<g transform="translate(${OG_TILE_X} ${OG_TILE_Y})">
    <rect width="${OG_TILE_SIZE}" height="${OG_TILE_SIZE}" rx="40" fill="${BRAND_YELLOW}" />
    <g transform="translate(${tileOffset} ${tileOffset}) scale(${OG_GLYPH_BOX / 24})">${glyphMarkup}</g>
  </g>`;
  return Effect.succeed(templateSvg.replace(OG_TEMPLATE_PLACEHOLDER, iconMarkup));
};
