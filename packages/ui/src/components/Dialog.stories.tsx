import type { Meta, StoryObj } from "@storybook/react";

import { useState } from "react";

import { Button } from "./Button";
import { Dialog } from "./Dialog";

const meta: Meta<typeof Dialog> = {
  component: Dialog,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Dialog",
};

export default meta;
type Story = StoryObj<typeof Dialog>;

function Demo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open filters</Button>
      <Dialog
        description="Narrow the results."
        footer={
          <>
            <Button onClick={() => setOpen(false)} variant="outline">
              Cancel
            </Button>
            <Button onClick={() => setOpen(false)}>See 42 cards</Button>
          </>
        }
        onOpenChange={setOpen}
        open={open}
        title="Filters"
      >
        <p className="text-sm text-content-secondary">Dialog body scrolls independently of the header and footer.</p>
      </Dialog>
    </>
  );
}

export const Default: Story = { render: () => <Demo /> };
