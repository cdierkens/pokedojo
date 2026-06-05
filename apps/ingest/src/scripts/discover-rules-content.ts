/* eslint-disable no-console, no-restricted-syntax */
import { Effect } from "effect";
/**
 * Discovery script: downloads each rules document and examines structure.
 * Outputs a summary for designing extraction strategies.
 *
 * Usage:
 *   tsx src/scripts/discover-rules-content.ts
 *
 * Prerequisites:
 *   - Google Chrome installed
 *   - Browser context captured: pnpm context:capture pokemon
 */
import { writeFile } from "node:fs/promises";
import * as path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { BrowserScraper, BrowserScraperLive } from "../browser-scrape.js";

// Documents discovered from E2E run
const DOCUMENTS = [
  {
    category: "rulebook",
    slug: "cri_rulebook_en",
    title: "Pokémon TCG Rulebook",
    type: "pdf",
    url: "https://www.pokemon.com/static-assets/content-assets/cms2/pdf/trading-card-game/rulebook/cri_rulebook_en.pdf",
  },
  {
    category: "errata",
    slug: "tcg_errata",
    title: "TCG Errata",
    type: "pdf",
    url: "https://www.pokemon.com/static-assets/content-assets/cms2/pdf/trading-card-game/tcg_errata.pdf",
  },
  {
    category: "banned-list",
    slug: "pokemon-tcg-banned-card-list",
    title: "Pokémon TCG Banned Card List",
    type: "html",
    url: "https://www.pokemon.com/us/play-pokemon/about/pokemon-tcg-banned-card-list",
  },
  {
    category: "legality",
    slug: "pokemon-tcg-promo-card-legality-status",
    title: "Pokémon TCG Promo Card Legality Status",
    type: "html",
    url: "https://www.pokemon.com/us/play-pokemon/about/pokemon-tcg-promo-card-legality-status",
  },
  {
    category: "tournament-handbook",
    slug: "play-pokemon-tournament-rules-handbook-en",
    title: "Play! Pokémon Tournament Rules Handbook",
    type: "pdf",
    url: "https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-tournament-rules-handbook-en.pdf",
  },
  {
    category: "tournament-handbook",
    slug: "play-pokemon-penalty-guidelines-en",
    title: "Play! Pokémon Penalty Guidelines",
    type: "pdf",
    url: "https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-penalty-guidelines-en.pdf",
  },
  {
    category: "tournament-handbook",
    slug: "play-pokemon-tcg-tournament-handbook-en",
    title: "Pokémon TCG Tournament Handbook",
    type: "pdf",
    url: "https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-tcg-tournament-handbook-en.pdf",
  },
  {
    category: "tournament-handbook",
    slug: "tcg-alternative-play-handbook-en",
    title: "Pokémon TCG Alternative Play Handbook",
    type: "pdf",
    url: "https://www.pokemon.com/static-assets/content-assets/cms2/pdf/trading-card-game/tcg-alternative-play-handbook-en.pdf",
  },
] as const;

const OUTPUT_DIR = path.join(process.cwd(), "data", "rules-discovery");

async function extractPdfText(url: string): Promise<{ pageCount: number; sampleText: string; totalChars: number }> {
  // Fetch PDF as ArrayBuffer
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }
  const buffer = await response.arrayBuffer();

  // Extract text using pdfjs-dist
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
    sampleText: allText.slice(0, 2000),
    totalChars: allText.length,
  };
}

async function main() {
  console.log("\n=== Rules Document Discovery ===\n");

  // Get BrowserScraper for HTML pages
  const browserScraper = await Effect.runPromise(
    Effect.provide(
      Effect.map(BrowserScraper, (s) => s),
      BrowserScraperLive,
    ),
  );

  const { mkdirSync } = await import("node:fs");
  mkdirSync(OUTPUT_DIR, { recursive: true });

  const report: string[] = ["# Rules Document Discovery Report\n"];

  for (const doc of DOCUMENTS) {
    console.log(`\n📄 Processing: ${doc.title} (${doc.type})`);
    console.log(`   URL: ${doc.url}`);

    if (doc.type === "pdf") {
      const { pageCount, sampleText, totalChars } = await extractPdfText(doc.url);
      console.log(`   Pages: ${pageCount}, Total chars: ${totalChars}`);

      report.push(`## ${doc.title}`);
      report.push(`- **Type:** PDF`);
      report.push(`- **Category:** ${doc.category}`);
      report.push(`- **URL:** ${doc.url}`);
      report.push(`- **Pages:** ${pageCount}`);
      report.push(`- **Total chars:** ${totalChars.toLocaleString()}`);
      report.push(`\n### Sample (first 2000 chars):\n\`\`\`\n${sampleText}\n\`\`\`\n`);

      // Save full extracted text
      await writeFile(
        path.join(OUTPUT_DIR, `${doc.slug}.sample.txt`),
        sampleText,
      );
    } else {
      const { htmlLength, sampleHtml } = await scrapeHtml(browserScraper, doc.url);
      console.log(`   HTML length: ${htmlLength}`);

      report.push(`## ${doc.title}`);
      report.push(`- **Type:** HTML`);
      report.push(`- **Category:** ${doc.category}`);
      report.push(`- **URL:** ${doc.url}`);
      report.push(`- **HTML length:** ${htmlLength.toLocaleString()}`);
      report.push(`\n### Sample (first 3000 chars):\n\`\`\`html\n${sampleHtml}\n\`\`\`\n`);

      // Save HTML sample
      await writeFile(
        path.join(OUTPUT_DIR, `${doc.slug}.sample.html`),
        sampleHtml,
      );
    }
  }

  // Write report
  const reportPath = path.join(OUTPUT_DIR, "discovery-report.md");
  await writeFile(reportPath, report.join("\n"));
  console.log(`\n📝 Report saved to: ${reportPath}`);
  console.log("\n✅ Done\n");
}

async function scrapeHtml(browserScraper: BrowserScraper, url: string): Promise<{ htmlLength: number; sampleHtml: string }> {
  const result = await Effect.runPromise(
    Effect.provide(
      browserScraper.scrapeWithContext("pokemon", url),
      BrowserScraperLive,
    ),
  );

  return {
    htmlLength: result.html.length,
    sampleHtml: result.html.slice(0, 3000),
  };
}

main().catch((err) => {
  console.error("❌ Fatal error:", err);
  process.exit(1);
});
