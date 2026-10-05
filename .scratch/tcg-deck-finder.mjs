#!/usr/bin/env node
/**
 * tcg-deck-finder.mjs — one-off TCGPlayer shopping optimizer.
 *
 * Deliberately NOT Effect-TS and deliberately NOT a `pnpm ops` subcommand. This
 * is a personal shopping tool, not platform code: it touches no PokeDojo data,
 * has no callers, and reads no config. `.scratch/` is outside every pnpm
 * workspace package and there is no root tsconfig, so `turbo lint` and
 * `turbo typecheck` do not reach it. Plain Node, zero dependencies:
 *
 *   node .scratch/tcg-deck-finder.mjs
 *   node .scratch/tcg-deck-finder.mjs --qty Bronzong=4
 *   node .scratch/tcg-deck-finder.mjs --percard=30 --verify
 *
 * Why this isn't "sort each card by price": TCGPlayer bills shipping ONCE PER
 * SELLER ORDER. For cheap singles ($0.10 cards) shipping dominates the price,
 * so the cheapest-card-per-store approach loses badly. The real problem is
 * set cover: minimize (sum of item prices) + (sum of one shipping charge per
 * store used). With N cards you never need more than N stores, so for small N
 * this is brute-forceable exactly.
 *
 * Stock moves fast: the single-store $8.20 plan this found on one run was sold
 * out by the next. Always pass --verify, and re-run immediately before buying.
 *
 * API notes (all learned the hard way; see the block below the imports):
 *   POST https://mp-search-api.tcgplayer.com/v1/product/{id}/listings?mpfev=5585
 *   1. NO auth needed. A browser-shaped User-Agent IS needed — a truncated UA
 *      gets 403 from the AWS ELB.
 *   2. size max is 50. size=60+ returns HTTP 400, which is easy to misread as
 *      "no results".
 *   3. The response nests results one level deeper than it looks:
 *      { errors: [], results: [ { totalResults, results: [ ...listings ] } ] }
 *      `results` is an ARRAY. A naive `.results.results` silently yields
 *      nothing, which looks identical to a legitimately empty result set.
 *   4. filters.range.quantity.gte is the big lever: it makes the server do the
 *      filtering so you rarely need more than one page.
 *   5. filters.term.sellerKey (or .sellerName) filters to one seller. Used by
 *      --verify to confirm a plan's stock before you commit money.
 *   6. Product-page URLs accept ?Quantity=N (verified) but NOT ?seller= — that
 *      param is silently ignored. Seller deep links use /sellers/{name}/{key}.
 */

// ---------------------------------------------------------------------------
// What you want to buy. productId is the number in
// https://www.tcgplayer.com/product/<productId>/...
// ---------------------------------------------------------------------------

const CARDS = [
  { label: "Elgyem",   productId: 642492, qty: 1, set: "BLK", num: "40" },
  { label: "Dunsparce",productId: 623547, qty: 3, set: "JTG", num: "120" },
  { label: "Bronzong", productId: 542813, qty: 2, set: "TEF", num: "69" },
  { label: "Bronzor",  productId: 542812, qty: 2, set: "TEF", num: "68" },
];

// Extra command-line overrides: --qty Label=Number
const QTY_OVERRIDES = Object.fromEntries(
  process.argv
    .filter((a) => a.startsWith("--qty="))
    .map((a) => a.slice(6).split("="))
    .map(([k, v]) => [k, Number(v)]),
);

const VERIFY = process.argv.includes("--verify");
const PER_CARD = Number((process.argv.find((a) => a.startsWith("--percard=")) ?? "").slice(10)) || 12;
const MAX_PAGES = 8; // 8 * 50 = 400 listings per card, plenty
const PAGE_SIZE = 50;

// Must be a full, realistic Chrome UA or the ELB returns 403.
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";

