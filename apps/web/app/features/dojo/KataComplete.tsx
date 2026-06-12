import { Link } from 'react-router';

interface KataCompleteProps {
  beltSlug: string;
  correctCount: number;
  graduated: boolean;
  nextKataSlug: null | string;
  totalCount: number;
}

export function KataComplete({ beltSlug, correctCount, graduated, nextKataSlug, totalCount }: KataCompleteProps) {
  const score = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="text-center max-w-md">
        <div className="text-5xl mb-4">{graduated ? '🎉' : '💪'}</div>
        <h2 className="text-2xl font-bold text-content-primary mb-2">
          {graduated ? 'Kata Graduated!' : 'Keep Training!'}
        </h2>
        <p className="text-content-secondary mb-4">
          You got {correctCount} of {totalCount} correct ({score}%)
        </p>
        {graduated ? (
          <p className="text-sm text-green-400 mb-6">
            ✓ You've graduated this kata
          </p>
        ) : (
          <p className="text-sm text-content-muted mb-6">
            You need 80% to graduate. Try again!
          </p>
        )}

        <div className="flex gap-3 justify-center">
          {graduated && nextKataSlug ? (
            <Link
              className="px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors"
              to={`/dojo/${beltSlug}/${nextKataSlug}`}
            >
              Next Kata →
            </Link>
          ) : null}
          <Link
            className="px-6 py-3 bg-surface-secondary text-content-primary rounded-lg font-medium hover:bg-surface-secondary/80 transition-colors"
            to={`/dojo/${beltSlug}`}
          >
            Back to Belt
          </Link>
        </div>
      </div>
    </div>
  );
}
