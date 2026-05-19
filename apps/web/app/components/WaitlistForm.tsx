import { Form } from "@remix-run/react";
import { Button } from "@pokedojo/ui";

export function WaitlistForm() {
  return (
    <Form method="post" className="flex w-full items-center gap-3">
      <div className="relative flex-1">
        <label htmlFor="email" className="sr-only">
          Join the waitlist
        </label>
        <input
          type="email"
          id="email"
          name="email"
          placeholder="trainer@pokedojo.com"
          required
          className="h-12 w-full rounded-xl border border-border/50 bg-surface-raised px-4 text-sm outline-none transition-all focus:border-brand/50 focus:ring-2 focus:ring-brand/20 placeholder:text-content-subtle/50"
        />
      </div>
      <Button 
        type="submit" 
        variant="brand" 
        size="lg"
        className="px-6 uppercase tracking-widest font-extrabold italic"
      >
        Join
      </Button>
    </Form>
  );
}
