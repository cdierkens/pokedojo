import { useLoaderData, Link } from 'react-router';

export async function loader() {
  return {
    gyms: [
      {
        slug: 'card-chain',
        title: 'Card Chain Gym',
        description: 'Learn which cards work together and how they flow.',
        unlocked: true,
        scenarios: [
          { slug: 'opening-hand-analysis', title: 'Opening Hand Analysis', order: 1, completed: false },
          { slug: 'mid-turn-chain', title: 'Mid-Turn Chain', order: 2, completed: false },
          { slug: 'recovery-chain', title: 'Recovery Chain', order: 3, completed: false },
        ],
      },
    ],
  };
}

export default function GymsIndex() {
  const { gyms } = useLoaderData<typeof loader>();

  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      <h1 className="text-3xl font-bold text-content-primary mb-8">The Dojo</h1>
      <div className="space-y-6">
        {gyms.map(gym => (
          <div
            key={gym.slug}
            className={`rounded-xl border p-6 ${
              gym.unlocked
                ? 'bg-surface-100 border-border/50'
                : 'bg-surface-200 border-border/30 opacity-60'
            }`}
          >
            <h2 className="text-xl font-semibold text-content-primary mb-2">{gym.title}</h2>
            <p className="text-content-secondary text-sm mb-4">{gym.description}</p>
            <div className="space-y-2">
              {gym.scenarios.map(scenario => (
                <Link
                  key={scenario.slug}
                  to={`/gyms/${gym.slug}/${scenario.slug}`}
                  className="flex items-center gap-3 px-4 py-2 rounded-lg hover:bg-surface-200 transition-colors"
                >
                  <span className="text-content-muted text-sm w-6">{scenario.order}</span>
                  <span className="text-content-primary text-sm font-medium">{scenario.title}</span>
                  {scenario.completed && (
                    <span className="ml-auto text-status-positive">✓</span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
