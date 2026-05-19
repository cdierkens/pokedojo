import { json, type ActionFunctionArgs } from "@remix-run/node";
import { BrandLogo } from "@pokedojo/ui";
import { Link, useActionData, useNavigation } from "@remix-run/react";
import { WaitlistForm } from "~/components/WaitlistForm";
import { z } from "zod";
import { zx } from "zodix";
import { addToWaitlist } from "@pokedojo/db";
import { subscribeToLoops } from "@pokedojo/logic";

export const action = async ({ request }: ActionFunctionArgs) => {
  const result = await zx.parseFormSafe(request, {
    email: z.string().email("Please enter a valid trainer email."),
  });

  if (!result.success) {
    return json({ error: result.error.flatten().fieldErrors.email?.[0] }, { status: 400 });
  }

  const { email } = result.data;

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
        // We don't fail the whole action if mailing sync fails, but we log it.
      }
    }

    return json({ success: true, email });
  } catch (e) {
    console.error("Waitlist error:", e);
    return json({ error: "Something went wrong. Please try again later." }, { status: 500 });
  }
};

export default function Index() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-12 p-4">
      <div className="flex flex-col items-center gap-4 text-center">
        <BrandLogo />
        <h1 className="text-5xl font-extrabold tracking-tight sm:text-6xl">
          Welcome to the Dojo
        </h1>
        <p className="max-w-md text-lg text-gray-400">
          The ultimate training platform for the Pokémon TCG. Master the game through algorithmic instruction.
        </p>
      </div>
      
      <div className="flex flex-col items-center gap-8 w-full max-w-sm">
        {actionData?.success ? (
          <div className="rounded-lg bg-dojo-gold/10 p-6 text-center border border-dojo-gold/20">
            <h3 className="text-xl font-bold text-dojo-gold mb-2">You're on the list!</h3>
            <p className="text-sm text-gray-300">
              We've added <strong>{actionData.email}</strong> to the PokeDojo waitlist. 
              We'll notify you as soon as the doors open.
            </p>
          </div>
        ) : (
          <>
            <WaitlistForm />
            {actionData?.error && (
              <p className="text-sm text-red-500 font-medium">{actionData.error}</p>
            )}
            {isSubmitting && (
              <p className="text-sm text-dojo-gold animate-pulse">Entering the Dojo...</p>
            )}
          </>
        )}
        
        <div className="flex flex-col items-center gap-2">
          <p className="text-sm text-gray-500">Want to see our logic?</p>
          <Link
            to="/glossary"
            className="text-dojo-gold hover:underline font-bold"
          >
            Explore the TCG Developer Glossary →
          </Link>
        </div>
      </div>
    </div>
  );
}
