import { Button, Input } from "@pokedojo/ui";
import { Form } from "react-router";

interface WaitlistFormProps {
  isLoading?: boolean;
}

export function WaitlistForm({ isLoading = false }: WaitlistFormProps) {
  return (
    <Form className="flex w-full items-center gap-3" method="post">
      <Input
        aria-label="Join the waitlist"
        className="h-12 flex-1"
        id="email"
        name="email"
        placeholder="trainer@pokedojo.com"
        required
        type="email"
      />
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
