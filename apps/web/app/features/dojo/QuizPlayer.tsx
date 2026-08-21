import type { QuizContext } from '@pokedojo/logic';
import type { QuizKataContent } from '@pokedojo/types';

import { quizMachine } from '@pokedojo/logic';
import { Button } from '@pokedojo/ui';
import { useActor } from '@xstate/react';
import { useEffect, useRef } from 'react';

import { Card } from '../scenario-player/Card.js';
import { KataComplete } from './KataComplete.js';

interface QuizPlayerProps {
  beltSlug: string;
  content: QuizKataContent;
  nextKataSlug: null | string;
  onGraduate: () => void;
  passingScore: number;
  questionsPerAttempt: number;
}

export function QuizPlayer({
  beltSlug,
  content,
  nextKataSlug,
  onGraduate,
  passingScore,
  questionsPerAttempt,
}: QuizPlayerProps) {
  const [state, send] = useActor(quizMachine);
  const ctx: QuizContext = state.context;
  const graduationSentRef = useRef(false);
  const answeredRef = useRef(false);

  useEffect(() => {
    if (state.matches('idle')) {
      send({
        passingScore,
        questionPool: [...content.questionPool],
        questionsPerAttempt,
        type: 'START',
      });
    }
  }, [state, send, content, questionsPerAttempt, passingScore]);

  useEffect(() => {
    if (state.matches('presenting')) {
      answeredRef.current = false;
    }
  }, [state]);

  useEffect(() => {
    if (state.matches('complete') && ctx.graduated && !graduationSentRef.current) {
      graduationSentRef.current = true;
      onGraduate();
    }
  }, [state, ctx.graduated, onGraduate]);

  if (state.matches('idle')) return null;

  if (state.matches('complete')) {
    return (
      <KataComplete
        beltSlug={beltSlug}
        correctCount={ctx.correctCount}
        graduated={ctx.graduated}
        nextKataSlug={nextKataSlug}
        totalCount={ctx.totalCount}
      />
    );
  }

  const question = ctx.questions[ctx.currentQuestionIndex];
  if (!question) return null;

  return (
    <div className="max-w-2xl mx-auto py-8">
      <div className="text-sm text-content-subtle mb-6">
        Question {ctx.currentQuestionIndex + 1} of {ctx.questions.length}
      </div>

      {question.cardRefs && question.cardRefs.length > 0 && (
        <div className="flex gap-2 mb-4 justify-center">
          {question.cardRefs.map((cardId) => (
            <Card cardId={cardId} key={cardId} size="md" />
          ))}
        </div>
      )}

      <h2 className="text-xl font-semibold text-content-primary mb-6">
        {question.question}
      </h2>

      {state.matches('presenting') && (
        <div className="space-y-3">
          {question.choices.map((choice) => (
            <Button
              className="w-full justify-start text-left font-normal"
              disabled={answeredRef.current}
              key={choice.id}
              onClick={() => { answeredRef.current = true; send({ choiceId: choice.id, type: 'ANSWER' }); }}
              type="button"
              variant="outline"
            >
              {choice.text}
            </Button>
          ))}
        </div>
      )}

      {state.matches('feedback') && (
        <div className="space-y-4">
          <div className="space-y-3">
            {question.choices.map((choice) => (
              <div
                className={`p-4 border rounded-lg ${
                  choice.isCorrect
                    ? 'border-status-positive bg-status-positive/10'
                    : 'border-border opacity-50'
                }`}
                key={choice.id}
              >
                {choice.text}
                {choice.isCorrect && <span className="ml-2 text-status-positive">✓</span>}
              </div>
            ))}
          </div>

          <div className={`p-4 rounded-lg ${ctx.lastAnswerCorrect ? 'bg-status-positive/10' : 'bg-status-critical/10'}`}>
            <p className="text-sm font-medium mb-1">
              {ctx.lastAnswerCorrect ? '✅ Correct!' : '❌ Incorrect'}
            </p>
            <p className="text-sm text-content-secondary">{question.explanation}</p>
          </div>

          <Button onClick={() => send({ type: 'CONTINUE' })} type="button">
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}
