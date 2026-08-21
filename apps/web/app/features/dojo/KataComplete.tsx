import { Button } from '@pokedojo/ui';
import { useNavigate } from 'react-router';

interface KataCompleteProps {
  beltSlug: string;
  correctCount: number;
  graduated: boolean;
  nextKataSlug: null | string;
  totalCount: number;
}

export function KataComplete({ beltSlug, correctCount, graduated, nextKataSlug, totalCount }: KataCompleteProps) {
  const navigate = useNavigate();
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
          <p className="text-sm text-status-positive mb-6">
            ✓ You've graduated this kata
          </p>
        ) : (
          <p className="text-sm text-content-subtle mb-6">
            You need 80% to graduate. Try again!
          </p>
        )}

        <div className="flex gap-3 justify-center">
          {graduated && nextKataSlug ? (
            <Button onClick={() => navigate(`/dojo/${beltSlug}/${nextKataSlug}`)} type="button">
              Next Kata →
            </Button>
          ) : null}
          <Button onClick={() => navigate(`/dojo/${beltSlug}`)} type="button" variant="outline">
            Back to Belt
          </Button>
        </div>
      </div>
    </div>
  );
}
