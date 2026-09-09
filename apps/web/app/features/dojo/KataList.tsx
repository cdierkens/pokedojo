import type { Belt, Kata, UserBeltProgress } from '@pokedojo/types';

import { Link } from 'react-router';

interface KataListProps {
  belt: Belt;
  katas: readonly Kata[];
  progress: null | UserBeltProgress;
}

const FORMAT_LABELS: Record<string, string> = {
  'decision': '🎯 Decision',
  'quiz': '❓ Quiz',
  'sequencing': '📋 Sequencing',
  'true-false': '✅ True/False',
};

export function KataList({ belt, katas, progress }: KataListProps) {
  const graduatedKatas = new Set(progress?.graduatedKatas ?? []);
  const highestUnlocked = progress?.highestUnlocked ?? 1;
  const gymLeaderUnlocked = graduatedKatas.size >= belt.requiredGraduations;

  return (
    <div className="max-w-2xl mx-auto py-8">
      <Link className="text-sm text-content-subtle hover:text-content-secondary mb-4 inline-block" to="/dojo">
        ← Back to Dojo
      </Link>

      <h1 className="text-3xl font-bold text-content-primary mb-2">{belt.name}</h1>
      <p className="text-content-secondary mb-6">{belt.description}</p>

      <div className="space-y-3">
        {katas.map((kata) => {
          const isGraduated = graduatedKatas.has(kata.slug);
          const isUnlocked = kata.order <= highestUnlocked;
          const isCurrent = kata.order === highestUnlocked && !isGraduated;

          return (
            <div key={kata.slug}>
              {isUnlocked ? (
                <Link
                  className={`block border rounded-lg p-4 transition-all ${
                    isCurrent
                      ? 'border-brand bg-brand/5 ring-1 ring-brand/30'
                      : isGraduated
                      ? 'border-status-positive/30 bg-status-positive/5'
                      : 'border-border hover:border-brand/50'
                  }`}
                  to={`/dojo/${belt.slug}/${kata.slug}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-lg">
                        {isGraduated ? '✅' : isCurrent ? '👉' : '⚪'}
                      </span>
                      <div>
                        <h3 className="font-medium text-content-primary">{kata.title}</h3>
                        <span className="text-xs text-content-subtle">
                          {FORMAT_LABELS[kata.format] ?? kata.format}
                        </span>
                      </div>
                    </div>
                    {isGraduated && (
                      <span className="text-xs text-status-positive">Graduated</span>
                    )}
                  </div>
                </Link>
              ) : (
                <div className="border border-border/50 rounded-lg p-4 opacity-40">
                  <div className="flex items-center gap-3">
                    <span className="text-lg">🔒</span>
                    <div>
                      <h3 className="font-medium text-content-primary">{kata.title}</h3>
                      <span className="text-xs text-content-subtle">
                        {FORMAT_LABELS[kata.format] ?? kata.format}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Gym Leader */}
        <div className="mt-6 pt-6 border-t border-border">
          {gymLeaderUnlocked ? (
            <Link
              className="block border-2 border-status-caution/50 bg-status-caution/5 rounded-xl p-5 hover:ring-2 hover:ring-status-caution/30 transition-all"
              to={`/dojo/${belt.slug}/gym-leader`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">⚔️</span>
                  <div>
                    <h3 className="font-bold text-content-primary">Gym Leader: The Foundation Test</h3>
                    <span className="text-xs text-content-subtle">5-part capstone challenge</span>
                  </div>
                </div>
                {progress?.gymLeaderPassed && (
                  <span className="text-sm text-status-positive font-medium">Passed ✓</span>
                )}
              </div>
            </Link>
          ) : (
            <div className="border-2 border-border/50 rounded-xl p-5 opacity-40">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🔒</span>
                <div>
                  <h3 className="font-bold text-content-primary">Gym Leader: The Foundation Test</h3>
                  <span className="text-xs text-content-subtle">
                    Graduate {belt.requiredGraduations} katas to unlock ({graduatedKatas.size}/{belt.requiredGraduations})
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
