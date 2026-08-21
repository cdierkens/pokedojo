import type { GymLeaderContext } from '@pokedojo/logic';
import type { GymLeaderContent } from '@pokedojo/types';

import { gymLeaderMachine } from '@pokedojo/logic';
import { Button } from '@pokedojo/ui';
import { useActor } from '@xstate/react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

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
      <div className="text-sm text-content-subtle mb-2">
        {content.title}
      </div>
      <div className="text-sm text-content-subtle mb-6">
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
          <Button
            className="border-status-positive/50 text-lg font-medium hover:bg-status-positive/10"
            disabled={answered}
            onClick={() => { setAnswered(true); onAnswer(Boolean(data.isTrue) === true); }}
            size="lg"
            type="button"
            variant="outline"
          >
            ✅ True
          </Button>
          <Button
            className="border-status-critical/50 text-lg font-medium hover:bg-status-critical/10"
            disabled={answered}
            onClick={() => { setAnswered(true); onAnswer(Boolean(data.isTrue) === false); }}
            size="lg"
            type="button"
            variant="outline"
          >
            ❌ False
          </Button>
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
            <Button
              className="w-full justify-start text-left font-normal"
              disabled={answered}
              key={i}
              onClick={() => { setAnswered(true); onAnswer(Boolean(choice.isCorrect)); }}
              type="button"
              variant="outline"
            >
              {String(choice.text ?? '')}
            </Button>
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
            <Button
              className="w-full justify-start text-left font-normal"
              disabled={answered}
              key={i}
              onClick={() => { setAnswered(true); onAnswer(Number(action.correctPosition) === 1); }}
              type="button"
              variant="outline"
            >
              {String(action.text ?? '')}
            </Button>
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
            <Button
              className="w-full justify-start text-left font-normal"
              disabled={answered}
              key={i}
              onClick={() => { setAnswered(true); onAnswer(Boolean(choice.isCorrect)); }}
              type="button"
              variant="outline"
            >
              {String(choice.text ?? '')}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  return <p className="text-content-subtle">Unknown format: {format}</p>;
}

function GymLeaderResults({ beltSlug, ctx, title }: { beltSlug: string; ctx: GymLeaderContext; title: string }) {
  const navigate = useNavigate();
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
          <p className="text-lg text-status-positive font-medium mb-4">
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

        <Button onClick={() => navigate(`/dojo/${beltSlug}`)} type="button">
          Back to Belt
        </Button>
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
