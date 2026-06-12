# The Dojo — Content Outline

> **Status:** Brainstorm / Idea Capture  
> **Last updated:** 2026-06-11  
> **Related:** Issue #111, `docs/superpowers/specs/2026-05-19-pokedojo-mvp-design.md`

---

## What This Is

An inventory of small interactive training exercises ("katas") for the paid Dojo tier. Each kata teaches one discrete competitive skill through active practice — not reading.

**Design philosophy:** Duolingo-style atomic lessons. 2-minute exercises, not 20-minute lectures. Variety of modalities keeps engagement high.

---

## What's Already Built

| Kata Type | Status | Schema | Location |
|-----------|--------|--------|----------|
| **Decision Trainer** — Multi-step "what do you play next?" with board state | Working (1 seed scenario) | `DecisionScenarioSchema` | `packages/types`, `packages/logic/scenario-machine` |
| **Pro Replay** — Guess the pro's next action from a real tournament turn | Working (1 seed scenario) | `ProReplayScenarioSchema` | `packages/types/pro-replay`, `packages/logic/pro-replay-machine` |

Both use XState machines in `packages/logic/src/scenario-player/` and render via `apps/web/app/features/scenario-player/`.

---

## Progression Model

> **Core insight:** Real games require ALL techniques simultaneously. You don't "finish sequencing" then "learn prize mapping." Belts mix techniques at each skill level, ramping difficulty holistically.

### Structure

```
Belt (skill level)
 └── Mixed katas across ALL techniques at that difficulty
      └── Gym Leader (capstone challenge combining that Belt's skills)
```

### Belt Levels (draft)

| Belt | Focus | Techniques Mixed | Gym Leader Concept |
|------|-------|-----------------|-------------------|
| **White** | Foundations | First-turn rules, basic card recall, simple sequencing, single-step decisions | "Can you play a legal, logical turn 1?" |
| **Yellow** | Core Competence | Damage math, evo lines, energy attachment, 2-step sequencing, basic prize math | "Execute a clean 3-turn game plan" |
| **Green** | Game Awareness | Board reading, outs calculation, gust timing, resource counting, interaction rulings | "Read the board and find the optimal play under uncertainty" |
| **Blue** | Pressure & Adaptation | Timed drills, matchup adaptation, probability decisions, discard choices, opponent prediction | "Make good decisions fast — clock is ticking" |
| **Red** | Tournament Ready | Meta calls, Bo3 adaptation, complex multi-turn prize maps, tilt recovery, endgame sequencing | "Win a simulated Bo3 against a pro line" |
| **Black** | Mastery | Everything at max difficulty, novel board states, edge-case rulings, speed + accuracy combined | "The Gym Leader gauntlet" |

### Gym Leaders

Each Belt culminates in a **Gym Leader** — a multi-part capstone challenge that:
- Combines katas from multiple techniques learned at that Belt
- Is NOT just a harder version of one kata — it's a mini-scenario requiring multiple skills
- Has pass/fail (you earn the Belt or retry)
- Could be themed (named characters? archetype-based challenges?)

### What This Means for Data Model

- Katas are tagged with **Technique** AND **Belt level**
- Progression is tracked per-Belt (not per-Technique)
- Gym Leaders are special scenario-type katas that gate Belt advancement
- A player at "Green Belt" has access to White + Yellow + Green katas freely
- Within a Belt, ordering can be flexible (do katas in any order) or guided (recommended path)

---

## Techniques (Skill Taxonomy)

Each kata belongs to a Technique (what it trains) AND a Belt (difficulty level).

## Kata Ideas (Unbuilt)

### 🎯 Sequencing Katas

**Concept:** Turn sequencing is THE fundamental skill gap. Most players play cards in suboptimal order.

