import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { RangeInput } from "./RangeInput";

describe("RangeInput", () => {
  it("renders labelled min/max inputs with current values", () => {
    render(<RangeInput label="HP" onChange={vi.fn()} value={{ max: 120, min: 60 }} />);

    expect(screen.getByRole("spinbutton", { name: "HP minimum" })).toHaveValue(60);
    expect(screen.getByRole("spinbutton", { name: "HP maximum" })).toHaveValue(120);
  });

  it("emits a range with the changed bound and drops cleared bounds", async () => {
    const onChange = vi.fn();
    render(<RangeInput label="HP" onChange={onChange} value={{ min: 60 }} />);

    await userEvent.type(screen.getByRole("spinbutton", { name: "HP maximum" }), "9");
    expect(onChange).toHaveBeenLastCalledWith({ max: 9, min: 60 });

    await userEvent.clear(screen.getByRole("spinbutton", { name: "HP minimum" }));
    expect(onChange).toHaveBeenLastCalledWith({});
  });
});
