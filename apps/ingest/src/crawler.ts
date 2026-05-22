import * as cheerio from 'cheerio';
import * as fs from 'fs/promises';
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
      console.log(`Scraping: ${url} ...`);

      try {
        const response = await fetch(url);
        if (!response.ok) {
          console.error(`Failed to fetch ${url}: ${response.statusText}`);
          continue;
        }

        const html = await response.text();
        const result = parseJustinBasilHtml(html, url);

        // Save to file
        await this.saveFile(url, result.markdown);

        // Find more links
        this.discoverLinks(html, url);

        // Respectful delay
        if (this.queue.length > 0) {
          await new Promise(resolve => setTimeout(resolve, this.options.delayMs));
        }
      } catch (error) {
        console.error(`Error processing ${url}:`, error);
      }
    }

    console.log('Crawling complete!');
  }

  private discoverLinks(html: string, currentUrl: string) {
    const $ = cheerio.load(html);
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (!href) return;

      try {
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
      } catch (_e) {
        // Ignore invalid URLs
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
    console.log(`Saved: ${filePath}`);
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
