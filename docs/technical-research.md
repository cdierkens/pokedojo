# Technical Research

## Data Scraping

*   **Goal:** Legally scrape data from sources like LimitlessTCG, official tournament sites, etc.
*   **Questions:**
    *   What are the terms of service for these sites?
    *   Do they offer APIs?
    *   What are the best practices for ethical scraping?

## Platform Technology

### TCG Simulators: Build vs. Leverage

Research into existing tools reveals a spectrum of simulator technology:

*   **Sandbox Simulators (e.g., tcgmasters.net):** Focus on manual interaction. Players move cards and track damage themselves. Easier to build, but provides no rule enforcement.
*   **Automated Simulators (e.g., TCG Live, TCG ONE, RyuuPlay):** Codify the game rules. The engine understands card effects and prevents illegal plays. Much higher development cost, but superior for structured learning and AI integration.

#### Potential Open-Source Baselines:
*   **RyuuPlay (ryuup/ryuu-play):** Modern TypeScript/Angular monorepo. Fully open-source logic engine and web client. **Primary candidate for Phase 2 implementation.**
*   **TCG ONE (axpendix/tcgone-engine-contrib):** Open-source implementations of thousands of card effects. Invaluable for studying how to codify complex Pokémon TCG interactions.
*   **TCGdex (tcgdex.dev):** Comprehensive API for card data and images. Eliminates the need for basic card scraping.

## TCG Live Battle Log

*   **Idea:** Create a tool to parse and analyze the TCG Live battle log.
*   **Potential:** Could be a great way to drive traffic and provide value to players.