| Kata | Format | Description |
|------|--------|-------------|
| **Order the Turn** | Drag-and-drop ordering | Given a hand + board, arrange 4-6 actions in optimal sequence. Score based on order. |
| **Thin Before Draw** | Multiple choice | "Which card do you play first?" scenarios focused on the thin→draw principle |
| **Ability Ordering** | Sequence puzzle | Multiple abilities available — which order matters and why? |
| **What Comes Next** | Fill-in-the-gap | Mid-turn sequence with one step missing — pick what goes in the blank |

**Key teaching:** Items before Supporters. Search before draw. Abilities that give info before abilities that commit resources.

---

### 🗺️ Prize Mapping Katas

**Concept:** Planning your KO path across multiple turns.

| Kata | Format | Description |
|------|--------|-------------|
| **Plot the Path** | Interactive board | Given both board states, plan a 3-turn KO sequence (which targets, in what order) |
| **2-2-2 vs 3-2-1** | Multiple choice | Identify which prize trade pattern is optimal given the board |
| **Disrupt Their Map** | Decision scenario | Opponent has an obvious prize path — find the play that breaks it |
| **Prize Check** | Quick recall | "You've taken 3 prizes, what could be prized?" (based on cards not seen) |

**Key teaching:** Prize math drives every mid-game decision. Plan KOs backwards from 6.

---

### 🃏 Card Knowledge Katas

**Concept:** Fast recall of meta-relevant card text, interactions, weaknesses.

| Kata | Format | Description |
|------|--------|-------------|
| **Name the Ability** | Flashcard | Show card art → recall ability name + effect |
| **Spot the Weakness** | Quick quiz | "What type is X weak to?" for top meta Pokémon |
| **Attack Math** | Calculator | "How much damage does X do to Y with Z energy?" (modifiers, weakness) |
| **What Does It Do?** | Matching | Match card names to their effects (Trainer/Item focus) |
| **Meta Top 20** | Spaced repetition | Rotating flashcards for the current format's most-played cards |

**Key teaching:** Fast card recall removes decision-time pressure at tournaments.

---

### 📏 Rules Katas

**Concept:** The rules are specific and often misplayed, even at high levels.

| Kata | Format | Description |
|------|--------|-------------|
| **First Turn Rules** | True/false drill | "Can you [action] on your first turn going first/second?" |
| **Between Turns** | Ordering | What happens between turns? (Poison → Burn → special conditions check order) |
| **Ability Timing** | Scenario | "When can you use this ability?" (before attach? after supporter?) |
| **One Per Turn** | Quick quiz | "Which of these are limited to once per turn?" (Supporter, Energy, Stadium, etc.) |
| **Edge Cases** | Scenario | Rare but tournament-relevant: "What happens when both players deck out simultaneously?" |

**Key teaching:** Rules mastery = fewer judge calls, fewer misplays under pressure.

---

### 🔍 Board Reading Katas

**Concept:** Extracting information from the visible game state.

| Kata | Format | Description |
|------|--------|-------------|
| **Name the Archetype** | Multiple choice | See opponent's board after turn 2 → identify their deck |
| **Predict Their Play** | Decision scenario | Given opponent's known cards + board, what will they do next turn? |
| **Count the Outs** | Calculation | "How many cards in your deck can solve this situation?" |
| **Threat Assessment** | Ranking | Rank opponent's bench Pokémon by threat level (who to gust) |
| **Hidden Info** | Deduction | "Based on what they've played + discarded, what's likely in hand?" |

**Key teaching:** Reading the board is the difference between reactive and proactive play.

---

### 🏗️ Deck Building Katas

**Concept:** Understanding ratios, consistency, and slot allocation.

| Kata | Format | Description |
|------|--------|-------------|
| **Spot the Problem** | Deck audit | Given a 60-card list, identify the consistency flaw |
| **What's the Ratio?** | Fill-in | "A standard draw engine needs ___ Supporters and ___ draw Items" |
| **Cut One** | Decision | "This deck is 61 cards. Which one do you cut and why?" |
| **Tech or Trim** | Scenario | "Meta shifted — do you add a tech card or improve consistency?" |
| **Skeleton Builder** | Drag-and-drop | Build a deck skeleton by filling role slots (attacker, draw, search, etc.) |

