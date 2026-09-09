import type { Belt, UserBeltProgress } from '@pokedojo/types';

import { Link } from 'react-router';

interface BeltOverviewProps {
  belts: readonly Belt[];
  progress: Record<string, UserBeltProgress>;
}

const BELT_COLORS: Record<string, string> = {
  black: 'border-gray-900 bg-gray-900/20',
  blue: 'border-blue-500 bg-blue-500/10',
  green: 'border-green-500 bg-green-500/10',
  orange: 'border-orange-500 bg-orange-500/10',
  white: 'border-gray-300 bg-white/10',
  yellow: 'border-yellow-500 bg-yellow-500/10',
};

export function BeltOverview({ belts, progress }: BeltOverviewProps) {
  return (
    <div className="max-w-2xl mx-auto py-8">
      <h1 className="text-3xl font-bold text-content-primary mb-2">The Dojo</h1>
      <p className="text-content-secondary mb-8">
        Master competitive Pokémon TCG through interactive training.
      </p>

      <div className="space-y-4">
        {belts.map((belt) => {
          const beltProgress = progress[belt.slug];
          const isLocked = belt.order > 1 && !beltProgress;
          const earned = beltProgress?.beltEarned ?? false;
          const graduatedCount = beltProgress?.graduatedKatas.length ?? 0;
          const colorClass = BELT_COLORS[belt.slug] ?? 'border-border bg-surface-raised';

          return (
            <div key={belt.slug}>
              {isLocked ? (
                <div className={`border-2 ${colorClass} rounded-xl p-6 opacity-50`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-semibold text-content-primary">
                        🔒 {belt.name}
                      </h3>
                      <p className="text-sm text-content-subtle">{belt.description}</p>
                    </div>
                    <span className="text-xs text-content-subtle uppercase">Coming soon</span>
                  </div>
                </div>
              ) : (
                <Link
                  className={`block border-2 ${colorClass} rounded-xl p-6 hover:ring-2 hover:ring-brand/50 transition-all`}
                  to={`/dojo/${belt.slug}`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-semibold text-content-primary">
                        {earned ? '🏅' : '⚪'} {belt.name}
                      </h3>
                      <p className="text-sm text-content-subtle">{belt.description}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-sm text-content-secondary">
                        {graduatedCount}/{belt.kataRefs.length} katas
                      </span>
                      {earned && (
                        <p className="text-xs text-status-positive">Belt earned ✓</p>
                      )}
                    </div>
                  </div>
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
