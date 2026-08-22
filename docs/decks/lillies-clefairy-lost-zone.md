# Lillie's Clefairy ex — Area Zero Box (Power of the Lost Zone)

Regulation H–J deck built around **Lillie's Clefairy ex** + **Area Zero Underdepths**.
Tuned for the *Power of the Lost Zone* format (discard-from-hand damage boost), so it
prioritizes hand size, draw density, and rulebox (ex) density more than the Standard meta does.

## Decklist (TCG Live export)

```
Pokémon: 19
4 Lillie's Clefairy ex ASC 280
4 Teal Mask Ogerpon ex TWM 25
1 Wellspring Mask Ogerpon ex TWM 64
1 Cornerstone Mask Ogerpon ex PRE 160
4 Meowth ex POR 121
2 Fezandipiti ex ASC 288
2 Latias ex SSP 76
1 Mega Kangaskhan ex MEP 25

Trainer: 28
4 Lillie's Determination MEG 184
4 Ultra Ball ASC 264
4 Cyrano SSP 170
4 Crispin PRE 171
4 Area Zero Underdepths SCR 174
3 Wondrous Patch POR 117
2 Boss's Orders ASC 256
2 Lillie's Pearl JTG 151
1 Night Stretcher ASC 196

Energy: 13
5 Basic {G} Energy MEE 1
3 Basic {P} Energy MEE 5
2 Telepathic {P} Energy POR 88
1 Basic {W} Energy MEE 3
1 Basic {F} Energy MEE 6
1 Enriching Energy SSP 191
```

**Total: 60** · To source: 1× Latias ex SSP 76, 1× Night Stretcher ASC 196 (any H printing).

## Game plan

1. Fill the bench with Tera Pokémon (Teal/Wellspring/Cornerstone Ogerpon) so **Area Zero
   Underdepths** opens up to 8 bench.
2. Attack with **Lillie's Clefairy ex — Full Moon Rondo** `[P][C]`, which scales with total
   benched Pokémon on both sides.
3. **Fairy Zone** makes the opponent's Dragon Pokémon weak to Psychic — the anti-Dragapult tech
   that wins the mirror against the #1 deck.

## Go second

The player going first cannot **attack** *or* **play a Supporter** on turn 1. This deck goes second:

- **Turn-1 Lillie's Determination draws 8** (6 prizes remaining) — the whole board comes online turn 1.
- All-Basics attackers → no evolution-tempo cost to going second.
- **Cyrano turn 1** = 3 ex in hand (+120 fuel banked); **Crispin turn 1** = 2 energy + an unboosted swing.

Trade-off: the first player gets the first *boosted* attack (their turn 2). Your turn-1 Lillie's-8
into a full bench usually makes your turn-2 answer bigger than theirs.

### Full Moon Rondo breakpoints

`20 + 20 × (your bench + opponent's bench)`

| Benches | Damage |
|---|---|
| 5 + 5 | 220 |
| 8 + 5 | 280 |
| 8 + 8 | 340 |

### Fairy Zone targets (Dragon, ×2 weakness)

Dragapult ex (~43% of meta), Raging Bolt ex (~7.6%), Cynthia's Garchomp ex (~3%), Kyurem.
Roughly **half the field** is hit for double damage.

## Engine cards

- **Meowth ex** — "Last-Ditch Catch": tutor any Supporter. Also a +40 (rulebox) discard.
- **Teal Mask Ogerpon ex** — "Teal Dance": attach Basic {G} + draw 1.
- **Fezandipiti ex** — "Flip the Script": draw 3 after a KO. "Cruel Arrow": 100 snipe.
- **Latias ex** — "Skyliner": Basic Pokémon have no retreat cost.
- **Mega Kangaskhan ex** — "Run Errand": draw 2 (if Active).
- **Crispin** — search 2 different Basic Energy, 1 to hand + 1 attach.
- **Wondrous Patch** — attach Basic {P} from discard to a benched {P} Pokémon.
- **Telepathic {P} Energy** — attaches to a {P} Pokémon, benches up to 2 Basic {P} Pokémon (finds Clefairy).
- **Enriching Energy** — provides `{C}`; draw 4 when attached (hand = fuel in Lost Zone).
- **Lillie's Pearl** — tool; if the Lillie's Pokémon it's attached to is KO'd, opponent takes 1 fewer prize.

## Lost Zone play (the format-specific skill)

Rules recap:

- After damage calc (weakness/resistance), the attacker may pitch any number of hand cards to
  the Lost Zone: **+20 each, +40 for rulebox (ex)**.
- The defender may pitch: **-20 each, -40 for rulebox**.
- Active Pokémon only. Damage counters are not damage. No boost on turn 1.

Pitch hierarchy — burn in this order:

1. Trainers / Energy (+20 each).
2. ex Pokémon (+40 each) — hold these for the big turn, and for defensive -40s.

Key lines:

- **Cyrano is +120.** It searches 3 ex Pokémon = three +40 rulebox cards in hand.
- **Meowth → Cyrano → 3 ex = up to +180** if you pitch all five (Meowth +40, Cyrano +20, 3 ex +120).
- **On the KO turn, Cyrano beats Lillie's.** Cyrano guarantees rulebox fodder; Lillie's draws 6 random.
  Sequence Cyrano for the overbid, save Lillie's for rebuilding after.

