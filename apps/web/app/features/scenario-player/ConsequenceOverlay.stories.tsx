import type { Meta, StoryObj } from "@storybook/react";
import { ConsequenceOverlay } from "./ConsequenceOverlay.js";
import type { DecisionChoice } from "@pokedojo/types";

const correctChoice: DecisionChoice = {
  id: "a",
  choiceText: "Play Ultra Ball",
  isCorrect: true,
  consequenceNarrative: "You play Ultra Ball, search your deck for a Pokemon, add it to your hand, then discard 2 cards.",
  explanation: "Ultra Ball is an Item card — you can play it on turn 1. It searches your deck for a Pokemon and puts it in your hand.",
  nextStepId: "step-2",
};

const incorrectChoice: DecisionChoice = {
  id: "b",
  choiceText: "Play Supporter",
  isCorrect: false,
  consequenceNarrative: "You cannot play a Supporter card on your first turn. The rules state: 'The player who goes first cannot play a Supporter card on their first turn.'",
  explanation: "The first player cannot play Supporters on turn 1 (rulebook p.12).",
  nextStepId: null,
};

const meta: Meta<typeof ConsequenceOverlay> = {
  title: "ScenarioPlayer/ConsequenceOverlay",
  component: ConsequenceOverlay,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof ConsequenceOverlay>;

export const Correct: Story = {
  args: {
    choice: correctChoice,
    onContinue: () => console.log("Continue clicked"),
  },
};

export const Incorrect: Story = {
  args: {
    choice: incorrectChoice,
    onContinue: () => console.log("Continue clicked"),
  },
};
