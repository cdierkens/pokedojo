import { Form } from "@remix-run/react";

export function WaitlistForm() {
  return (
    <Form method="post" className="flex w-full max-w-sm flex-col gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor="email" className="text-sm font-medium">
          Join the waitlist
        </label>
        <input
          type="email"
          id="email"
          name="email"
          required
          placeholder="trainer@pokedojo.com"
          className="rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-dojo-gold"
        />
      </div>
      <button
        type="submit"
        className="rounded-md bg-dojo-gold px-4 py-2 text-sm font-bold text-black hover:bg-yellow-500"
      >
        Notify Me
      </button>
    </Form>
  );
}