const API = "https://mp-search-api.tcgplayer.com/v1/product";
const money = (n) => "$" + n.toFixed(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const need = new Map();
for (const c of CARDS) {
  const label = c.label;
  const qty = QTY_OVERRIDES[label] ?? c.qty;
  if (!Number.isInteger(qty) || qty < 1) {
    console.error(`Invalid quantity for ${label}: ${qty}`);
    process.exit(1);
  }
  need.set(label, { ...c, qty });
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

async function post(productId, body) {
  const res = await fetch(`${API}/${productId}/listings?mpfev=5585`, {
    method: "POST",
    headers: {
      accept: "application/json, text/plain, */*",
      "accept-language": "en-US,en;q=0.9",
      "content-type": "application/json",
      origin: "https://www.tcgplayer.com",
      referer: `https://www.tcgplayer.com/product/${productId}`,
      "user-agent": UA,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status} for product ${productId}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

/** Fetches every eligible listing for one card, paging at the server-side max. */
async function fetchListings(card) {
  const out = [];
  let from = 0;
  let total = Infinity;

  for (let page = 0; page < MAX_PAGES && from < total; page++) {
    const body = {
      filters: {
        term: { sellerStatus: "Live", channelId: 0, language: ["English"] },
        // Server-side quantity filter: the single biggest reduction in payload.
        range: { quantity: { gte: card.qty } },
        exclude: { channelExclusion: 0 },
      },
      from,
      size: PAGE_SIZE, // > 50 is a 400
      sort: { field: "price+shipping", order: "asc" },
      context: { shippingCountry: "US" },
      aggregations: ["listingType"],
    };

    const json = await post(card.productId, body);
    // NOTE the double unwrap: `.results` is an array holding one envelope.
    const envelope = Array.isArray(json?.results) ? json.results[0] : json?.results;
    total = envelope?.totalResults ?? 0;
    const listings = envelope?.results ?? [];

    for (const l of listings) {
      if (l.language !== "English") continue;
      if (l.printing !== "Normal") continue; // reverse holos are separate productIds
      if (l.listingType !== "standard") continue;
      if (l.conditionId > 4) continue; // exclude Damaged
      if (l.quantity < card.qty) continue;
      out.push({
        card: card.label,
        condition: l.condition,
        seller: l.sellerName,
        sellerKey: l.sellerKey,
        sellerId: l.sellerId,
        sales: l.sellerSales,
        rating: l.sellerRating,
        programs: l.sellerPrograms ?? [],
        qty: Math.floor(l.quantity),
        price: l.price,
        ship: l.rankedShippingPrice ?? 0,
        listingId: Math.floor(l.listingId),
      });
    }

    from += PAGE_SIZE;
    if (listings.length === 0) break;
    await sleep(400);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Index + solve
// ---------------------------------------------------------------------------

/** seller -> card -> its cheapest qualifying listing for that card. */
function indexBySeller(rows) {
  const bySeller = new Map();
  for (const r of rows) {
    if (!bySeller.has(r.seller)) {
      bySeller.set(r.seller, { seller: r.seller, sellerKey: r.sellerKey, rating: r.rating, sales: r.sales, programs: r.programs, offers: new Map() });
    }
    const s = bySeller.get(r.seller);
    const prev = s.offers.get(r.card);
    if (!prev || r.price < prev.price || (r.price === prev.price && r.ship < prev.ship)) s.offers.set(r.card, r);
  }
  return bySeller;
}

/**
 * Cost of buying every card from the given set of stores. Each card is bought
 * from the cheapest store in the set that can fulfill it; shipping is charged
 * once per store, at that store's cheapest shipping among the lines used.
 */
function evaluate(names, bySeller, cards) {
  const stores = names.map((n) => bySeller.get(n));
  const lines = [];
  let items = 0;
  for (const card of cards) {
    const label = card.label;
    let best = null;
    for (const s of stores) {
      const o = s.offers.get(label);
      if (o && o.qty >= card.qty && (!best || o.price < best.price)) best = o;
    }
    if (!best) return null;
    items += best.price * card.qty;
    lines.push({ card, offer: best });
  }
  const used = [...new Set(lines.map((l) => l.offer.seller))];
  let ship = 0;
  for (const s of used) {
    ship += Math.min(...lines.filter((l) => l.offer.seller === s).map((l) => l.offer.ship));
  }
  return { items, ship, total: items + ship, lines, stores: used };
}

function solve(cards, bySeller, perCard = 12) {
  // Build the candidate pool as the UNION of each card's cheapest sellers.
  //
  // Do NOT rank all sellers by one global score and take the top N. That was
  // the original bug, and it failed two ways:
  //   1. It could exclude every seller for some card, so the search found no
  //      covering plan at all and the run bailed out.
  //   2. It missed the best plan: the ideal store is often only mid-pack on
  //      any single card while winning on the basket plus one shipping charge.
  // Taking the top-N *per card* guarantees every card is coverable (so a plan
  // always exists) while keeping the pool small enough to brute force.
  const pool = new Set();
  const qualified = (s, card) => {
    const o = s.offers.get(card.label);
    return o && o.qty >= card.qty ? o : null;
  };

  for (const card of cards) {
    const opts = [...bySeller.values()]
      .map((s) => ({ s, o: qualified(s, card) }))
      .filter((x) => x.o !== null)
      .sort((a, b) => a.o.price - b.o.price);
    for (const x of opts.slice(0, perCard)) pool.add(x.s.seller);
  }

  // Also admit the cheapest stores that can fill the ENTIRE basket on their
  // own: shipping can make one-store plans win even when no individual card
  // price ranks that store highly.
  const fullBasket = [...bySeller.values()]
    .filter((s) => cards.every((c) => qualified(s, c) !== null))
    .map((s) => ({
      s,
      cost: cards.reduce((acc, c) => acc + qualified(s, c).price * c.qty, 0) + Math.min(...cards.map((c) => qualified(s, c).ship)),
    }))
    .sort((a, b) => a.cost - b.cost);
  for (const x of fullBasket.slice(0, perCard)) pool.add(x.s.seller);

  const cands = [...pool];

  const seen = new Map();
  for (let size = 1; size <= cards.length; size++) {
    const idx = [];
    const rec = (start) => {
      if (idx.length === size) {
        const r = evaluate(idx.map((i) => cands[i]), bySeller, cards);
        if (r) {
          const key = r.stores.slice().sort().join("|") + "::" + r.lines.map((l) => l.offer.seller).join("|");
          if (!seen.has(key)) seen.set(key, r);
        }
        return;
      }
      for (let i = start; i < cands.length; i++) {
        idx.push(i);
        rec(i + 1);
        idx.pop();
      }
    };
    rec(0);
  }
  return [...seen.values()].sort((a, b) => a.total - b.total || a.stores.length - b.stores.length);
}

/** Re-asks the API about one seller only, to confirm the stock is really there. */
async function verifyPlan(plan) {
  console.log("\n=== VERIFY (re-querying each seller in isolation) ===");
  for (const seller of plan.stores) {
    for (const line of plan.lines.filter((l) => l.offer.seller === seller)) {
      const card = line.card;
      try {
        const json = await post(card.productId, {
          filters: {
            term: { sellerStatus: "Live", channelId: 0, language: ["English"], sellerKey: [line.offer.sellerKey] },
            range: { quantity: { gte: card.qty } },
            exclude: { channelExclusion: 0 },
          },
          from: 0,
          size: PAGE_SIZE,
          sort: { field: "price+shipping", order: "asc" },
          context: { shippingCountry: "US" },
        });
        const env = Array.isArray(json?.results) ? json.results[0] : json?.results;
        const hits = (env?.results ?? []).filter(
          (l) => l.printing === "Normal" && l.conditionId <= 4 && l.quantity >= card.qty,
        );
        const cheapest = hits.sort((a, b) => a.price - b.price)[0];
        console.log(
          `  ${card.label.padEnd(9)} @ ${seller.padEnd(20)} ${hits.length > 0 ? "OK" : "GONE"}` +
            (cheapest
              ? `  qty ${Math.floor(cheapest.quantity)} @ ${money(cheapest.price)} (planned ${money(line.offer.price)})`
              : ""),
        );
      } catch (e) {
        console.log(`  ${card.label} @ ${seller}: ERROR ${e.message.slice(0, 80)}`);
      }
      await sleep(400);
    }
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const productUrl = (c) =>
  `https://www.tcgplayer.com/product/${c.productId}?page=1&Language=English&Quantity=${c.qty}`;
const sellerUrl = (name, key) =>
  `https://www.tcgplayer.com/sellers/${name.replace(/[^A-Za-z0-9]/g, "-")}/${key}`;

function printPlan(plan, tag) {
  const orders = plan.stores.length;
  console.log(
    `${tag}  items ${money(plan.items)} + shipping ${money(plan.ship)} = ${money(plan.total)}  (${orders} order${orders > 1 ? "s" : ""})`,
  );
  for (const l of plan.lines) {
    const o = l.offer;
    console.log(
      `    ${l.card.label.padEnd(9)} x${l.card.qty}  ${money(o.price).padStart(6)} ea  ${o.condition.padEnd(15)} @ ${o.seller.padEnd(22)} stock ${String(o.qty).padStart(3)}  ship ${money(o.ship)}`,
    );
  }
  console.log("");
}

async function main() {
  const cards = [...need.values()];
  console.log("Fetching listings (English / Normal / non-damaged / qty-sufficient)...\n");

  const all = [];
  for (const card of cards) {
    const rows = await fetchListings(card);
    const sellers = new Set(rows.map((r) => r.seller));
    console.log(`  ${card.label.padEnd(9)} ${card.set} ${card.num}  need x${card.qty}  ->  ${rows.length} listings from ${sellers.size} sellers`);
    all.push(...rows);
    await sleep(600);
  }

  const bySeller = indexBySeller(all);
  const plans = solve(cards, bySeller, PER_CARD);

  if (plans.length === 0) {
    console.error("\nNo combination of stores can cover these cards. Loosen quantities or conditions.");
    process.exit(1);
  }

  const best = plans[0];
  console.log(`\nunique covering plans evaluated: ${plans.length}\n`);

  console.log("=== BEST OVERALL ===");
  printPlan(best, "#1");

  const singles = plans.filter((p) => p.stores.length === 1 && p.stores[0] !== best.stores[0]);
  if (singles.length) {
    console.log("=== OTHER SINGLE-ORDER OPTIONS (one shipment) ===");
    singles.slice(0, 4).forEach((p, i) => printPlan(p, `#${i + 1}`));
  }

  const backup = plans.filter((p) => p.stores.length === 2 && !p.stores.some((s) => best.stores.includes(s)));
  if (backup.length) {
    console.log("=== BEST 2-ORDER FALLBACK (different sellers) ===");
    backup.slice(0, 2).forEach((p, i) => printPlan(p, `#${i + 1}`));
  }

  // What the naive "cheapest price per card" approach would have cost.
  let nItems = 0;
  let nShip = 0;
  for (const card of cards) {
    let cheapest = null;
    for (const s of bySeller.values()) {
      const o = s.offers.get(card.label);
      if (o && o.qty >= card.qty && (!cheapest || o.price < cheapest.price)) cheapest = o;
    }
    if (cheapest) {
      nItems += cheapest.price * card.qty;
      nShip += cheapest.ship;
    }
  }
  console.log("=== NAIVE (cheapest price per card, no bundling) ===");
  console.log(`  ${money(nItems + nShip)}  (items ${money(nItems)} + shipping ${money(nShip)})`);
  console.log(`  bundling saves ${money(nItems + nShip - best.total)}\n`);

  console.log("=== LINKS ===");
  const keys = new Map();
  for (const l of best.lines) keys.set(l.offer.seller, l.offer.sellerKey);
  for (const seller of best.stores) {
    console.log(`\n  Seller: ${seller}`);
    console.log(`    ${sellerUrl(seller, keys.get(seller))}`);
  }
  console.log("");
  for (const card of cards) {
    const line = best.lines.find((l) => l.card.label === card.label);
    console.log(`  ${card.label} (${card.set} ${card.num}) x${card.qty}  @ ${line.offer.seller}  ${money(line.offer.price)} ea`);
    console.log(`    ${productUrl(card)}`);
  }
  console.log("\n  Note: ?Quantity= on the product page IS honoured; ?seller= is NOT (silently ignored).");
  console.log("  Use the seller link above to confirm stock before checking out.\n");

  if (VERIFY) await verifyPlan(best);
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});