import * as cheerio from 'cheerio';
import * as fs from 'fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import * as path from 'path';

import { parseJustinBasilHtml } from './parser.js';

export interface CrawlerOptions {
  baseDomain: string;
  delayMs: number;
  outputDir: string;
  startUrl: string;
}

export class Crawler {
  private options: CrawlerOptions;
  private queue: string[] = [];
  private visited = new Set<string>();

  constructor(options: CrawlerOptions) {
    this.options = options;
  }

  async run() {
    this.queue.push(this.options.startUrl);

    while (this.queue.length > 0) {
      const url = this.queue.shift()!;
      if (this.visited.has(url)) continue;

      this.visited.add(url);
      process.stdout.write(`Scraping: ${url} ...\n`);

      await fetch(url)
        .then(async (response) => {
          if (!response.ok) {
            process.stderr.write(`Failed to fetch ${url}: ${response.statusText}\n`);
            return;
          }

          const html = await response.text();
          const result = parseJustinBasilHtml(html, url);

          // Save to file
          await this.saveFile(url, result.markdown);

          // Find more links
          this.discoverLinks(html, url);

          // Respectful delay
          if (this.queue.length > 0) {
            await sleep(this.options.delayMs);
          }
        })
        .catch((error: unknown) => {
          process.stderr.write(`Error processing ${url}: ${String(error)}\n`);
        });
    }

    process.stdout.write('Crawling complete!\n');
  }

  private discoverLinks(html: string, currentUrl: string) {
    const $ = cheerio.load(html);
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (!href || !URL.canParse(href, currentUrl)) return;

      const absoluteUrl = new URL(href, currentUrl).href;
      const urlObj = new URL(absoluteUrl);

      // Only follow links on the same domain
      if (urlObj.hostname === this.options.baseDomain) {
        // Remove hash and trailing slash for consistency
        const cleanUrl = absoluteUrl.split('#')[0].replace(/\/$/, '');
        if (!this.visited.has(cleanUrl) && !this.queue.includes(cleanUrl)) {
          // Filter out some obvious non-content links if any
          if (this.shouldFollow(cleanUrl)) {
            this.queue.push(cleanUrl);
          }
        }
      }
    });
  }

  private async saveFile(url: string, content: string) {
    const urlObj = new URL(url);
    let pathname = urlObj.pathname;
    
    // Default to index for root or directories
    if (pathname === '/' || pathname === '') {
      pathname = '/index';
    }

    const filePath = path.join(this.options.outputDir, `${pathname}.md`);
    const dirPath = path.dirname(filePath);

    await fs.mkdir(dirPath, { recursive: true });
    await fs.writeFile(filePath, content, 'utf8');
    process.stdout.write(`Saved: ${filePath}\n`);
  }

  private shouldFollow(url: string): boolean {
    // Avoid binary files or store links that might be problematic
    const extensions = ['.png', '.jpg', '.jpeg', '.pdf', '.zip'];
    if (extensions.some(ext => url.toLowerCase().endsWith(ext))) return false;
    
    // Skip some known dynamic or external-facing paths if needed
    if (url.includes('/cart') || url.includes('/account')) return false;

    return true;
  }
}
