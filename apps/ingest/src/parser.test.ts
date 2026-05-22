import { describe, expect, it } from 'vitest';

import { parseJustinBasilHtml } from './parser.js';

describe('JustinBasil HTML Parser', () => {
  it('should extract title and basic content from sample HTML', () => {
    const html = `
      <html>
        <head><title>Introduction — JustInBasil's Pokémon TCG Resources</title></head>
        <body>
          <section class="Main-content">
            <h1>Introduction</h1>
            <p>Welcome to the guide. Check out [this link](https://example.com).</p>
            <ul>
              <li>Item 1</li>
              <li>Item 2</li>
            </ul>
          </section>
        </body>
      </html>
    `;
    const url = 'https://www.justinbasil.com/guide/introduction';
    const result = parseJustinBasilHtml(html, url);

    expect(result.title).toBe('Introduction');
    expect(result.sourceUrl).toBe(url);
    expect(result.markdown).toContain('---');
    expect(result.markdown).toContain('title: "Introduction"');
    expect(result.markdown).toContain('# Introduction');
    expect(result.markdown).toContain('Welcome to the guide.');
    expect(result.markdown).toContain('* Item 1');
  });

  it('should handle images and formatting', () => {
    const html = `
      <section class="Main-content">
        <p><strong>Bold Text</strong> and <em>Italic Text</em></p>
        <img src="//example.com/image.png" alt="Test Image">
      </section>
    `;
    const result = parseJustinBasilHtml(html, 'https://example.com');
    expect(result.markdown).toContain('**Bold Text**');
    expect(result.markdown).toContain('*Italic Text*');
    expect(result.markdown).toContain('![Test Image](https://example.com/image.png)');
  });
});
