import type { CardFace } from "@pokedojo/logic";
import type { MarkdownToJSX } from "markdown-to-jsx";

import { parseDecklist, toDecklist } from "@pokedojo/logic";
import {
  Callout,
  H2,
  H3,
  H4,
  InlineCode,
  LogicNode,
  Stat,
  StatGrid,
  TextLink,
} from "@pokedojo/ui";
import { useLoaderData } from "react-router";

import { ArticleFigure } from "~/features/articles/ArticleFigure";
import { ConfettiRain } from "~/features/articles/ConfettiRain";
import { YouTubeEmbed } from "~/features/articles/YouTubeEmbed";
import { ArticleCardLink } from "~/features/card-detail/ArticleCardLink";
import { ArticleCardStrip } from "~/features/card-detail/ArticleCardStrip";
import { DeckList } from "~/features/decklist";
import { getDecklistFenceText } from "~/features/decklist/getDecklistFenceText";

interface ArticleLoaderShape {
  readonly decklistCards: Record<string, CardFace>;
}

export const MDXComponents: MarkdownToJSX.Overrides = {
  a: TextLink,
  blockquote: ({ children }: { children: React.ReactNode }) => (
    <Callout className="my-6" title="Strategy Note" variant="info">
      {children}
    </Callout>
  ),
  Callout,
  Card: ArticleCard,
  CardStrip: ArticleCardStripFromLoader,
  code: InlineCode,
  ConfettiRain,
  Figure: ArticleFigure,
  h1: (props: Record<string, unknown>) => <H2 className="mt-8 mb-4" {...props} />,
  h2: (props: Record<string, unknown>) => <H3 className="mt-6 mb-2" {...props} />,
  h3: (props: Record<string, unknown>) => <H4 className="mt-4 mb-2" {...props} />,
  LogicNode,
  p: (props: Record<string, unknown>) => (
    <div className="leading-7 [&:not(:first-child)]:mt-6 text-content-secondary" {...props} />
  ),
  pre: ({ children, ...props }: Record<string, unknown> & { children: React.ReactNode }) => {
    const { decklistCards } = useLoaderData<ArticleLoaderShape>();
    const decklistText = getDecklistFenceText(children);
    if (decklistText !== null) {
      return (
        <div className="my-8">
          <DeckList cards={decklistCards} decklist={toDecklist(parseDecklist(decklistText))} />
        </div>
      );
    }
    return (
      <pre
        className="my-6 overflow-x-auto rounded-lg border border-border bg-surface-raised p-4 font-mono text-sm leading-relaxed text-content-secondary [&>code]:bg-transparent [&>code]:px-0 [&>code]:py-0 [&>code]:font-normal [&>code]:text-content-primary"
        {...props}
      >
        {children}
      </pre>
    );
  },
  Stat,
  StatGrid,
  YouTube: YouTubeEmbed,
};

function ArticleCard({ children, ref: rawRef }: { children?: React.ReactNode; ref?: string }) {
  const { decklistCards } = useLoaderData<ArticleLoaderShape>();
  return (
    <ArticleCardLink cards={decklistCards} ref={rawRef}>
      {children}
    </ArticleCardLink>
  );
}

function ArticleCardStripFromLoader({ refs }: { refs?: string }) {
  const { decklistCards } = useLoaderData<ArticleLoaderShape>();
  return <ArticleCardStrip cards={decklistCards} refs={refs} />;
}
