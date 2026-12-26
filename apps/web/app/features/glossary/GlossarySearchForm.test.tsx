import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { GlossarySearchForm } from "./GlossarySearchForm";

function SearchHarness({ onSubmit }: { readonly onSubmit: (query: string) => void }) {
  const [query, setQuery] = useState("");

  return (
    <GlossarySearchForm
      onSubmit={(nextQuery) => {
        onSubmit(nextQuery);
        setQuery(nextQuery);
      }}
      query={query}
    />
  );
}

describe("GlossarySearchForm", () => {
  it("keeps focus and does not submit while typing", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<SearchHarness onSubmit={onSubmit} />);

    const input = screen.getByRole("textbox", { name: /search glossary/i });
    await user.click(input);
    await user.keyboard("lethal");

    expect(input).toHaveFocus();
    expect(input).toHaveValue("lethal");
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");

    expect(onSubmit).toHaveBeenCalledWith("lethal");
    await waitFor(() => expect(input).toHaveValue("lethal"));
    expect(input).toHaveFocus();
  });

  it("submits from the search button and stays in sync with the URL query", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { rerender } = render(<GlossarySearchForm onSubmit={onSubmit} query="gusting" />);

    const input = screen.getByRole("textbox", { name: /search glossary/i });
    expect(input).toHaveValue("gusting");

    await user.clear(input);
    await user.type(input, "  lethal  ");
    await user.click(screen.getByRole("button", { name: /search glossary/i }));

    expect(onSubmit).toHaveBeenCalledWith("lethal");

    rerender(<GlossarySearchForm onSubmit={onSubmit} query="" />);

    await waitFor(() => expect(input).toHaveValue(""));
  });
});
