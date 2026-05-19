import { type ActionFunctionArgs } from "react-router";
import { BrandLogo, Button, H1, P } from "@pokedojo/ui";
import { Link, useActionData, useNavigation } from "react-router";
import { WaitlistForm } from "~/components/WaitlistForm";
import * as S from "effect/Schema";
import { addToWaitlist } from "@pokedojo/db";
import { subscribeToLoops } from "@pokedojo/logic";

const WaitlistSchema = S.Struct({
  email: S.String.pipe(S.filter((s) => s.includes("@"), { message: () => "Please enter a valid trainer email." })),
});

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const email = formData.get("email")?.toString() || "";

  try {
    S.decodeUnknownSync(WaitlistSchema)({ email });
  } catch (e) {
    return Response.json({ error: "Please enter a valid trainer email." }, { status: 400 });
  }

  try {
    // 1. Save to Firestore
    await addToWaitlist(email);

    // 2. Sync to Loops.so
    if (process.env.LOOPS_API_KEY) {
      const loopsResult = await subscribeToLoops({
        email,
        apiKey: process.env.LOOPS_API_KEY,
        listId: process.env.LOOPS_LIST_ID,
      });
      
      if (!loopsResult.success) {
        console.error("Failed to sync to Loops:", loopsResult.error);
      }
    }

    return { success: true, email } as const;
  } catch (e) {
    console.error("Waitlist error:", e);
    return Response.json({ error: "Something went wrong. Please try again later." }, { status: 500 });
  }
};

export default function Index() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-12 p-4 bg-background text-foreground">
      <div className="flex flex-col items-center gap-6 text-center">
        <BrandLogo className="h-16 w-16" />
        <H1 className="text-5xl font-extrabold tracking-tight sm:text-6xl uppercase italic">
          Master the <span className="text-brand underline decoration-brand/30">Logic.</span>
        </H1>
        <P className="max-w-md text-lg text-content-secondary leading-relaxed">
          The ultimate training platform for the Pokémon TCG. Master the prize race through algorithmic instruction.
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
            <Button variant="secondary" size="sm" className="mt-6" onClick={() => window.location.reload()}>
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
        
        <div className="flex flex-col items-center gap-4 mt-8 border-t border-border/30 pt-8 w-full">
          <p className="text-xs font-bold uppercase tracking-widest text-content-subtle">Ready to learn?</p>
          <Link
            to="/glossary"
            className="group"
          >
            <Button variant="brand" size="lg" className="gap-2">
              Explore the Glossary
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

// Simple ArrowRight icon for the link
function ArrowRight({ className }: { className?: string }) {
  return (
    <svg 
      xmlns="http://www.w3.org/2000/svg" 
      width="24" 
      height="24" 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={className}
    >
      <path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>
    </svg>
  );
}
