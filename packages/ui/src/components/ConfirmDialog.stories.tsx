import type { Meta, StoryObj } from "@storybook/react";

import { useState } from "react";

import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";

const meta: Meta<typeof ConfirmDialog> = {
  component: ConfirmDialog,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/ConfirmDialog",
};

export default meta;
type Story = StoryObj<typeof ConfirmDialog>;

function WithTrigger() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} type="button" variant="critical">
        Delete
      </Button>
      <ConfirmDialog
        confirmLabel="Delete"
        description="This action cannot be undone."
        destructive
        onConfirm={() => setOpen(false)}
        onOpenChange={setOpen}
        open={open}
        title="Delete deck?"
      />
    </>
  );
}

export const Destructive: Story = {
  render: () => <WithTrigger />,
};
