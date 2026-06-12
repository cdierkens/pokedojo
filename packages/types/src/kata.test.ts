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
            cardRefs: ["sv3pt5-6"],
            choices: [
              { id: "a", isCorrect: false, text: "Lightning" },
              { id: "b", isCorrect: true, text: "Water" },
            ],
            explanation: "Fire-types are weak to Water.",
            id: "q1",
            question: "What type is Charizard ex weak to?",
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
            choices: [
              { id: "a", isCorrect: false, text: "4" },
              { id: "b", isCorrect: true, text: "6" },
            ],
            explanation: "Each player starts with 6 prize cards.",
            id: "q1",
            question: "How many prize cards do you start with?",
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
            explanation: "The player going first cannot play a Supporter.",
            id: "tf1",
            isTrue: false,
            statement: "You can play a Supporter on your first turn going first.",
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
            actions: [
              { correctPosition: 1, id: "a1", text: "Play Ultra Ball" },
              { correctPosition: 2, id: "a2", text: "Play Professor's Research" },
            ],
            boardState: {
              active: "sv3pt5-6",
              bench: [],
              deckCount: 50,
              discard: [],
              hand: ["ultra-ball", "professors-research"],
              prizes: 6,
            },
            explanation: "Thin before draw.",
            id: "seq1",
            setup: "You have Ultra Ball and Professor's Research in hand.",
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
        beltSlug: "white",
        content: { questionPool: [] },
        format: "true-false",
        order: 1,
        passingScore: 0.8,
        questionsPerAttempt: 5,
        slug: "first-turn-rules",
        technique: "rules",
        title: "First Turn Rules",
      };
      const result = S.decodeUnknownSync(KataSchema)(raw);
      expect(result.format).toBe("true-false");
      expect(result.technique).toBe("rules");
    });

    it("rejects invalid format", () => {
      const raw = {
        beltSlug: "white",
        content: {},
        format: "invalid",
        order: 1,
        passingScore: 0.8,
        questionsPerAttempt: 5,
        slug: "test",
        technique: "rules",
        title: "Test",
      };
      expect(() => S.decodeUnknownSync(KataSchema)(raw)).toThrow();
    });
  });

  describe("BeltSchema", () => {
    it("decodes a belt definition", () => {
      const raw = {
        description: "Foundations",
        kataRefs: ["first-turn-rules", "know-your-types"],
        name: "White Belt",
        order: 1,
        requiredGraduations: 8,
        slug: "white",
      };
      const result = S.decodeUnknownSync(BeltSchema)(raw);
      expect(result.kataRefs).toHaveLength(2);
      expect(result.gymLeaderSlug).toBeUndefined();
    });
  });

  describe("UserBeltProgressSchema", () => {
    it("decodes progress data", () => {
      const raw = {
        beltEarned: false,
        graduatedKatas: ["first-turn-rules"],
        gymLeaderAttempts: 0,
        gymLeaderPassed: false,
        highestUnlocked: 2,
      };
      const result = S.decodeUnknownSync(UserBeltProgressSchema)(raw);
      expect(result.graduatedKatas).toEqual(["first-turn-rules"]);
      expect(result.lastActivityAt).toBeUndefined();
    });
  });
});