### Board vs hand — the core tension

Full Moon Rondo wants Pokémon **on the bench** (+20 each, repeatable); the Lost Zone boost wants
cards **in hand** (+20/+40, one-time). These compete, but the deck resolves it by sequencing:

1. **Setup phase (turns 1–2): dump to board.** Bench to 8 (Area Zero) to max Full Moon Rondo base and
   get attackers + Tera online. Hand bottoms out — that's fine, you're not boosting yet.
2. **Swing phase (turn 3+): refill, then pitch.** Once the bench is full, every card you draw is pure
   fodder. Re-stock with Lillie's/Enriching/Cyrano/Meowth, then pitch the fresh hand. The tension
   disappears the moment the board is full.

Decision rule on the KO turn: bench only if it changes a KO threshold or replaces a KO'd attacker;
otherwise hold. Against Dragon decks Fairy Zone usually over-kills, so **hold your hand for defense**
(their -40s) rather than over-bidding.

## Matchup cheat-sheet

### 1. Dragapult ex (~43% — the field)

- 320 HP **Dragon**. Fairy Zone = your win condition; Full Moon Rondo hits ×2 and over-kills with
  any real bench. You usually do **not** need to boost — save cards for defense.
- They spread (Phantom Dive = 6 counters) and Dusknoir snipes bench. Protect Clefairy; Latias's
  free retreat keeps you fluid.
- Rulebox-dense on both sides → big swings. You win the race because weakness ends it in one hit.
- **Go second matters most here** — they're a Stage 2 deck, so your turn-1 Lillie's-8 races their
  Dreepy→Drakloak→Dragapult line. Your first Full Moon Rondo should connect before their Dragapult
  is fully online.

### 2. Raging Bolt ex (~7.6%)

- 240 HP **Dragon**. Fairy Zone ×2 → one-shot without boosting.
- They're fast: Bellowing Thunder `[L][F]` 70× discards energy for a huge early burst, and Burst
  Roar churns their hand. This is a race — hitting first or going first matters.
- 240 vs your 190 HP Clefairy: they one-shot you too. Get Clefairy attacking turn 2–3.

### 3. Alakazam Powerful Hand (~5%)

- 140 HP single-prize **Psychic**. "Powerful Hand" places counters (=2 per card in hand) — **counters,
  not damage**, so the Lost Zone boost can't touch it (and neither can you boost it).
- Prize math: you (2-prize) need 6 single-prize KOs; they need 3 of your ex. Grind efficiently.
- Their engine is pure draw (Psychic Draw +3, Dudunsparce +3) → big hands → expect heavy defensive
  reductions. Overbid modestly to force through 140 HP; don't waste ex cards here.

### 4. Festival Lead (~4.4%)

- Dipplin (80 HP single-prize **Grass**), "Do the Wave" `[G]` 20× per their bench. "Festival Lead"
  ability attacks twice with Festival Grounds in play.
- Format note: each of the two attacks can be boosted separately — they have **double** boost potential.
- Easy KOs for you (80 HP). Just grind six single-prize KOs; conserve resources.

### 5. Mega Lopunny ex (~4.1%)

- 330 HP **Colorless** ex. "Gale Thrust" `[C]` 60 (+170 if it moved bench→active = 230); "Spiky Hopper"
  `[C][C]` 160 piercing.
- **No weakness** — this is the one matchup where you actually need the boost. Base 260 (8+5 bench) +
  2 ex (+80) = 340 to one-shot 330.
- They run Mist Energy + free-switch tools to keep Gale Thrust flowing. Punch through with boost.

### 6. Slowking Seek Inspiration (~4%)

- Slowking (120 HP single-prize **Psychic**), "Seek Inspiration" `[P][C]` copies a non-rulebox attack
  from the top of their deck. Kyurem (Dragon) "Trifrost" spreads 110 to 3 Pokémon.
- **Kyurem is Dragon** — Fairy Zone hits it ×2.
- They also run Lillie's Clefairy ex, so Fairy Zone goes both ways. Easy one-shots on their 120 HP
  single-prizers; watch their copy effects for surprises.

## Practice plan

1. **Goldfish drill (~20 hands, assume you go second):** mulligan normally, then play turn 1 with a
   Supporter (Lillie's → draw 8) and turn 2. Pass = Clefairy ex active with `[P]+[C]`, Area Zero in
   play, 4+ bench with a Tera on board. Track hit rate.
2. **Breakpoint memorization:** 220 / 280 / 340, and which matchups need a boost (Mega Lopunny is the
   main one).
3. **Bidding drill:** before each attack, compute base → decide pitch count → which cards (trainers/
   energy first, ex last) → anticipate their reduction.
4. **Ladder reps:** 10+ TCG Live Standard games; log each in the Workshop (`/toolbelt/workshop`) with
   the opponent's archetype to build the matchup dossier.

## Notes

- Enriching Energy is **+20** (not +40) if pitched — it's an ACE SPEC, not a rulebox ex. Its value is
  draw-4 + `{C}` (card advantage is your fuel). Confirm with the TO whether "rulebox" includes ACE SPECs.
- 5 Grass is the one tension point (the ACE SPEC took the slot a 6th Grass would fill). If Teal
  Ogerpon whiffs on Grass in testing, cut a Lillie's Pearl for the 6th Grass.
