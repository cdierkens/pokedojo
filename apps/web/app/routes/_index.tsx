import { addToWaitlist, ScopedDb, ScopedDbLive } from "@pokedojo/db";
import { MailerSendClient, MailerSendClientLive, MailerSendConfig } from "@pokedojo/email";
import { BrandLogo, Button, H1, H2, P } from "@pokedojo/ui";
import { Cause, Effect, Exit, Layer } from "effect";
import * as S from "effect/Schema";
import fs from "fs";
import { ArrowRight, BookOpen, Dumbbell, FileText, Search } from "lucide-react";
import path from "path";
import { type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { Link, useActionData, useLoaderData, useNavigation } from "react-router";

import { WaitlistForm } from "~/components/WaitlistForm";
import { parseArticleFile } from "~/lib/frontmatter";

const WaitlistSchema = S.Struct({
  email: S.String.pipe(S.filter((s) => s.includes("@"), { message: () => "Please enter a valid trainer email." })),
});

const MailerSendConfigLive = Layer.succeed(MailerSendConfig, {
  apiKey: process.env.MAILERSEND_API_KEY ?? "",
  fromEmail: process.env.MAILERSEND_FROM_EMAIL ?? "newsletter@mail.pokedojo.pro",
  fromName: "PokeDojo",
});

const MailerSendLive = MailerSendClientLive.pipe(Layer.provide(MailerSendConfigLive));

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const email = formData.get("email")?.toString() || "";

  const validation = await Effect.runPromiseExit(S.decodeUnknown(WaitlistSchema)({ email }));
  if (Exit.isFailure(validation)) {
    return Response.json({ error: "Please enter a valid trainer email." }, { status: 400 });
  }

  const program = Effect.gen(function* () {
    const scopedDb = yield* ScopedDb;
    const result = yield* addToWaitlist(scopedDb, email);

    if (process.env.MAILERSEND_API_KEY) {
      const mailerSend = yield* MailerSendClient;
      yield* mailerSend.addRecipient({ email: result.email }).pipe(
        Effect.catchAll((err) => Effect.logWarning(`Failed to sync waitlist signup to MailerSend for ${result.email}: ${err._tag}`)),
      );
    }

    return result;
  }).pipe(Effect.provide(ScopedDbLive), Effect.provide(MailerSendLive));

  const exit = await Effect.runPromiseExit(program);
  if (Exit.isSuccess(exit)) {
    return { email: exit.value.email, success: true };
  }

  await Effect.runPromise(Effect.logError(`Waitlist error: ${Cause.pretty(exit.cause)}`));
  return Response.json({ error: "Something went wrong. Please try again later." }, { status: 500 });
};

interface ArticlePreview {
  category: string;
  description: string;
  slug: string;
  title: string;
}

export const loader = async (_args: LoaderFunctionArgs) => {
  const articlesDir = path.join(process.cwd(), "app/content/articles");

  if (!fs.existsSync(articlesDir)) {
    return { recentArticles: [] };
  }

  const recentArticles: ArticlePreview[] = fs.readdirSync(articlesDir)
    .filter((file) => file.endsWith(".mdx") || file.endsWith(".md"))
    .map((file) => {
      const filePath = path.join(articlesDir, file);
      const { frontmatter } = parseArticleFile(filePath);
      const slug = file.replace(/\.(mdx|md)$/, "");
      return {
        category: frontmatter.category,
        description: frontmatter.description,
        slug,
        title: frontmatter.title || slug,
      };
    })
    .slice(0, 3);

  return { recentArticles };
};

