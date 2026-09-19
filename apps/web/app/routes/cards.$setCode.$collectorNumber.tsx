import type { CardSearchResult } from "@pokedojo/db";
import type { ResolvedCard } from "@pokedojo/logic";
import type { LoaderFunctionArgs } from "react-router";

import { CardRepositoryLive, CardSearch, CardSearchLive } from "@pokedojo/db";
import { cardDocId, cardHref, CardRepository, isLegalPrinting } from "@pokedojo/logic";
import { Badge, Callout, CardFace } from "@pokedojo/ui";
import { Effect, Layer } from "effect";
import { useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { CardLink } from "~/features/card-detail/CardLink";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

const CardDetailLayer = Layer.merge(CardSearchLive, CardRepositoryLive);

export interface CardDetailConflictData {
  readonly conflict: true;
  readonly message: string;
}

export type CardDetailData = CardDetailConflictData | CardDetailSuccessData;

export interface CardDetailSuccessData {
  card: CardSearchResult;
  collectorNumber: string;
  readonly conflict?: false;
  legality: { expanded: boolean; standard: boolean };
  related: readonly ResolvedCard[];
  setCode: string;
}

export default function CardDetailRoute() {
  const data = useLoaderData<typeof loader>();
  if (data.conflict === true) {
    return (
      <div className="container mx-auto max-w-4xl px-6 py-12">
        <Callout title="Set data conflict" variant="critical">
          {data.message}
        </Callout>
      </div>
    );
  }
  const { card, legality, related } = data;

  return (
    <div className="container mx-auto max-w-4xl px-6 py-12">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-content-subtle">
        {card.setName}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-3xl font-bold tracking-tight">{card.name}</h1>
        <Badge variant={legality.standard ? "positive" : "secondary"}>
          {legality.standard ? "Standard" : "Expanded"}
        </Badge>
      </div>

      <div className="mt-6">
        <CardFace card={card} />
      </div>

      {related.length > 0 ? (
        <section aria-labelledby="related-prints-heading" className="mt-10">
          <h2 className="text-xl font-semibold" id="related-prints-heading">Other prints</h2>
          <ul className="mt-3 space-y-1">
            {related.map((r) => (
              <li key={r.docId ?? `${r.ref.setCode}-${r.ref.collectorNumber}`}>
                <CardLink cardRef={r.ref} href={cardHref({ docId: r.docId, ref: r.ref, tcgdexSetId: r.set.tcgdexId })} name={r.name}>
                  <span className="flex flex-col">
                    <span>{r.name}</span>
                    <span className="text-sm text-content-subtle">
                      {`${r.set.name} · ${r.ref.collectorNumber}${r.rarity ? ` · ${r.rarity}` : ""}${r.regulationMark ? ` · ${r.regulationMark}` : ""}`}
                    </span>
                  </span>
                </CardLink>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<CardDetailData> {
  const setCode = params.setCode ?? "";
  // Keep the raw collector-number string — promo localIds ("TG017", "SV001")
  // are non-numeric and must survive to the Firestore docId lookup.
  const collectorNumber = params.collectorNumber ?? "";
  if (setCode === "" || collectorNumber === "") {
    // eslint-disable-next-line no-restricted-syntax -- Intentional: React Router requires thrown Response for error boundaries
    throw new Response("Not Found", { status: 404 });
  }

  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    const repo = yield* CardRepository;
    // Live ref first; fall back to the doc-id form (`/cards/30th-c/001`) used
    // for companion sets that share a Live code and are not Live-addressable.
    const card = (yield* search.getByRef({ collectorNumber, setCode }))
      ?? (yield* search.getByDocId(cardDocId(setCode, collectorNumber)));
    if (card === null) return null;
    const related = yield* repo.getCardsByName(card.name);
    return { card, related };
  });

  const result = await runLoader(
    program.pipe(
      Effect.map((value) => ({ _tag: "success" as const, value })),
      Effect.catchTag("AmbiguousLiveCodeError", () =>
        Effect.succeed({
          _tag: "conflict" as const,
          message: "Set data conflict — a TCG Live set code maps to more than one set.",
        }),
      ),
      Effect.provide(CardDetailLayer),
    ), {
    spanName: "loader.card-detail",
  });

  if (result._tag === "conflict") {
    return { conflict: true, message: result.message };
  }

  if (result.value === null) {
    // eslint-disable-next-line no-restricted-syntax -- Intentional: React Router requires thrown Response for error boundaries
    throw new Response("Card not found", { status: 404 });
  }

  const standard = isLegalPrinting(
    { name: result.value.card.name, regulationMark: result.value.card.regulationMark },
    "standard",
  );
  const { card } = result.value;
  const related = result.value.related.filter((r) => r.docId !== card.docId);

  return {
    card,
    collectorNumber,
    legality: { expanded: true, standard },
    related,
    setCode,
  };
}

export function meta({ loaderData }: { loaderData: CardDetailData | undefined }) {
  if (loaderData === undefined) {
    return [{ title: "Card Not Found | PokeDojo" }];
  }
  if (loaderData.conflict === true) {
    return [{ title: "Set Data Conflict | PokeDojo" }];
  }
  const { card, collectorNumber, setCode } = loaderData;
  const types = (card.types ?? []).join(", ");
  return buildMeta({
    description: `${card.name} (${card.setName})${types ? ` — ${types}` : ""} — HP, attacks, abilities, weakness, resistance, retreat, legality, and related prints.`,
    title: card.name,
    url: `${SITE_URL}/cards/${setCode}/${collectorNumber}`,
  });
}
