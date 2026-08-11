import type { GymLeaderContext } from '@pokedojo/logic';
import type { GymLeaderContent } from '@pokedojo/types';

import { gymLeaderMachine } from '@pokedojo/logic';
import { useActor } from '@xstate/react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';

interface GymLeaderPartProps {
  content: unknown;
  format: string;
  onAnswer: (correct: boolean) => void;
}

interface GymLeaderPlayerProps {
  beltSlug: string;
  content: GymLeaderContent;
  onComplete: (passed: boolean) => void;
}

export function GymLeaderPlayer({ beltSlug, content, onComplete }: GymLeaderPlayerProps) {
  const [state, send] = useActor(gymLeaderMachine);
  const ctx: GymLeaderContext = state.context;

  useEffect(() => {
    send({ gymLeader: { ...content, parts: [...content.parts] }, type: 'START' });
  }, [send, content]);

  useEffect(() => {
    if (state.matches('results')) {
      onComplete(ctx.passed);
    }
  }, [state.value, ctx.passed, onComplete]);

  if (state.matches('idle')) return null;

  if (state.matches('results')) {
    return <GymLeaderResults beltSlug={beltSlug} ctx={ctx} title={content.title} />;
  }

  const part = ctx.parts[ctx.currentPartIndex];
  if (!part) return null;

  return (
    <div className="max-w-2xl mx-auto py-8">
      <div className="text-sm text-content-muted mb-2">
        {content.title}
      </div>
      <div className="text-sm text-content-muted mb-6">
        Part {ctx.currentPartIndex + 1} of {ctx.parts.length}
      </div>

      <GymLeaderPart
        content={part.content}
        format={part.format}
        onAnswer={(correct: boolean) => send({ correct, type: 'ANSWER_PART' })}
      />
    </div>
  );
}

function GymLeaderPart({ content, format, onAnswer }: GymLeaderPartProps) {
  const data = toRecord(content);
  const [answered, setAnswered] = useState(false);

  useEffect(() => {
    setAnswered(false);
  }, [format, content]);

  if (format === 'true-false') {
    return (
      <div>
        <h2 className="text-xl font-semibold text-content-primary mb-6">
          {String(data.statement ?? '')}
        </h2>
        <div className="flex gap-4 justify-center">
          <button
            className="px-8 py-4 border border-green-500/50 rounded-lg text-lg font-medium hover:bg-green-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={answered}
            onClick={() => { setAnswered(true); onAnswer(Boolean(data.isTrue) === true); }}
          >
            ✅ True
          </button>
          <button
            className="px-8 py-4 border border-red-500/50 rounded-lg text-lg font-medium hover:bg-red-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={answered}
            onClick={() => { setAnswered(true); onAnswer(Boolean(data.isTrue) === false); }}
          >
            ❌ False
          </button>
        </div>
      </div>
    );
  }

  if (format === 'quiz') {
    const choices = Array.isArray(data.choices) ? data.choices : [];
    return (
      <div>
        <h2 className="text-xl font-semibold text-content-primary mb-6">
          {String(data.question ?? '')}
        </h2>
        <div className="space-y-3">
          {choices.map((choice: Record<string, unknown>, i: number) => (
            <button
              className="w-full text-left p-4 border border-border rounded-lg hover:border-brand/50 hover:bg-brand/5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={answered}
              key={i}
              onClick={() => { setAnswered(true); onAnswer(Boolean(choice.isCorrect)); }}
            >
              {String(choice.text ?? '')}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (format === 'sequencing') {
    // Simplified: show actions, ask if user can identify correct first action
    const actions = Array.isArray(data.actions) ? data.actions : [];
    return (
      <div>
        <h2 className="text-xl font-semibold text-content-primary mb-6">
          What should you do first?
        </h2>
        <div className="space-y-3">
          {actions.map((action: Record<string, unknown>, i: number) => (
            <button
              className="w-full text-left p-4 border border-border rounded-lg hover:border-brand/50 hover:bg-brand/5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={answered}
              key={i}
              onClick={() => { setAnswered(true); onAnswer(Number(action.correctPosition) === 1); }}
            >
              {String(action.text ?? '')}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (format === 'decision') {
    // Simplified single-step decision
    const choices = Array.isArray(data.choices) ? data.choices : [];
    return (
      <div>
        <h2 className="text-xl font-semibold text-content-primary mb-6">
          {String(data.question ?? '')}
        </h2>
        <div className="space-y-3">
          {choices.map((choice: Record<string, unknown>, i: number) => (
            <button
              className="w-full text-left p-4 border border-border rounded-lg hover:border-brand/50 hover:bg-brand/5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={answered}
              key={i}
              onClick={() => { setAnswered(true); onAnswer(Boolean(choice.isCorrect)); }}
            >
              {String(choice.text ?? '')}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return <p className="text-content-muted">Unknown format: {format}</p>;
}

function GymLeaderResults({ beltSlug, ctx, title }: { beltSlug: string; ctx: GymLeaderContext; title: string }) {
  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="text-center max-w-md">
        <div className="text-5xl mb-4">{ctx.passed ? '🏆' : '💪'}</div>
        <h2 className="text-2xl font-bold text-content-primary mb-2">
          {ctx.passed ? `${title} — Passed!` : `${title} — Not Yet`}
        </h2>
        <p className="text-content-secondary mb-4">
          {ctx.correctCount} of {ctx.parts.length} correct
        </p>

        {ctx.passed && (
          <p className="text-lg text-green-400 font-medium mb-4">
            🏅 You earned your White Belt!
          </p>
        )}

        <div className="space-y-2 mb-6">
          {ctx.partResults.map((correct, i) => (
            <div className="flex items-center gap-3 justify-center" key={i}>
              <span>{correct ? '✅' : '❌'}</span>
              <span className="text-sm text-content-secondary">Part {i + 1}</span>
            </div>
          ))}
        </div>

        <Link
          className="px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors inline-block"
          to={`/dojo/${beltSlug}`}
        >
          Back to Belt
        </Link>
      </div>
    </div>
  );
}

function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value));
  }
  return {};
}
