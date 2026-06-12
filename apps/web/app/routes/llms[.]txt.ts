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
- [Academy](https://pokedojo.pro/academy): Structured guides for learning competitive play, deckbuilding, and meta analysis
- [Glossary](https://pokedojo.pro/academy/glossary): Comprehensive Pokémon TCG terminology reference
- [Newsletter](https://pokedojo.pro/newsletter): Weekly competitive meta updates and strategy tips

## Training (The Lab)

- [Dojo](https://pokedojo.pro/dojo): Belt-based progression system with katas for structured training
- [Gyms](https://pokedojo.pro/gyms): Interactive decision-point scenarios from real tournament situations

## Tools

- [Toolbelt](https://pokedojo.pro/toolbelt): Deck analysis and validation tools
- [Deck Check](https://pokedojo.pro/toolbelt/deck-check): Validate deck legality and format compliance
- [Deck Audit](https://pokedojo.pro/toolbelt/deck-audit): Analyze deck composition and strategy

## Resources

- [Sitemap](https://pokedojo.pro/sitemap.xml): Full URL listing
- [RSS Feed](https://pokedojo.pro/feed.xml): Latest articles feed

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
