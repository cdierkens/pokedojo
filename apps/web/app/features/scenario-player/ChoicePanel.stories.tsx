import type { Meta, StoryObj } from "@storybook/react";
import { ChoicePanel } from "./ChoicePanel.js";
import type { DecisionChoice } from "@pokedojo/types";

const choices: DecisionChoice[] = [
  {
    id: "a",
    choiceText: "Play Ultra Ball (Item) to search for a Pokemon",
    isCorrect: true,
    consequenceNarrative: "You play Ultra Ball and search your deck.",
    explanation: "Ultra Ball is an Item card — you can play it on turn 1.",
    nextStepId: "step-2",
  },
  {
    id: "b",
    choiceText: "Play the Supporter card immediately",
    isCorrect: false,
    consequenceNarrative: "You cannot play a Supporter on your first turn.",
    explanation: "The first player cannot play Supporters on turn 1.",
    nextStepId: null,
  },
  {
    id: "c",
    choiceText: "Attach Energy and attack",
    isCorrect: false,
    consequenceNarrative: "The first player skips the attack step on turn 1.",
    explanation: "The first player skips the attack step entirely.",
    nextStepId: null,
  },
];

const meta: Meta<typeof ChoicePanel> = {
  title: "ScenarioPlayer/ChoicePanel",
  component: ChoicePanel,
  tags: ["autodocs"],
  parameters: { layout: "centered" },
  args: {
    question: "You go first. What do you do?",
    contextNarrative: "You won the coin flip and chose to go first. You put Exeggcute Active.",
    choices,
    onSelect: (choice: DecisionChoice) => console.log("Selected:", choice.id),
  },
};
export default meta;
type Story = StoryObj<typeof ChoicePanel>;

export const Default: Story = {};

export const Disabled: Story = {
  args: { disabled: true },
};

export const SingleChoice: Story = {
  args: {
    choices: [choices[0]],
    question: "What's your priority on turn 2?",
    contextNarrative: "Your opponent has set up one Active and two on the bench.",
  },
};
