import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useSearchParams } from "@remix-run/react";
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { searchGlossary } from "@pokedojo/logic";
import { GlossaryConcept } from "@pokedojo/types";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const query = url.searchParams.get("q") || "";

  const glossaryDir = path.join(process.cwd(), "app/content/glossary");
  const files = fs.readdirSync(glossaryDir);

  const concepts: GlossaryConcept[] = files
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => {
      const filePath = path.join(glossaryDir, file);
      const fileContent = fs.readFileSync(filePath, "utf8");
      const { data, content } = matter(fileContent);
      return {
        ...data,
        definition: content.split("## Developer Rule")[0].replace("# " + data.name, "").trim(),
        developer_rule: content.split("## Developer Rule")[1]?.replace(">", "").trim() || "",
      } as GlossaryConcept;
    });

  const filteredConcepts = searchGlossary(concepts, query);

  return json({ concepts: filteredConcepts, query });
};

export default function Glossary() {
  const { concepts, query } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();

  return (
    <div className="container mx-auto max-w-4xl p-8">
      <div className="mb-12 flex flex-col gap-4">
        <h1 className="text-4xl font-bold">TCG Developer Glossary</h1>
        <p className="text-gray-400">
          Translating expert slang into actionable game logic.
        </p>
        
        <div className="relative">
          <input
            type="text"
            placeholder="Search concepts, slang, or rules..."
            className="w-full rounded-lg border bg-dojo-dark px-4 py-3 text-lg outline-none focus:ring-2 focus:ring-dojo-gold"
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

      <div className="grid gap-6">
        {concepts.map((concept) => (
          <div
            key={concept.id}
            className="rounded-xl border bg-card p-6 shadow-sm transition-colors hover:border-dojo-gold/50"
          >
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-2xl font-bold">{concept.name}</h2>
              <span className="rounded-full bg-dojo-gold/10 px-3 py-1 text-xs font-bold text-dojo-gold uppercase tracking-wider">
                {concept.category}
              </span>
            </div>
            
            <div className="mb-4 flex flex-wrap gap-2">
              {concept.slang.map((s) => (
                <span key={s} className="text-sm italic text-gray-500">
                  "{s}"
                </span>
              ))}
            </div>

            <p className="mb-6 text-gray-300">{concept.definition}</p>

            <div className="rounded-lg bg-dojo-dark p-4 border-l-4 border-dojo-gold">
              <span className="mb-1 block text-xs font-bold uppercase text-dojo-gold">
                Developer Rule
              </span>
              <p className="text-sm font-mono">{concept.developer_rule}</p>
            </div>
          </div>
        ))}

        {concepts.length === 0 && (
          <div className="py-20 text-center text-gray-500">
            No concepts found matching "{query}"
          </div>
        )}
      </div>
    </div>
  );
}
