import {
  ReleaseNotesQueries,
  ReleaseNotesQueriesLive,
} from "@pokedojo/db";
import { Badge, EmptyState, H1, H2, P, Panel } from "@pokedojo/ui";
import { Effect } from "effect";
import { data, type LoaderFunctionArgs, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { formatReleaseNoteDate, selectVisibleReleaseNotes } from "~/features/release-notes/notes";
import { isDevContext } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const program = Effect.gen(function* () {
    const queries = yield* ReleaseNotesQueries;
    return yield* queries.listNotes();
  });

  const notes = await runLoader(
    program.pipe(Effect.provide(ReleaseNotesQueriesLive)),
    { errorMap: { FirestoreConnectionError: 503 }, spanName: "loader.release-notes.index" },
  );

  const isPreview = isDevContext(request);
  return data(
    { isPreview, notes: selectVisibleReleaseNotes(notes, isPreview) },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
}

export function meta() {
  return buildMeta({
    description: "What's new in PokeDojo: notable updates to the Academy, Articles, Newsletter, Toolbelt, and Dojo.",
    title: "Release notes",
    type: "website",
    url: `${SITE_URL}/release-notes`,
  });
}

export default function ReleaseNotesRoute() {
  const { isPreview, notes } = useLoaderData<typeof loader>();

  return (
    <div className="container mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <header className="mb-10">
        <H1>Release notes</H1>
        <P className="mt-3">Notable updates to PokeDojo, newest first.</P>
      </header>

      {notes.length === 0 ? (
        <EmptyState
          description="Published release notes will appear here."
          title="No release notes yet"
        />
      ) : (
        <div className="space-y-6">
          {notes.map((note) => (
            <section aria-labelledby={`release-${note.id}`} key={note.id}>
              <Panel>
                <div className="flex flex-wrap items-center gap-3">
                  <H2 className="border-none pb-0 text-2xl" id={`release-${note.id}`}>
                    {note.id}
                  </H2>
                  {isPreview && note.status === "draft" ? (
                    <Badge variant="caution">Draft</Badge>
                  ) : null}
                </div>
                <P className="mt-1 text-sm text-content-subtle">
                  {formatReleaseNoteDate(note.publishedAt ?? note.generatedAt)}
                </P>
                <ul className="mt-4 list-disc space-y-2 pl-6 leading-7 text-content-secondary">
                  {note.notes.map((line, index) => (
                    <li key={`${note.id}-${index}`}>{line}</li>
                  ))}
                </ul>
              </Panel>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
