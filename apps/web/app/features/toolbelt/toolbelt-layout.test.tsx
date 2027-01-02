import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import ToolbeltLayout from "~/routes/toolbelt";

describe("Toolbelt layout", () => {
  it("renders the nested tool route through the outlet", async () => {
    const Stub = createRoutesStub([
      {
        children: [
          {
            Component: () => <p>Toolbelt child route</p>,
            index: true,
          },
        ],
        Component: ToolbeltLayout,
        path: "/toolbelt",
      },
    ]);
    render(<Stub initialEntries={["/toolbelt"]} />);

    expect(await screen.findByText("Toolbelt child route")).toBeInTheDocument();
  });
});
