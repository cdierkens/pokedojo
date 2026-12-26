import { Button, Input } from "@pokedojo/ui";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface GlossarySearchFormProps {
  readonly isSearching?: boolean;
  readonly onSubmit: (query: string) => void;
  readonly query: string;
}

export function GlossarySearchForm({
  isSearching = false,
  onSubmit,
  query,
}: GlossarySearchFormProps) {
  const [value, setValue] = useState(query);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setValue(query);
    }
  }, [query]);

  return (
    <form
      className="relative mt-4 max-w-2xl"
      onSubmit={(event) => {
        event.preventDefault();
        if (isSearching) return;
        onSubmit(value.trim());
      }}
    >
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-content-subtle" />
      <Input
        aria-label="Search glossary"
        className="h-14 pl-12 pr-36 text-lg"
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search concepts, aliases, or strategic rules..."
        ref={inputRef}
        type="text"
        value={value}
      />
      <Button
        aria-label="Search glossary"
        className="absolute right-2 top-1/2 -translate-y-1/2"
        isLoading={isSearching}
        type="submit"
        variant="brand"
      >
        {isSearching ? "Searching…" : "Search"}
      </Button>
    </form>
  );
}
