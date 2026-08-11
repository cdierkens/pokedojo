import type { SequencingContext } from '@pokedojo/logic';
import type { SequencingKataContent } from '@pokedojo/types';

import { sequencingMachine } from '@pokedojo/logic';
import { useActor } from '@xstate/react';
import { useEffect, useRef } from 'react';

import { Board } from '../scenario-player/Board.js';
import { KataComplete } from './KataComplete.js';

interface SequencingPlayerProps {
  beltSlug: string;
  content: SequencingKataContent;
  nextKataSlug: null | string;
  onGraduate: () => void;
  passingScore: number;
  questionsPerAttempt: number;
}

export function SequencingPlayer({
  beltSlug,
  content,
  nextKataSlug,
  onGraduate,
  passingScore,
  questionsPerAttempt,
}: SequencingPlayerProps) {
  const [state, send] = useActor(sequencingMachine);
  const ctx: SequencingContext = state.context;
  const graduationSentRef = useRef(false);
  const submittedRef = useRef(false);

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
      submittedRef.current = false;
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

  const emptyBoard = { active: '', bench: [], deckCount: 0, discard: [], hand: [], prizes: 0 };

  return (
    <div className="max-w-4xl mx-auto py-8">
      <div className="text-sm text-content-muted mb-4">
        Scenario {ctx.currentQuestionIndex + 1} of {ctx.questions.length}
      </div>

      <p className="text-content-secondary mb-4">{question.setup}</p>

      <Board
        opponentBoard={emptyBoard}
        opponentHandCount={0}
        playerBoard={question.boardState}
      />

      {state.matches('presenting') && (
        <div className="mt-6">
          <h3 className="text-lg font-semibold text-content-primary mb-3">
            Tap actions in the correct order:
          </h3>

          {/* Selected order display */}
          {ctx.selectedOrder.length > 0 && (
            <div className="flex gap-2 mb-4 flex-wrap">
              {ctx.selectedOrder.map((actionId, i) => {
                const action = question.actions.find((a) => a.id === actionId);
                return (
                  <button
                    className="px-3 py-2 bg-brand/20 border border-brand rounded-lg text-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={submittedRef.current}
                    key={actionId}
                    onClick={() => send({ actionId, type: 'REMOVE_ACTION' })}
                  >
                    <span className="font-bold text-brand">{i + 1}</span>
                    {action?.text}
                    <span className="text-content-muted">×</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Available actions */}
          <div className="space-y-2">
            {question.actions
              .filter((a) => !ctx.selectedOrder.includes(a.id))
              .map((action) => (
                <button
                  className="w-full text-left p-3 border border-border rounded-lg hover:border-brand/50 hover:bg-brand/5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={submittedRef.current}
                  key={action.id}
                  onClick={() => send({ actionId: action.id, type: 'PLACE_ACTION' })}
                >
                  {action.text}
                </button>
              ))}
          </div>

          {ctx.selectedOrder.length === question.actions.length && (
            <button
              className="mt-4 px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={submittedRef.current}
              onClick={() => { submittedRef.current = true; send({ type: 'SUBMIT' }); }}
            >
              Submit Order
            </button>
          )}
        </div>
      )}

      {state.matches('feedback') && (
        <div className="mt-6 space-y-4">
          <div className={`p-4 rounded-lg ${ctx.lastAnswerCorrect ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
            <p className="text-sm font-medium mb-1">
              {ctx.lastAnswerCorrect ? '✅ Correct order!' : '❌ Incorrect order'}
            </p>
            <p className="text-sm text-content-secondary">{question.explanation}</p>
          </div>

          {!ctx.lastAnswerCorrect && (
            <div className="text-sm text-content-muted">
              <p className="font-medium mb-1">Correct order:</p>
              {[...question.actions]
                .sort((a, b) => a.correctPosition - b.correctPosition)
                .map((action, i) => (
                  <p key={action.id}>{i + 1}. {action.text}</p>
                ))}
            </div>
          )}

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