**Key teaching:** Deck building is constrained optimization — every slot has opportunity cost.

---

### 🎮 Match Management Katas

**Concept:** Meta-game skills beyond the cards themselves.

| Kata | Format | Description |
|------|--------|-------------|
| **Clock Awareness** | Timed scenario | "3 minutes left, you're down a prize. Do you play fast or scoop?" |
| **ID or Play?** | Scenario | Tournament standings math — "Should you intentional draw into cut?" |
| **Tilt Recovery** | Reflection | "You just lost game 1 in a bad way. What do you do in the 3-minute break?" |
| **Bo3 Strategy** | Decision | "You won game 1. Do you change your approach for game 2?" |

**Key teaching:** Tournament success requires skills beyond just playing cards.

---

### ⚡ Damage Math Katas

**Concept:** Fast damage calculation under pressure — the mental math that wins games.

| Kata | Format | Description |
|------|--------|-------------|
| **What's the Damage?** | Timed calculation | Show an attack, board state (energy attached, modifiers, tools), opponent's active — calculate exact damage. Clock pressure. |
| **Weakness/Resistance Check** | Timed quiz | "X attacks Y. Apply weakness/resistance. Final damage?" |
| **Bench Snipe Math** | Timed | "Attack does 20 to each bench. Opponent has 5 benched — which ones get KO'd?" |
| **OHKO or 2HKO?** | Quick decision | "Can you one-shot this Pokémon? If not, how many hits?" Factor in HP, modifiers, tools. |
| **Overkill Check** | Efficiency | "Is this attack wasting damage? Should you target something else?" |

**Key teaching:** Fast damage math = faster turns = better time management = fewer misplays under clock.

---

### 🧩 Interaction & Ruling Katas

**Concept:** True/false and scenario-based questions about card interactions, effects, and edge cases that come up in real matches.

| Kata | Format | Description |
|------|--------|-------------|
| **Does It Apply?** | True/False scenario | "Mega Starmie uses its attack. Opponent has Shaymin-EX on bench. Does the bench damage still apply?" (test specific card interaction knowledge) |
| **Ability vs Effect** | True/False | "This Pokémon's ability says X. Does it work through [specific blocker]?" |
| **End of Turn** | Scenario | "Poison damage is applied between turns. Does this KO happen before or after the opponent draws?" |
| **Rule of One** | True/False | "Can you play a second Stadium if your Stadium is already in play?" |
| **VSTAR Power** | Scenario | "You already used a VSTAR Power this game. Can you use a different one?" |
| **Item Lock** | Scenario | "Opponent's Pokémon blocks items. Which of these cards can you still play?" |

**Key teaching:** Ruling confidence = no judge calls, no hesitation, no giving away free wins to rules sharks.

---

### 📖 Card Recall Katas (Meta-Relevant)

**Concept:** Rapid recall of the most-played cards in current Standard. Not ALL cards — just the ones you'll face at every tournament.

| Kata | Format | Description |
|------|--------|-------------|
| **Type Weakness** | Timed flashcard | "What type is Latias ex weak to?" Focus on top 20 meta attackers. |
| **HP Recall** | Flashcard | "What's the HP of [meta Pokémon]?" Matters for damage math. |
| **Retreat Cost** | Flashcard | "What's the retreat cost of X?" Matters for gust/trap decisions. |
| **Ability Recall** | Fill-in | "Lumineon V's ability does ___" (free effect knowledge) |
| **Attack Cost** | Matching | Match attackers to their energy requirements (matters for accel planning) |
| **Stage Check** | Quick quiz | "Is Charizard ex a Stage 1 or Stage 2?" (matters for setup speed assessment) |

**Key teaching:** If you have to read your opponent's cards, you're already behind. Know the meta cold.

---

### 📜 Card Text Katas

