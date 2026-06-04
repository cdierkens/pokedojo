/**
 * llms.txt — Machine-readable site overview following llmstxt.org spec.
 * Helps AI systems understand PokeDojo's content structure and purpose.
 *
 * UPDATE THIS when adding/removing major content sections (nav-level changes).
 * Individual pages are auto-discovered via sitemap.xml — this is the curated overview layer.
 */

export function loader() {
  const content = `# PokeDojo

> Pokémon TCG training platform for competitive players. Strategy guides, glossary, deck analysis, and interactive training scenarios.

## Content Sections

- [Articles](https://pokedojo.pro/articles): Strategy guides, meta analysis, and competitive Pokémon TCG content
- [Glossary](https://pokedojo.pro/glossary): Comprehensive Pokémon TCG terminology reference
- [Newsletter](https://pokedojo.pro/newsletter): Weekly competitive meta updates and strategy tips

## Training (The Lab)

- [Jump Start](https://pokedojo.pro/jump-start): Interactive onboarding scenarios for new competitive players
- [Scenarios](https://pokedojo.pro/scenarios): Decision-point training exercises from real tournament situations

## Resources

- [Sitemap](https://pokedojo.pro/sitemap.xml): Full URL listing
- [RSS Feed](https://pokedojo.pro/rss.xml): Latest articles feed

## About

PokeDojo helps Pokémon TCG players improve through structured training content. Our focus areas:
- Competitive deck strategy and matchup analysis
- Turn-by-turn decision training from real tournament games
- Meta-game analysis and tier lists
- Terminology and rules clarification for newer players
`;

  return new Response(content, {
    headers: {
      "Cache-Control": "public, max-age=86400",
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
