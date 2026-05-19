import { Command } from 'commander';
import { parseJustinBasilHtml } from './parser.js';
import { Crawler } from './crawler.js';
import * as path from 'path';

const program = new Command();

program
  .name('pokedojo-ingest')
  .description('Scrape and ingest content for PokeDojo')
  .version('0.0.0');

program
  .command('fetch')
  .description('Fetch and parse a single URL')
  .argument('<url>', 'URL to fetch')
  .action(async (url: string) => {
    console.log(`Fetching ${url}...`);
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.statusText}`);
      }
      const html = await response.text();
      const result = parseJustinBasilHtml(html, url);
      
      console.log(`Success! Page title: ${result.title}`);
      console.log('\n--- MARKDOWN START ---\n');
      console.log(result.markdown);
      console.log('\n--- MARKDOWN END ---\n');
    } catch (error) {
      console.error(`Error fetching URL: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

program
  .command('scrape')
  .description('Recursively scrape the entire site')
  .option('-s, --start <url>', 'Start URL', 'https://www.justinbasil.com/')
  .option('-d, --delay <ms>', 'Delay between requests in ms', '500')
  .option('-o, --output <dir>', 'Output directory', './data')
  .action(async (options) => {
    const startUrl = options.start;
    const urlObj = new URL(startUrl);
    
    const crawler = new Crawler({
      startUrl: startUrl,
      baseDomain: urlObj.hostname,
      outputDir: path.resolve(options.output),
      delayMs: parseInt(options.delay),
    });

    console.log(`Starting crawl from ${startUrl}...`);
    await crawler.run();
  });

program.parse();
