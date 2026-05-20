import { type LoaderFunctionArgs } from "react-router";
import { useLoaderData, useSearchParams, Link } from "react-router";
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import Markdown from "markdown-to-jsx";
import { searchGlossary, GlossaryConceptWithFrequency } from "@pokedojo/logic";
import { 
  H1, H2, H3, H4, P, InlineCode, 
  Callout, LogicNode, Button, BrandLogo 
} from "@pokedojo/ui";
import { GlossaryConcept } from "@pokedojo/types";
import { Search, Hash, ArrowRight, BookOpen } from "lucide-react";

// Component mapping for Markdown
const MDXComponents = {
  h1: (props: any) => <H2 className="mt-8 mb-4" {...props} />, // Map H1 in MDX to H2 for hierarchy
  h2: (props: any) => <H3 className="mt-6 mb-2" {...props} />,
  h3: (props: any) => <H4 className="mt-4 mb-2" {...props} />,
  p: P,
  code: InlineCode,
  blockquote: ({ children }: any) => (
    <Callout variant="info" title="Strategy Note" className="my-6">
      {children}
    </Callout>
  ),
  LogicNode,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const query = url.searchParams.get("q") || "";

  const glossaryDir = path.join(process.cwd(), "app/content/glossary");
  const generatedDir = path.join(process.cwd(), "app/content/glossary-generated");

  const readConceptsFromDir = (dir: string): GlossaryConceptWithFrequency[] => {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter((file) => file.endsWith(".mdx"))
      .map((file) => {
        const filePath = path.join(dir, file);
        const fileContent = fs.readFileSync(filePath, "utf8");
        const { data, content } = matter(fileContent);
        const cleanedContent = content.replace(/^#\s+.*$/m, "").trim();
        return {
          ...data,
          definition: cleanedContent,
        } as GlossaryConceptWithFrequency;
      });
  };

  const handCrafted = readConceptsFromDir(glossaryDir);
  const generated = readConceptsFromDir(generatedDir);

  const handCraftedIds = new Set(handCrafted.map((c) => c.id));
  const merged = [...handCrafted, ...generated.filter((c) => !handCraftedIds.has(c.id))];

  const filteredConcepts = searchGlossary(merged, query);

  return { concepts: filteredConcepts, query };
};

export default function Glossary() {
  const { concepts, query } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-border/50 bg-background/80 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2">
            <BrandLogo className="h-8 w-8" />
            <span className="text-lg font-bold tracking-tight text-brand uppercase">PokeDojo</span>
          </Link>
          <nav className="hidden md:flex items-center gap-6">
            <Link to="/glossary" className="text-sm font-medium text-brand">Glossary</Link>
            <Button variant="secondary" size="sm">Laboratory</Button>
          </nav>
        </div>
      </header>

      <main className="container mx-auto max-w-6xl px-6 py-12">
        {/* Hero Section */}
        <div className="mb-16 flex flex-col gap-6 text-center md:text-left">
          <div className="inline-flex items-center gap-2 self-center rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50 md:self-start">
            <BookOpen className="h-3 w-3 text-brand" />
            TCG Strategic Intelligence
          </div>
          <H1 className="max-w-3xl">The Developer's <span className="text-brand underline decoration-brand/30">Glossary.</span></H1>
          <P className="max-w-2xl text-lg opacity-80">
            Translating competitive TCG slang into actionable game logic. Map the state, execute the sequence, secure the checkmate.
          </P>
          
          <div className="relative mt-4 max-w-2xl">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-content-subtle" />
            <input
              type="text"
              placeholder="Search concepts, aliases, or strategic rules..."
              className="w-full rounded-xl border border-border/50 bg-surface-raised px-12 py-4 text-lg outline-none transition-all focus:border-brand/50 focus:ring-2 focus:ring-brand/20 shadow-sm"
              defaultValue={query}
              onChange={(e) => {
                const q = e.target.value;
                setSearchParams((prev) => {
                  if (q) prev.set("q", q);
                  else prev.delete("q");
                  return prev;
                }, { replace: true });
              }}
            />
          </div>
        </div>

        {/* Glossary Grid */}
        <div className="grid gap-12 lg:grid-cols-[1fr_280px]">
          <div className="space-y-16">
            {concepts.map((concept) => (
              <section
                key={concept.id}
                id={concept.id}
                className="scroll-mt-24 group"
              >
                <div className="mb-6 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Hash className="h-6 w-6 text-brand/40 transition-colors group-hover:text-brand" />
                      <H2 className="border-none pb-0 text-3xl">{concept.name}</H2>
                    </div>
                    <span className="rounded-full bg-surface-sunken px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
                      {concept.category}
                    </span>
                  </div>
                  
                  {concept.aliases.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase text-content-subtle">Also known as:</span>
                      {concept.aliases.map((alias: string) => (
                        <span key={alias} className="rounded bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand border border-brand/20">
                          {alias}
                        </span>
                      ))}
                    </div>
                  )}

                  {(concept as GlossaryConceptWithFrequency).frequency !== undefined && (concept as GlossaryConceptWithFrequency).frequency! > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase text-content-subtle">Frequency:</span>
                      <span className="rounded bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-content-secondary border border-border/50">
                        {(concept as GlossaryConceptWithFrequency).frequency} mentions
                      </span>
                    </div>
                  )}
                </div>

                <div className="prose prose-invert max-w-none">
                  <Markdown options={{ overrides: MDXComponents }}>
                    {concept.definition}
                  </Markdown>
                </div>

                {concept.related.length > 0 && (
                  <div className="mt-8 border-t border-border/30 pt-6">
                    <span className="mb-4 block text-[10px] font-bold uppercase tracking-widest text-content-subtle">Related Concepts</span>
                    <div className="flex flex-wrap gap-4">
                      {concept.related.map((relatedId: string) => (
                        <Link
                          key={relatedId}
                          to={`#${relatedId}`}
                          className="flex items-center gap-2 text-sm font-medium text-brand hover:underline"
                        >
                          {relatedId.split('_').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            ))}

            {concepts.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-center border-2 border-dashed border-border/50 rounded-2xl bg-surface-subdued">
                <Search className="mb-4 h-12 w-12 text-content-subtle opacity-20" />
                <H3 className="mb-2">No concepts found</H3>
                <P>We couldn't find any results matching "{query}". Try a different term or browse the categories.</P>
                <Button variant="brand" className="mt-6" onClick={() => setSearchParams({})}>Clear Search</Button>
              </div>
            )}
          </div>

          {/* Sidebar / Navigation */}
          <aside className="hidden lg:block">
            <div className="sticky top-28 space-y-8">
              <div>
                <span className="mb-4 block text-[10px] font-bold uppercase tracking-widest text-content-subtle">On this page</span>
                <nav className="space-y-2 border-l border-border/50">
                  {concepts.map((concept) => (
                    <Link
                      key={concept.id}
                      to={`#${concept.id}`}
                      className="block border-l-2 border-transparent pl-4 text-sm text-content-secondary transition-all hover:text-brand hover:border-brand/30"
                    >
                      {concept.name}
                    </Link>
                  ))}
                </nav>
              </div>

              <div className="rounded-xl bg-surface-raised p-6 border border-border/50 shadow-sm">
                <H4 className="mb-2 text-sm">Strategic Layer</H4>
                <P className="text-xs leading-relaxed mb-4">
                  The Dojo organizes terms by their logical impact on the game state.
                </P>
                <ul className="space-y-3">
                  {['Game State', 'Strategy', 'Advanced Logic', 'Resource Management'].map(cat => (
                    <li key={cat} className="flex items-center gap-2 text-[11px] font-bold text-content-subtle uppercase tracking-wider">
                      <div className="h-1.5 w-1.5 rounded-full bg-brand" />
                      {cat}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
