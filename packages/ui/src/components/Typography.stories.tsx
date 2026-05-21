import type { Meta, StoryObj } from "@storybook/react";

import * as Typography from "./Typography";

const meta: Meta = {
  parameters: {
    layout: "padded",
  },
  title: "Atoms/Typography",
};

export default meta;

export const AllTypes: StoryObj = {
  render: () => (
    <div className="space-y-8 max-w-2xl">
      <div>
        <Typography.Subtle className="mb-2 uppercase tracking-widest font-bold">Header 1</Typography.Subtle>
        <Typography.H1>The Ultimate Training Ground</Typography.H1>
      </div>
      
      <div>
        <Typography.Subtle className="mb-2 uppercase tracking-widest font-bold">Header 2</Typography.Subtle>
        <Typography.H2>Glossary: Prize Mapping</Typography.H2>
      </div>

      <div>
        <Typography.Subtle className="mb-2 uppercase tracking-widest font-bold">Header 3</Typography.Subtle>
        <Typography.H3>Strategic Sequence</Typography.H3>
      </div>

      <div>
        <Typography.Subtle className="mb-2 uppercase tracking-widest font-bold">Body Paragraph</Typography.Subtle>
        <Typography.P>
          In the Pokémon TCG, <Typography.InlineCode>Sequencing</Typography.InlineCode> refers to the order in which you play your cards to maximize your odds of finding a specific resource. Professional players often thin their deck before using a "Draw" supporter.
        </Typography.P>
      </div>

      <div>
        <Typography.Subtle className="mb-2 uppercase tracking-widest font-bold">Subtle Info</Typography.Subtle>
        <Typography.Subtle>
          Last updated: May 19, 2026 · Section 4.2
        </Typography.Subtle>
      </div>
    </div>
  ),
};