**Concept:** Precise card text comprehension — knowing *exactly* what a card says, not what you think it says.

| Kata | Format | Description |
|------|--------|-------------|
| **Quote the Card** | Fill-in-the-blank | Show a card, blank out a key phrase — fill it in exactly. Tests precise text recall. |
| **Spot the Difference** | Multiple choice | Two similar wordings — which one is the actual card text? (e.g., "up to 2" vs "exactly 2") |
| **Damage or Effect?** | Classification | "This attack does 120 and discards an energy from the opponent. Which part is damage and which is an effect?" Matters for interactions with blockers/modifiers. |
| **Blocked or Not?** | Scenario | "Manaphy's ability prevents bench damage. Does this attack's 'place 3 damage counters' get blocked?" (placing counters ≠ doing damage) |
| **Mandatory vs Optional** | True/False | "Does this card say 'you may' or is the effect mandatory?" Misreading this costs games. |
| **Self vs Opponent** | Quick quiz | "Boss's Orders: does it say 'your opponent's' or 'a'?" Precision matters for target selection. |

**Key teaching:** Card text is law. "Damage" vs "place damage counters" vs "effect of an attack" are mechanically different. Knowing the distinction is the difference between a correct and incorrect ruling.

---

### 🧬 Evolution Line Katas

**Concept:** Know who evolves into what, what stage they are, and what the optimal line looks like.

| Kata | Format | Description |
|------|--------|-------------|
| **Complete the Line** | Fill-in | "Charcadet → ___ → Armarouge ex" — name the missing stage |
| **How Many Stages?** | Quick quiz | "How many evolution stages to get Gardevoir ex into play?" |
| **Rare Candy Eligible?** | True/False | "Can you Rare Candy into this Pokémon?" (Stage 2 only, not Stage 1) |
| **Split Evolutions** | Multiple choice | "Kirlia evolves into ___ or ___" — know the branching lines |
| **Speed vs Stage** | Decision | "Your deck runs a Stage 2 line. You have Rare Candy and the Stage 1. Which path?" |
| **Line Thickness** | Ratio quiz | "You run a Stage 2 attacker. What's a standard line count? 4-3-3? 4-2-3? 3-1-3?" |

**Key teaching:** Evolution line knowledge drives setup decisions, search priorities, and bench planning from turn 1.

---

### 🎯 Search & Discard Decision Katas

**Concept:** Every search card forces a decision. Every discard cost forces a sacrifice. These micro-decisions compound.

| Kata | Format | Description |
|------|--------|-------------|
| **What Do You Search?** | Decision scenario | You play Ultra Ball. Your deck has 40 cards left. Given your board + hand + game state — what do you get? |
| **What Do You Pitch?** | Discard selection | Ultra Ball / Quick Ball costs discards. Given your hand of 7, which 2 do you discard and why? |
| **Thinning Awareness** | Calculation | "You've played 3 Ultra Ball, 2 Nest Ball, drawn 15. How many Pokémon could be left in deck?" |
| **Research vs Iono** | Decision | "You have both supporters in hand. 4 prizes left for each. Which do you play and why?" |
| **Dead Cards** | Identification | "Which cards in your hand are now dead (unplayable/useless) given the board state?" |

**Key teaching:** Search decisions are the highest-leverage micro-plays. Searching for the wrong card is invisible but costs games.

---

### 🔋 Energy Attachment Katas

**Concept:** You get ONE manual energy attachment per turn. Where it goes is permanent and often game-deciding.

| Kata | Format | Description |
|------|--------|-------------|
| **Who Gets the Energy?** | Decision | 3 Pokémon in play, one energy in hand. Each has a different attack threshold. Who gets it? |
| **Acceleration Planning** | Sequence | "You have an energy accelerator. What's the optimal energy distribution over 3 turns?" |
| **Retreat Cost Tax** | Calculation | "If you attach here, can you still retreat next turn if needed?" |
| **Energy Denial** | Scenario | "Opponent can discard your energy next turn. Do you attach to your main attacker or hold?" |

