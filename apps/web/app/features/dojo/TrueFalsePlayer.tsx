import type { TrueFalseContext } from '@pokedojo/logic';
import type { TrueFalseKataContent } from '@pokedojo/types';

import { trueFalseMachine } from '@pokedojo/logic';
import { useActor } from '@xstate/react';
import { useCallback, useEffect, useRef } from 'react';

import { Card } from '../scenario-player/Card.js';
import { KataComplete } from './KataComplete.js';

interface TrueFalsePlayerProps {
  beltSlug: string;
  content: TrueFalseKataContent;
  nextKataSlug: null | string;
  onGraduate: () => void;
  passingScore: number;
  questionsPerAttempt: number;
}

export function TrueFalsePlayer({
  beltSlug,
  content,
  nextKataSlug,
  onGraduate,
  passingScore,
  questionsPerAttempt,
}: TrueFalsePlayerProps) {
  const [state, send] = useActor(trueFalseMachine);
  const ctx: TrueFalseContext = state.context;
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
      <div className="text-sm text-content-muted mb-6">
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
        {question.statement}
      </h2>

      {state.matches('presenting') && (
        <div className="flex gap-4 justify-center">
          <button
            className="px-8 py-4 border border-green-500/50 rounded-lg text-lg font-medium hover:bg-green-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={answeredRef.current}
            onClick={() => { answeredRef.current = true; send({ answer: true, type: 'ANSWER' }); }}
          >
            ✅ True
          </button>
          <button
            className="px-8 py-4 border border-red-500/50 rounded-lg text-lg font-medium hover:bg-red-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={answeredRef.current}
            onClick={() => { answeredRef.current = true; send({ answer: false, type: 'ANSWER' }); }}
          >
            ❌ False
          </button>
        </div>
      )}

      {state.matches('feedback') && (
        <div className="space-y-4">
          <div className="flex gap-4 justify-center">
            <div className={`px-8 py-4 rounded-lg text-lg font-medium ${question.isTrue ? 'bg-green-500/20 border border-green-500' : 'opacity-40 border border-border'}`}>
              ✅ True
            </div>
            <div className={`px-8 py-4 rounded-lg text-lg font-medium ${!question.isTrue ? 'bg-red-500/20 border border-red-500' : 'opacity-40 border border-border'}`}>
              ❌ False
            </div>
          </div>

          <div className={`p-4 rounded-lg ${ctx.lastAnswerCorrect ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
            <p className="text-sm font-medium mb-1">
              {ctx.lastAnswerCorrect ? '✅ Correct!' : '❌ Incorrect'}
            </p>
            <p className="text-sm text-content-secondary">{question.explanation}</p>
          </div>

          <button
            className="px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors"
            onClick={() => send({ type: 'CONTINUE' })}
          >
            Continue
          </button>
        </div>
      )}
    </div>
  );
}
