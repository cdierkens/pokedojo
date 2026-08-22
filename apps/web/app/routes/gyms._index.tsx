import type { LoaderFunctionArgs } from 'react-router';

import { Link, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export default function GymsIndex() {
  const { gyms } = useLoaderData<typeof loader>();

  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      <h1 className="text-3xl font-bold text-content-primary mb-8">The Dojo</h1>
      <div className="space-y-6">
        {gyms.map(gym => (
          <div
            className={`rounded-xl border p-6 ${
              gym.unlocked
                ? 'bg-surface-raised border-border/50'
                : 'bg-surface-sunken border-border/30 opacity-60'
            }`}
            key={gym.slug}
          >
            <h2 className="text-xl font-semibold text-content-primary mb-2">{gym.title}</h2>
            <p className="text-content-secondary text-sm mb-4">{gym.description}</p>
            <div className="space-y-2">
              {gym.scenarios.map(scenario => (
                <Link
                  className="flex items-center gap-3 px-4 py-2 rounded-lg hover:bg-surface-sunken transition-colors"
                  key={scenario.slug}
                  to={`/gyms/${gym.slug}/${scenario.slug}`}
                >
                  <span className="text-content-subtle text-sm w-6">{scenario.order}</span>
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

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("dojo", request);
  return {
    gyms: [
      {
        description: 'Learn which cards work together and how they flow.',
        scenarios: [
          { completed: false, order: 1, slug: 'opening-hand-analysis', title: 'Opening Hand Analysis' },
          { completed: false, order: 2, slug: 'mid-turn-chain', title: 'Mid-Turn Chain' },
          { completed: false, order: 3, slug: 'recovery-chain', title: 'Recovery Chain' },
        ],
        slug: 'card-chain',
        title: 'Card Chain Gym',
        unlocked: true,
      },
    ],
  };
}

export function meta() {
  return buildMeta({
    description: "Interactive training scenarios to master Pokémon TCG decision-making in real game situations.",
    title: "The Dojo",
    url: `${SITE_URL}/gyms`,
  });
}
