---
name: xstate-scenarios
description: Use when building or modifying XState state machines for training scenarios in The Lab
---

# XState Scenarios

XState state machine patterns for the PokeDojo training simulator.

> **Status:** XState is not yet installed. This skill provides forward-looking guidance for when it is added. Check `docs/agents/version-baseline.md` for the installed version before writing code.

## When to activate

- Building or modifying training **Scenarios** in **The Lab**
- Designing state machines for **Gyms** or **Jump Start** flows
- Modeling board state, decision points, or win/loss conditions
- Integrating state machines with Remix routes

## Domain Context

Read `CONTEXT.md` for domain language:
- **Gym:** A learning module within The Lab
- **Jump Start:** The onboarding path using interactive Scenarios
- **Scenario:** A board-state decision point teaching game algorithms
- **The Lab:** The training hub (Remix-based simulator)

## Machine Design Patterns

### Core Structure

```ts
import { createMachine, assign } from 'xstate';

const scenarioMachine = createMachine({
  id: 'scenario',
  initial: 'setup',
  context: {
    // Board state, hand, prizes, etc.
  },
  states: {
    setup: {
      on: { START: 'playing' }
    },
    playing: {
      // Decision states
    },
    resolved: {
      type: 'final'
    }
  }
});
```

### Scenario State Patterns

**Board State Representation:**
- Model the board as immutable context, not component state
- Use `assign` for transitions that modify board state
- Keep context serializable for hydration/persistence

**Decision Point Modeling:**
```ts
playing: {
  initial: 'chooseAction',
  states: {
    chooseAction: {
      on: {
        ATTACK: { target: 'resolveAttack', guard: 'canAttack' },
        RETREAT: { target: 'resolveRetreat', guard: 'canRetreat' },
        USE_ITEM: { target: 'resolveItem', guard: 'hasItem' }
      }
    },
    resolveAttack: {
      // Resolve logic, then transition back
    }
  }
}
```

**Win/Loss Conditions:**
- Use guards to check prize count, active Pokemon KO'd, deck-out
- Transition to `final` states when conditions met
- Emit events for UI to show results

### Actor Patterns

**Spawning Child Machines:**
```ts
// Parent machine spawns child for each player
context: ({ spawn }) => ({
  player1: spawn(playerMachine, { id: 'player1' }),
  player2: spawn(playerMachine, { id: 'player2' })
})
```

**Communication Between Machines:**
- Use `sendTo` for parent-to-child communication
- Use `raise` for internal events
- Children report state changes via context updates

## Remix Integration

### Server-Side Machine State

```ts
// In a Remix loader
export async function loader({ request }: LoaderFunctionArgs) {
  const scenario = await getScenarioFromDb(request);
  return json({
    scenario,
    initialState: scenarioMachine.initialState
  });
}
```

### Client-Side Hydration

```tsx
// In a Remix route component
import { useMachine } from '@xstate/react';

export default function ScenarioRoute() {
  const { scenario, initialState } = useLoaderData<typeof loader>();
  const [state, send] = useMachine(scenarioMachine, {
    state: initialState // Hydrate from server
  });

  return <ScenarioUI state={state} send={send} />;
}
```

### Persisting Machine State

- Serialize `state` to hidden form fields or URL params
- On form submission, reconstruct state from serialized data
- Use Remix actions to persist progress to DB

## SDLC Alignment

All XState work must follow the PokeDojo SDLC:
1. **PRD:** Define the scenario's learning objective
2. **Issues:** Break into vertical slices
3. **Spec:** Define the machine's states, events, guards, and context shape
4. **Implement:** Write behavioral tests for the machine, then implement

## References

- `docs/agents/version-baseline.md` — installed XState version
- `CONTEXT.md` — domain language
- `docs/sdlc.md` — engineering workflow
- `docs/adr/` — architectural decisions