export default function Index() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const { recentArticles } = useLoaderData<typeof loader>();
  const isSubmitting = navigation.state === "submitting";

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Hero Section */}
      <section className="flex flex-col items-center justify-center gap-10 p-4 text-center pt-24 pb-16">
        <div className="flex flex-col items-center gap-6">
          <BrandLogo className="h-16 w-16" />
          <H1 className="text-5xl font-extrabold tracking-tight sm:text-6xl uppercase italic">
            The <span className="text-brand underline decoration-brand/30">Archive</span> + The <span className="text-brand underline decoration-brand/30">Dojo</span>
          </H1>
          <P className="max-w-xl text-lg text-content-secondary leading-relaxed">
            Free strategy articles and glossary. Interactive training coming soon. 
            Master the prize race through structured training.
          </P>
        </div>
        
        <div className="flex flex-col items-center gap-8 w-full max-w-sm">
          {actionData && 'success' in actionData && actionData.success ? (
            <div className="rounded-2xl bg-surface-raised p-8 text-center border border-brand/30 shadow-lg">
              <h3 className="text-xl font-bold text-brand mb-2 uppercase tracking-tight">You're on the list!</h3>
              <P className="text-sm text-content-secondary">
                We've added <strong>{actionData.email}</strong> to the PokeDojo waitlist. 
                Get ready to level up.
              </P>
              <Button className="mt-6" onClick={() => window.location.reload()} size="sm" variant="secondary">
                Add another
              </Button>
            </div>
          ) : (
            <>
              <WaitlistForm />
              {actionData && 'error' in actionData && typeof actionData.error === 'string' && actionData.error && (
                <p className="text-sm text-status-critical font-bold uppercase tracking-tight">{actionData.error}</p>
              )}
              {isSubmitting && (
                <p className="text-sm text-brand animate-pulse font-bold uppercase tracking-widest">Entering the Dojo...</p>
              )}
            </>
          )}
        </div>
      </section>

      {/* Explore the Archive Section */}
      <section className="border-t border-border/30 py-16 px-4">
        <div className="container mx-auto max-w-6xl">
          <div className="mb-12 text-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50 mb-4">
              <BookOpen className="h-3 w-3 text-brand" />
              The Archive — Free
            </div>
            <H2 className="text-3xl font-bold tracking-tight sm:text-4xl uppercase italic">
              Explore the <span className="text-brand underline decoration-brand/30">Archive</span>
            </H2>
            <P className="mt-4 max-w-2xl mx-auto text-content-secondary">
              Strategy articles, deck breakdowns, and a comprehensive glossary of TCG logic.
            </P>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 mb-12">
            {recentArticles.length > 0 ? (
              recentArticles.map((article) => (
                <Link
                  className="group flex flex-col rounded-xl border border-border/50 bg-surface-raised p-6 transition-all hover:border-brand/50 hover:shadow-lg hover:shadow-brand/5"
                  key={article.slug}
                  to={`/articles/${article.slug}`}
                >
                  <span className="mb-3 inline-flex self-start rounded-full bg-surface-sunken px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
                    {article.category}
                  </span>
                  <H2 className="border-none pb-0 text-xl group-hover:text-brand transition-colors">
                    {article.title}
                  </H2>
                  <P className="mt-2 flex-grow text-sm opacity-80">
                    {article.description}
                  </P>
                  <div className="mt-4 flex items-center gap-2 text-sm font-medium text-brand">
                    Read Article
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </div>
                </Link>
              ))
            ) : (
              <div className="col-span-full flex flex-col items-center justify-center py-12 text-center border-2 border-dashed border-border/50 rounded-2xl bg-surface-subdued">
                <FileText className="mb-4 h-12 w-12 text-content-subtle opacity-20" />
                <H2 className="mb-2 text-xl">Articles Coming Soon</H2>
                <P>Strategy content is being prepared for the Archive.</P>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link className="group" to="/articles">
              <Button className="gap-2" size="lg" variant="brand">
                <FileText className="h-4 w-4" />
                Browse Articles
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Button>
            </Link>
            <Link className="group" to="/glossary">
              <Button className="gap-2" size="lg" variant="secondary">
                <Search className="h-4 w-4" />
                Explore Glossary
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* The Dojo Section */}
      <section className="border-t border-border/30 py-16 px-4 bg-surface-sunken/30">
        <div className="container mx-auto max-w-4xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50 mb-4">
            <Dumbbell className="h-3 w-3 text-brand" />
            The Dojo — Coming Soon
          </div>
          <H2 className="text-3xl font-bold tracking-tight sm:text-4xl uppercase italic">
            Interactive <span className="text-brand underline decoration-brand/30">Training</span>
          </H2>
          <P className="mt-4 max-w-xl mx-auto text-content-secondary">
            Structured training for competitive TCG. Practice decision-making, 
            learn the logic, and master the prize race through interactive scenarios.
          </P>
          <div className="mt-8 inline-flex items-center gap-2 rounded-xl bg-surface-raised border border-border/50 px-6 py-4 text-sm text-content-subtle">
            <span className="h-2 w-2 rounded-full bg-brand animate-pulse" />
            Join the waitlist above to get early access
          </div>
        </div>
      </section>
    </div>
  );
}
