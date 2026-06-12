import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import {
  BeltSchema,
  KataSchema,
  QuizKataContentSchema,
  SequencingKataContentSchema,
  TrueFalseKataContentSchema,
  UserBeltProgressSchema,
} from "./kata.js";

describe("Kata schemas", () => {
  describe("QuizKataContentSchema", () => {
    it("decodes valid quiz content", () => {
      const raw = {
        questionPool: [
          {
            id: "q1",
            question: "What type is Charizard ex weak to?",
            cardRefs: ["sv3pt5-6"],
            choices: [
              { id: "a", text: "Lightning", isCorrect: false },
              { id: "b", text: "Water", isCorrect: true },
            ],
            explanation: "Fire-types are weak to Water.",
          },
        ],
      };
      const result = S.decodeUnknownSync(QuizKataContentSchema)(raw);
      expect(result.questionPool).toHaveLength(1);
      expect(result.questionPool[0].choices[1].isCorrect).toBe(true);
    });

    it("decodes quiz content without cardRefs", () => {
      const raw = {
        questionPool: [
          {
            id: "q1",
            question: "How many prize cards do you start with?",
            choices: [
              { id: "a", text: "4", isCorrect: false },
              { id: "b", text: "6", isCorrect: true },
            ],
            explanation: "Each player starts with 6 prize cards.",
          },
        ],
      };
      const result = S.decodeUnknownSync(QuizKataContentSchema)(raw);
      expect(result.questionPool[0].cardRefs).toBeUndefined();
    });
  });

  describe("TrueFalseKataContentSchema", () => {
    it("decodes valid true/false content", () => {
      const raw = {
        questionPool: [
          {
            id: "tf1",
            statement: "You can play a Supporter on your first turn going first.",
            isTrue: false,
            explanation: "The player going first cannot play a Supporter.",
          },
        ],
      };
      const result = S.decodeUnknownSync(TrueFalseKataContentSchema)(raw);
      expect(result.questionPool[0].isTrue).toBe(false);
    });
  });

  describe("SequencingKataContentSchema", () => {
    it("decodes valid sequencing content", () => {
      const raw = {
        questionPool: [
          {
            id: "seq1",
            setup: "You have Ultra Ball and Professor's Research in hand.",
            boardState: {
              active: "sv3pt5-6",
              bench: [],
              deckCount: 50,
              discard: [],
              hand: ["ultra-ball", "professors-research"],
              prizes: 6,
            },
            actions: [
              { id: "a1", text: "Play Ultra Ball", correctPosition: 1 },
              { id: "a2", text: "Play Professor's Research", correctPosition: 2 },
            ],
            explanation: "Thin before draw.",
          },
        ],
      };
      const result = S.decodeUnknownSync(SequencingKataContentSchema)(raw);
      expect(result.questionPool[0].actions).toHaveLength(2);
    });
  });

  describe("KataSchema", () => {
    it("decodes a kata definition", () => {
      const raw = {
        slug: "first-turn-rules",
        title: "First Turn Rules",
        beltSlug: "white",
        format: "true-false",
        order: 1,
        technique: "rules",
        questionsPerAttempt: 5,
        passingScore: 0.8,
        content: { questionPool: [] },
      };
      const result = S.decodeUnknownSync(KataSchema)(raw);
      expect(result.format).toBe("true-false");
      expect(result.technique).toBe("rules");
    });

    it("rejects invalid format", () => {
      const raw = {
        slug: "test",
        title: "Test",
        beltSlug: "white",
        format: "invalid",
        order: 1,
        technique: "rules",
        questionsPerAttempt: 5,
        passingScore: 0.8,
        content: {},
      };
      expect(() => S.decodeUnknownSync(KataSchema)(raw)).toThrow();
    });
  });

  describe("BeltSchema", () => {
    it("decodes a belt definition", () => {
      const raw = {
        slug: "white",
        name: "White Belt",
        order: 1,
        description: "Foundations",
        requiredGraduations: 8,
        kataRefs: ["first-turn-rules", "know-your-types"],
      };
      const result = S.decodeUnknownSync(BeltSchema)(raw);
      expect(result.kataRefs).toHaveLength(2);
      expect(result.gymLeaderSlug).toBeUndefined();
    });
  });

  describe("UserBeltProgressSchema", () => {
    it("decodes progress data", () => {
      const raw = {
        graduatedKatas: ["first-turn-rules"],
        highestUnlocked: 2,
        gymLeaderPassed: false,
        gymLeaderAttempts: 0,
        beltEarned: false,
      };
      const result = S.decodeUnknownSync(UserBeltProgressSchema)(raw);
      expect(result.graduatedKatas).toEqual(["first-turn-rules"]);
      expect(result.lastActivityAt).toBeUndefined();
    });
  });
});
