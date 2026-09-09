# HTML Report Format

The architecture review renders as a self-contained HTML file in the OS temp
directory. Tailwind and Mermaid load from CDNs. No build step needed.

## File Location

```
$TMPDIR/architecture-review-<timestamp>.html
```

Open with `open <path>` on macOS. Tell the user the absolute path.

## Scaffold

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Architecture Review — PokeDojo</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script type="module">
      import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
      mermaid.initialize({ startOnLoad: true, theme: "neutral" });
    </script>
  </head>
  <body class="bg-stone-50 text-slate-900 font-sans">
    <main class="max-w-5xl mx-auto px-6 py-12 space-y-12">
      <header><!-- repo name, date, legend --></header>
      <section id="candidates" class="space-y-10">
        <!-- candidate cards -->
      </section>
      <section id="top-recommendation">
        <!-- single top pick -->
      </section>
    </main>
  </body>
</html>
```

## Candidate Card Structure

Each candidate is one `<article>`:

- **Title** — short, names the deepening
- **Badge** — `Strong` (emerald), `Worth exploring` (amber), `Speculative` (slate)
- **Files** — monospaced list
- **Before / After diagram** — side by side, ~320px tall
- **Problem** — one sentence
- **Solution** — one sentence
- **Wins** — bullets, ≤6 words each, using `codebase-design` glossary terms (leverage, locality, depth)

## Diagram Patterns

### Mermaid graph (dependency/call flow)

```html
<div class="rounded-lg border border-slate-200 bg-white p-4">
  <pre class="mermaid">
    flowchart LR
      A[Caller] --> B[ShallowWrapper]
      B --> C[RealWork]
  </pre>
</div>
```

### Hand-built boxes (when Mermaid layout fights you)

Modules as divs with borders. Arrows as SVG lines. Use when showing one thick
deep module absorbing several thin wrappers.

### Cross-section (layered shallowness)

Horizontal bands showing layers a call passes through. Before: many thin layers.
After: one thick band.

## Style Notes

- Generous whitespace, not dashboard-dense
- Color sparingly: emerald/indigo accent, red for leakage, amber for warnings
- Use `codebase-design` glossary terms exactly in all prose
- No hedging. No "it's worth noting that…"
- If a diagram needs a paragraph to explain, redraw the diagram
