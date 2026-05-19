import * as fs from 'fs/promises';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { parseJustinBasilHtml } from './parser.js';

export interface CrawlerOptions {
  startUrl: string;
  baseDomain: string;
  outputDir: string;
  delayMs: number;
}

export class Crawler {
  private visited = new Set<string>();
  private queue: string[] = [];
  private options: CrawlerOptions;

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
      } catch (e) {
        // Ignore invalid URLs
      }
    });
  }

  private shouldFollow(url: string): boolean {
    // Avoid binary files or store links that might be problematic
    const extensions = ['.png', '.jpg', '.jpeg', '.pdf', '.zip'];
    if (extensions.some(ext => url.toLowerCase().endsWith(ext))) return false;
    
    // Skip some known dynamic or external-facing paths if needed
    if (url.includes('/cart') || url.includes('/account')) return false;

    return true;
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
}