**Key teaching:** Energy is the rarest resource. Misplacing one attachment can cost you a turn of tempo you never recover.

---

### 🪤 Gust & Targeting Katas

**Concept:** When to use Boss's Orders / gust effects, and what to drag up.

| Kata | Format | Description |
|------|--------|-------------|
| **Gust or Build?** | Decision | You have Boss's Orders and a setup Supporter. Board state given — which do you play? |
| **Target Priority** | Ranking | Opponent has 4 benched Pokémon. Rank them: which do you gust and why? |
| **Trap Play** | Scenario | "Drag up their high-retreat Pokémon with no energy to stall them. When is this correct vs wrong?" |
| **Gust Counting** | Recall | "You've used 2 Boss's Orders. How many remain in deck? Should you save the last one for the final KO?" |
| **Early Gust vs Late Gust** | Timing decision | "Taking a cheap KO now vs saving gust for their main attacker later" |

**Key teaching:** Gust effects are the most powerful plays in the game. Timing them is what separates good from great.

---

### 🏦 Resource Management Katas

**Concept:** Knowing what's left in your deck, when you're overcommitting, when to conserve.

| Kata | Format | Description |
|------|--------|-------------|
| **Deck Awareness** | Calculation | "You've drawn 20, discarded 8, prized 6. What's the remaining deck composition?" |
| **Over-Extension** | Scenario | "You can bench 3 more Pokémon. Should you? (Opponent plays board wipe next turn)" |
| **Supporter Rationing** | Decision | "3 Supporters left in deck, 4 turns left in the game. How aggressive should your draws be?" |
| **Win-by-Deckout Check** | Calculation | "Both players are low on cards. Who decks out first at current draw rates?" |
| **Recovery vs Fresh** | Decision | "Play a recovery card to get back resources, or draw into new ones?" |

**Key teaching:** Resources are finite. Every "draw 7" thins your deck. Awareness of what's left drives every late-game play.

---

### 🚪 Opening & Setup Katas

**Concept:** The first 2 turns decide 60% of games. Opening decisions are trainable.

| Kata | Format | Description |
|------|--------|-------------|
| **Keep or Mulligan?** | Decision | Show a 7-card opening hand for a specific deck. Keep or mulligan? |
| **Lead Selection** | Decision | "You have 3 Basic Pokémon in your opening hand. Which goes Active?" |
| **Going First vs Second** | Decision | "You won the flip. Given your hand and deck archetype, do you go first or second?" |
| **Turn 1 Priority** | Sequencing | "You go first with this hand. Sequence your entire turn optimally." |
| **Bench Planning** | Decision | "Turn 1, 3 basics in hand. How many do you bench and which do you hold?" |

**Key teaching:** Opening decisions are high-volume and high-impact — you make them EVERY game. Most players autopilot them.

---

### 🔄 Adaptation & Matchup Katas

**Concept:** Adjusting your strategy based on what you're facing.

| Kata | Format | Description |
|------|--------|-------------|
| **Matchup ID → Game Plan** | Decision tree | "You identify opponent as Charizard. What's your game plan in 3 bullet points?" |
| **Tech Card Moment** | Scenario | "You run a 1-of tech. Board state shows it's relevant NOW. Do you search for it or prioritize setup?" |
| **Shift Aggression** | Decision | "You're in a bad matchup. Do you play fast/aggressive or slow/conservative?" |
| **Bo3 Adaptation** | Scenario | "You lost game 1 because of X. What do you change for game 2? (Nothing / tempo / target priority)" |
| **Meta Read** | Prediction | "Tournament round 4 — you've faced 2 Charizard, 1 Dragapult. What do you expect in round 5?" |

**Key teaching:** The best players don't play the same way every game. They adapt in real-time based on information.

---

### ⏱️ Timed Pressure Katas

