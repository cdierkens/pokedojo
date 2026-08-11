import { Button } from "@pokedojo/ui";
import { Form } from "react-router";

interface WaitlistFormProps {
  isLoading?: boolean;
}

export function WaitlistForm({ isLoading = false }: WaitlistFormProps) {
  return (
    <Form className="flex w-full items-center gap-3" method="post">
      <div className="relative flex-1">
        <label className="sr-only" htmlFor="email">
          Join the waitlist
        </label>
        <input
          className="h-12 w-full rounded-xl border border-border/50 bg-surface-raised px-4 text-sm outline-none transition-all focus:border-brand/50 focus:ring-2 focus:ring-brand/20 placeholder:text-content-subtle/50"
          id="email"
          name="email"
          placeholder="trainer@pokedojo.com"
          required
          type="email"
        />
      </div>
      <Button 
        className="px-6 uppercase tracking-widest font-extrabold italic" 
        isLoading={isLoading}
        size="lg" 
        type="submit"
        variant="brand"
      >
        {isLoading ? "Joining…" : "Join"}
      </Button>
    </Form>
  );
}
