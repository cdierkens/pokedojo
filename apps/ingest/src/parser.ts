import * as cheerio from 'cheerio';

export interface ScrapedPage {
  title: string;
  sourceUrl: string;
  markdown: string;
}

export function parseJustinBasilHtml(html: string, url: string): ScrapedPage {
  const $ = cheerio.load(html);
  
  // Extract Title (cleaning up the site suffix)
  let title = $('title').text().replace(" — JustInBasil's Pokémon TCG Resources", "").trim();
  
  // Find Main Content
  const mainContent = $('.Main-content');
  
  // If we can't find .Main-content, fallback to body but it might be messy
  const root = mainContent.length > 0 ? mainContent : $('body');
  
  // Extract and format markdown
  let markdown = '';
  
  // We'll iterate through all children of the root and convert them
  // Squarespace uses a lot of nested divs, so we want to find actual content tags
  root.find('h1, h2, h3, h4, h5, h6, p, ul, ol, img, hr').each((_, el) => {
    const $el = $(el);
    const tagName = el.tagName.toLowerCase();
    
    // Skip if nested inside another content tag we already process (to avoid duplicates)
    if ($el.parents('p, h1, h2, h3, h4, h5, h6, li').length > 0) {
      return;
    }

    switch (tagName) {
      case 'h1':
        markdown += `# ${$el.text().trim()}\n\n`;
        break;
      case 'h2':
        markdown += `## ${$el.text().trim()}\n\n`;
        break;
      case 'h3':
        markdown += `### ${$el.text().trim()}\n\n`;
        break;
      case 'h4':
        markdown += `#### ${$el.text().trim()}\n\n`;
        break;
      case 'p':
        const text = formatText($el, $);
        if (text) markdown += `${text}\n\n`;
        break;
      case 'ul':
        $el.children('li').each((_, li) => {
          markdown += `* ${formatText($(li), $)}\n`;
        });
        markdown += '\n';
        break;
      case 'ol':
        $el.children('li').each((i, li) => {
          markdown += `${i + 1}. ${formatText($(li), $)}\n`;
        });
        markdown += '\n';
        break;
      case 'img':
        const src = $el.attr('src') || $el.attr('data-src');
        const alt = $el.attr('alt') || 'image';
        if (src) {
          // Normalize Squarespace images if needed
          const fullSrc = src.startsWith('//') ? `https:${src}` : src;
          markdown += `![${alt}](${fullSrc})\n\n`;
        }
        break;
      case 'hr':
        markdown += `---\n\n`;
        break;
    }
  });

  const frontmatter = `---
title: "${title.replace(/"/g, '\\"')}"
source_url: "${url}"
---

`;

  return {
    title,
    sourceUrl: url,
    markdown: frontmatter + markdown.trim(),
  };
}

function formatText($el: cheerio.Cheerio<cheerio.Element>, $: cheerio.CheerioAPI): string {
  // Handle basic formatting inside tags: a, strong, em
  let html = $el.html() || '';
  
  // Replace links
  const $temp = cheerio.load(html);
  $temp('a').each((_, a) => {
    const $a = $temp(a);
    const href = $a.attr('href');
    const text = $a.text();
    if (href) {
      $a.replaceWith(`[${text}](${href})`);
    }
  });

  $temp('strong, b').each((_, s) => {
    const $s = $temp(s);
    $s.replaceWith(`**${$s.text()}**`);
  });

  $temp('em, i').each((_, e) => {
    const $e = $temp(e);
    $e.replaceWith(`*${$e.text()}*`);
  });

  return $temp.text().trim();
}