**Concept:** All the above katas but with a clock. Tournament games have 50-minute time limits. Speed matters.

| Kata | Format | Description |
|------|--------|-------------|
| **Speed Round** | Any kata, timed | Any kata type but you have 10 seconds per question. Simulates tournament pace. |
| **Turn Under Pressure** | Full turn sim | "You have 90 seconds. Make all your plays for this turn." Full board, all options. |
| **Clock Decision** | Scenario | "8 minutes left. You're up a prize. Do you play it out or play slow to run clock?" |
| **Sudden Death** | Scenario | "Time is called. You're in +3 turns. What changes about your strategy?" |

**Key teaching:** A perfect play that takes 3 minutes is worse than a good play that takes 30 seconds. Speed is a skill.

---

### 👁️ Pattern Recognition Katas

**Concept:** Experienced players see patterns instantly. Train that visual recognition.

| Kata | Format | Description |
|------|--------|-------------|
| **Board Snapshot** | Timed visual | Flash a board state for 5 seconds. "How many prizes does opponent have? What's on their bench?" |
| **Deck Signature** | Identification | "Opponent plays Comfey, attaches Psychic energy. Name the deck." |
| **Danger Signal** | Alert | "Opponent benched a specific Pokémon. What does that mean for you? (counter tech, alt attacker, etc.)" |
| **Setup Tempo** | Assessment | "It's turn 3. Rate opponent's setup: behind / on pace / ahead. What tells you?" |
| **Bluff Detection** | Scenario | "Opponent is holding 2 cards and not playing them. What are they likely holding?" |

**Key teaching:** Pattern recognition is what makes "experienced" players feel fast. It's trainable through repetition.

---

### 📊 Meta Knowledge Katas

**Concept:** Knowing the metagame — what's popular, what beats what, what to expect.

| Kata | Format | Description |
|------|--------|-------------|
| **Tier List** | Ranking | "Rank these 5 decks by current meta share" (updated from tournament data) |
| **Matchup Chart** | Fill-in | "Charizard vs Dragapult is ___-___" (favorable/unfavorable/even) |
| **Counter Pick** | Decision | "You expect 40% Charizard at your local. Which deck should you bring?" |
| **Meta Shift** | Prediction | "New set dropped X card. Which existing deck benefits most?" |
| **Tournament Prep** | Planning | "Regionals this weekend. Expected meta: [chart]. Build your 60 priorities." |

**Key teaching:** Showing up with the wrong deck is a loss before round 1 starts. Meta literacy is a competitive skill.

---

### 🎲 Probability & Outs Katas

**Concept:** The math that pros do in their head mid-game. "What are my odds of drawing the answer?" Most players guess — this trains you to *know*.

| Kata | Format | Description |
|------|--------|-------------|
| **Draw Probability** | Timed calculation | "You need Boss's Orders. 2 copies left in 28 remaining cards. You play Research (draw 7). What's the % you hit it?" |
| **Multi-Out Math** | Calculation | "Any of these 5 cards solve this board. 32 cards left in deck. What's your % off a single draw? Off a draw-7?" |
| **Prize Odds** | Probability | "You haven't seen your 1-of tech. 6 prizes, 25 cards in deck. What's the % it's prized?" |
| **Go-For-It Threshold** | Decision + math | "You need to hit 1 of 3 cards off Iono to 4. Is it worth the gamble or do you play safe?" |
| **Hypergeometric Trainer** | Interactive calculator | Teach the formula: cards needed / cards remaining / cards drawn. Build the intuition through repetition. |
| **Conditional Probability** | Scenario | "You whiffed on the first search. How does that change your odds on the next draw?" |
| **The Iono Gamble** | Calculation | "You Iono both players to 3. What's the % your opponent re-draws their Boss?" |
| **Quick Mental Math Shortcuts** | Drill | Train the heuristics: "2 in 30 ≈ 7% per draw, ~40% off draw-7" — fast approximation over exact calc |

**Key teaching:** You don't need to be a mathematician. You need to know: "Are my odds better than a coin flip? Then go for it. Worse? Play safe." Train the intuition until the rough % is instant.

> **Future:** This category could become its own standalone module/tool — a "Probability Calculator" that lives in the Toolbelt (free tier) while the *training* on how to do it fast lives in the Dojo (paid).

---

### 🎬 Replay Review Katas

**Concept:** Watch a sequence of plays and identify the mistake. Post-game analysis as a training tool.

| Kata | Format | Description |
|------|--------|-------------|
| **Find the Misplay** | Video/sequence review | Watch 3-5 actions in sequence. "Which play was suboptimal and why?" |
| **Better Line** | Alternative path | "Here's what happened. What SHOULD have happened?" |
| **Turning Point** | Identification | "This game swung at one moment. Identify the turn where it shifted." |
| **Missed Lethal** | Puzzle | "Player passed their turn. Show the KO line they missed." |
| **Commentary Mode** | Open response | "Narrate this turn as if you're a tournament commentator. What matters?" |

**Key teaching:** Reviewing games is how pros improve. Most players don't know what to look for. This trains that eye.

---

## Open Design Questions

> These need answers before implementation. Captured here for the next session.

1. ~~**Grouping:** Should katas be grouped by skill or difficulty level?~~ **RESOLVED:** Mixed by Belt level. Each Belt contains katas from ALL techniques at that difficulty. Gym Leader capstone gates advancement.

2. **Progression model:** Within a Belt, is it linear (do katas in order) or free exploration (do any in any order, Gym Leader unlocks after N completed)?

3. **Content format per kata type:** The Decision Trainer and Pro Replay are XState machines. Flashcards and ordering puzzles are much simpler — do they need machines or just React state?

4. **Data source:** Which katas can be auto-generated from pipeline data (pro replays, tournament results, card DB) vs. which need hand-authoring?

5. **Difficulty scaling:** How does difficulty ramp between Belts? More choices? Less obvious answers? Time pressure? Board complexity? All of the above?

6. **Replayability:** Flashcards are inherently replayable (spaced repetition). Are decision scenarios one-and-done, or do we randomize elements?

7. **Free samples:** Which Belt/katas get a free taste (conversion hook) vs. fully paywalled?

8. **Academy linkage:** Each Academy chapter teaches theory → do chapters link to specific katas that practice that theory? Or is the Dojo fully independent?

9. **Gym Leader theming:** Are Gym Leaders named characters? Archetype-themed? (e.g., "The Charizard Master" tests you on fire matchup decisions?) Or abstract skill tests?

---

## Technical Notes (for implementers)

- **Existing infra:** Firestore `scenarios` collection, `user_progress` collection, XState machines in `packages/logic`
- **No Gym collection exists yet** — the gyms index is hardcoded in the route loader
- **Route structure is ready:** `/gyms/:gymSlug/:scenarioSlug` works for any gym/scenario combo
- **Two XState machines exist:** `scenarioMachine` (multi-step decision) and `proReplayMachine` (action-guessing)
- **Simpler katas** (flashcards, quizzes) likely don't need XState — plain React state suffices
- **Schema needed:** A `GymSchema` for Firestore (name, slug, description, order, kata refs, unlock criteria)

---

## Next Steps

1. **Assign Belt levels to existing katas** — tag each kata idea with its difficulty tier (White through Black)

2. **Design White Belt end-to-end** — pick ~10-15 katas across techniques that form the beginner experience, sequence them, design the Gym Leader capstone

3. **Design the Gym Leader format** — what does a capstone challenge look like? Multi-step scenario? Mixed-mode gauntlet? Timed challenge?

4. **Define the data model** — Firestore schema: Belts → Katas (tagged by technique + belt) → Progress → Gym Leader unlocks

5. **Write PRD** scoped to Dojo Phase 1: White Belt + first Gym Leader (closes issue #111)
