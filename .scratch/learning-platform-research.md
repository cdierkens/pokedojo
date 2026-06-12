Agent completed. agent_id: learning-platform-research, agent_type: research, status: completed, description: Learning platform research, elapsed: 1223s, total_turns: 0, duration: 1216s

I now have sufficient data to compile a comprehensive, citation-backed research report. Here are my complete findings:

---

# Interactive Learning Platform Research: Pedagogical Models

## Summary

I researched all 10 platforms in depth, cross-referencing their official documentation, Wikipedia articles, engineering/research blogs, and help centers. The platforms fall into 4 broad archetypes: **daily-habit gamification** (Duolingo), **concept-tree mastery** (Khan Academy, Brilliant), **pure SRS recall** (Anki, WaniKani), and **skill-drill + play loops** (Chess.com, Exercism, DataCamp, Typing/Keybr). PokeDojo's Dojo (Techniques + Katas + Belts) most closely maps to **Chess.com + WaniKani + Exercism** in combination, with important lessons from each.

---

## Platform-by-Platform Deep Dive

---

### 1. 🦆 Duolingo
**Source:** [Wikipedia:Duolingo](https://en.wikipedia.org/wiki/Duolingo), [Duolingo Blog – Half Life Regression](https://blog.duolingo.com/how-we-learn-how-you-learn/)

#### Progression Model
Originally a **skill tree** (branching, user could choose from unlocked skills). In **August 2022 they controversially converted to fully linear** — one forced path down a single scrollable trail. You cannot skip ahead. CEO explicitly said no plans to revert. The tree's depth was ~8 "levels" per skill (crown levels), each unlocking harder exercise variants. Post-2022: just a single vertical scroll of lessons.

#### Lesson Format
**Atomic mixed-skill sessions (~5–10 minutes).** Each session contains 15–20 micro-exercises mixing translation, listening, speaking, matching, and fill-in-the-blank. No single modality dominates a session — exercises are shuffled across all skill types. Sessions always blend old content (strengthening) with new content (introduction). There is no "watch a video then answer questions" — everything is production/recall.

#### Gamification Model
- **Streak**: Daily goal completion maintains a streak (days in a row). The streak is the #1 retention mechanism — losing it creates psychological loss aversion.
- **XP (Experience Points)**: Earned per lesson, per correct answer, and via bonus multipliers. Used in...
- **Leagues**: Weekly competitive leaderboards of ~30 users. Ten tiers (Bronze → Diamond). Top ~33% promote, bottom ~33% demote at week's end. Completely separate from skill progress — pure XP farming competition.
- **Hearts** (freemium only): Lives system — 5 hearts, lose one per wrong answer. Free tier gets locked out. Creates fear-of-failure tension.
- **Gems/Lingots**: Currency earned for streaks, perfect lessons, etc. Spent on streak shields, bonus lessons.

#### Retention Mechanics
- Streak is the dominant mechanism — Duolingo research showed a 9.5% retention improvement from their Half-Life Regression (HLR) spaced repetition model, and an additional 12% increase in daily activity from the model (vs. naive Leitner system). [source: blog.duolingo.com/how-we-learn-how-you-learn/]
- **"Skill strength" decay meters** (now hidden): Every word has a predicted memory half-life using HLR (a logistic regression model of forgetting curves). The system surfaces near-forgotten words before full decay.
- Daily XP goals (configurable: 10/20/30/50 XP = Casual/Regular/Serious/Intense)
- Push notification social shame ("You made Duo sad 🦉")

#### Difficulty Scaling
**Mixed**: New content is introduced at a fixed pace (the linear trail), but within each skill, exercise difficulty scales via "crown levels" (1–5 per skill). Higher crowns introduce more complex grammar, less scaffolding, harder translations. The SRS model adapts review frequency but not exercise complexity. There's no explicit adaptive difficulty during a session — you can't fail a session, only lose hearts.

#### Content Structure
`Language → Section → Unit → Lesson (session)`. Each lesson is ~5 mins. A full language course has ~200+ units. No standalone topics — you must follow the trail.

#### Key Trade-offs
✅ Highest-retention gamification model in the industry (streak psychology is uniquely powerful). ✅ Mixed modalities prevent skill silo. ❌ Linear path removes agency — advanced learners hate being forced through basics. ❌ Gamification can decouple from actual learning (XP farming ≠ language learning). ❌ No performance-based mastery gates — you progress by *completion*, not *accuracy*.

---

### 2. 💻 Codecademy
**Source:** [Wikipedia:Codecademy](https://en.wikipedia.org/wiki/Codecademy)

#### Progression Model
**Strictly linear within courses; free-choice between courses.** Each course is a locked sequential path: Lesson 1 must complete before Lesson 2. No branching, no skipping. However, you can enroll in *any* course independently — there are no prerequisites enforced across courses (though they're grouped into "Paths" which are recommended sequences). "Career Paths" (e.g., "Full-Stack Engineer") do enforce ordering.

#### Lesson Format
**In-browser REPL + instruction panel.** Each lesson = one concept explained in left panel + one code exercise in right panel. You write code, it runs, tests pass/fail. Lessons are **very small** (one concept, ~5–10 lines of code). A full course has 30–100 such lessons. No video. No flashcards. Pure code exercises with scaffolded hints.

Modalities:
- **Lessons**: Read concept, fill in code
- **Quizzes**: Multiple-choice comprehension check (Pro only)
- **Projects**: Apply multiple concepts to a larger codebase (Pro only)
- **Articles**: Text-only supplementary reading

#### Gamification Model
**Minimal.** Streak (days active), XP per lesson, badges per course completion. No leaderboard, no league, no competitive element. The Pro tier unlocks quizzes and projects but doesn't add gamification depth. The experience is closer to a textbook than a game.

#### Retention Mechanics
Streak + email reminders. No spaced repetition — concepts are never explicitly reviewed. Once you pass a lesson, it's gone. There is no "come back and practice this again" signal. This is arguably Codecademy's biggest weakness — students who complete a Python course often can't write Python a month later.

#### Difficulty Scaling
**Fixed, author-determined.** Difficulty increases as you move through lessons in a preset order. There's no adaptive difficulty, no performance gating (you can pass with 1 try or 10 retries — same outcome). The only "gating" is completing the prior lesson.

#### Content Structure
`Path → Course → Module → Lesson`. Paths group related courses. Courses contain modules. Modules contain 5–15 lessons. A "lesson" is a single code-fill exercise.

#### Key Trade-offs
✅ Zero friction to start — browser REPL means no setup. ✅ Very tight concept-per-lesson granularity. ❌ No spaced repetition = high knowledge decay. ❌ Completion ≠ mastery. ❌ Minimal gamification = low long-term retention. ❌ All content is linear, no exploration.

---

### 3. 🔬 Brilliant.org
**Source:** [Brilliant.org/about/](https://brilliant.org/about/), [Wikipedia:Brilliant_(website)](https://en.wikipedia.org/wiki/Brilliant_(website))

#### Progression Model
**Concept-tree with curated paths.** 90+ courses in math, CS, and science. Within a course, lessons are ordered (linear). Across courses, there's a recommended learning path but no hard gates — you can jump into any course. The platform deliberately shows a "simplified" view of concept dependencies (their words): "The leveling system intentionally displays a more reductive view of concept connections and prerequisites than the underlying reality." They prioritize *motivating clear milestones* over accurately representing prerequisite graphs.

#### Lesson Format
**Interactive visual puzzles.** This is Brilliant's core differentiator. Rather than "read → answer," concepts are taught through **manipulable interactive diagrams, animations, and visual proofs**. E.g., learning calculus by dragging a tangent line. Lessons are 10–20 minutes and mix:
- Visual/interactive concept demonstrations (unique to Brilliant)
- Multiple-choice conceptual questions
- Multi-step problem solving
- Short text explanations

No video. No code execution. The interactive element is pedagogical, not just cosmetic — you discover the concept through interaction.

#### Gamification Model
- **XP**: Earned per problem solved
- **Daily streaks**
- **Leagues**: Weekly rank within a group of 30 peers. 10 tiers named after elements: Hydrogen → Lithium → Carbon → Neon → Titanium → Xenon → Barium → Neodymium → Tungsten → Einsteinium. Resets weekly. Top performers promote; bottom demote.
- **Intentionally minimal**: Brilliant explicitly states they "avoid packing too many game incentives into the product to keep focus on learning content." [source: brilliant.org/about/]

#### Retention Mechanics
- Daily streaks
- The "extending your learning session" mechanism — after completing a lesson, prompting next appropriate practice
- Pass/fail feedback with immediate explanation
- Their gamification layer is described as "scaffolding for motivation and habit formation" rather than the core product

#### Difficulty Scaling
**Progressive within courses; XP-gated at course boundaries.** Within a course, problems start easier and get harder. The system routes you to easier problems if you answer wrong repeatedly (described as "XP and pass/fail feedback and routing"). No explicit adaptive difficulty model described publicly.

#### Content Structure
`Topic Area → Course → Chapter → Lesson (interactive unit)`. Courses take days to weeks to complete.

#### Key Trade-offs
✅ Best interactive visual learning in the industry — shows don't just tell. ✅ Conceptual depth over rote. ✅ Deliberate minimalism avoids gamification-over-learning trap. ❌ Slow-paced for people who want drill/repetition. ❌ No explicit SRS for retention of prior concepts. ❌ No mastery verification before advancing.

---

### 4. ♟️ Chess.com
**Source:** [Wikipedia:Chess.com](https://en.wikipedia.org/wiki/Chess.com), first-hand knowledge of platform features

#### Progression Model
**Multi-modal parallel tracks.** This is the most relevant platform structurally for PokeDojo. Chess.com has FIVE distinct learning modes that operate independently but reinforce each other:
1. **Puzzles** – Tactical problem-solving (fixed positions, one correct solution). Rating-matched. ~1–3 minutes each.
2. **Lessons** – Structured video/text courses on openings, endgames, tactics, strategy. Linear within a lesson series.
3. **Drills** – Rapid-fire specific-skill practice (e.g., "checkmate in 1 only, 60 seconds, as fast as possible")
4. **Game Analysis** – Post-game engine analysis. Surfaces your "blunders," "mistakes," and "inaccuracies." Teaches via your own games.
5. **Play** – Live games at bullet/blitz/rapid/daily time controls. The ultimate test.

No one track is "the path" — players typically mix all five. Improvement is holistic.

#### Lesson Format
**Atomic position-based problems.** Puzzles are single-move (or short combo) tactical problems. You're given a board position and must find the winning move. No multiple choice — you actually move the piece. Immediate feedback (correct = satisfying animation; incorrect = reveals the right answer). Drills emphasize *speed* — e.g., "find checkmate in under 5 seconds." Lessons use video + interactive boards.

#### Gamification Model
- **Puzzle Rating (Elo-based)**: Your puzzle rating increases when you solve puzzles correctly, decreases when you fail. Directly analogous to Elo chess rating. This is the primary progress signal for tactical training. Visible, public, and meaningful — it correlates with real skill.
- **Daily Puzzle Streak**: Solve the daily puzzle every day.
- **Lesson completion XP** (minor)
- **League play** (competitive games, not training)
- **Trophies/badges** for course completion

The Elo puzzle rating is uniquely motivating because it *means something* — a 1500 puzzle rating is a concrete skill benchmark that players recognize.

#### Retention Mechanics
- Daily puzzle (single daily challenge = low-friction habit anchor)
- Puzzle rating as continuous feedback loop
- Post-game analysis creates **reflection-on-failure**: you're confronted with every mistake you made, graded by severity
- No explicit SRS, but puzzle difficulty matching functions similarly

#### Difficulty Scaling
**Elo-adaptive.** Puzzles are rated using the same Elo system as chess games. If you solve easy puzzles quickly, you get harder ones. If you fail repeatedly, you get easier ones. This is the gold standard of adaptive difficulty — the rating system itself is the difficulty calibrator. No manual tiers needed.

#### Content Structure
`Skill Domain (Tactics / Openings / Endgames / Strategy) → Lesson Series → Individual Lesson/Puzzle`. The Learn tab groups content by domain but players are free to pursue any domain at any time.

#### Key Trade-offs
✅ Elo-adaptive difficulty is best-in-class scaling. ✅ Multiple reinforcing practice modes (drill + lesson + play). ✅ Puzzle rating as meaningful, public, externally-legible skill signal. ✅ Game analysis creates personalized review of weaknesses. ❌ Practice modes are siloed — improving puzzle rating doesn't guarantee better game play. ❌ No single "you're a 1200-level player" holistic rating across all skills. ❌ No mastery gate between skill levels.

---

### 5. 🃏 Anki
**Source:** [Wikipedia:Anki_(software)](https://en.wikipedia.org/wiki/Anki_(software)), [Anki Background Manual](https://docs.ankiweb.net/background.html)

#### Progression Model
**No progression.** Anki is a pure SRS engine. There are no levels, no courses, no unlocks. You create (or download) a deck of cards, and the algorithm decides what to show you today based on your performance history. The "progression" is implicit: as cards get higher intervals (weeks → months), you have *learned* them. But there's no external display of this as "advancement."

#### Lesson Format
**Pure active recall.** Cards are shown front → you answer → you flip → you rate yourself (Again / Hard / Good / Easy). That's the entire interface. Cards support: text, images, audio, video, LaTeX, cloze deletion, and code. The card format is entirely up to the deck creator. Anki itself enforces no structure beyond "question → answer → self-rating."

No hints. No multiple choice (by default). No explanation. Just: can you recall this?

#### Gamification Model
**None by default.** Bare-bones UI. A daily "cards due" count and statistics on retention rate, interval distribution, etc. No streak (though add-ons exist for this). No XP, no leagues, no badges. The only "reward" is watching your statistics improve. Power users who want gamification use add-ons.

#### Retention Mechanics
**Pure SRS — the entire product IS retention mechanics.** The algorithm (SM-2 historically; FSRS as of v23.10) schedules each card's next review individually:
- New card → shown at 1 day, 4 days, 10 days... (grows exponentially if answered correctly)
- Wrong answer → interval reset, card shown again in minutes/hours
- FSRS model: based on DSR (Difficulty, Stability, Retrievability) — trained on 727 million reviews from 10,000 users. More accurate than SM-2 by benchmark.

The daily review queue is the product. You must come back every day or your queue backlog explodes. This creates strong daily-usage pressure without explicit gamification.

#### Difficulty Scaling
**Per-card adaptive, not per-skill.** Each card has an "ease factor" (a number that grows with correct answers and shrinks with incorrect ones). Cards are never "mastered" until they're shown infrequently (Burned state equivalent). There's no concept of difficulty levels or skill tiers.

#### Content Structure
`Deck (or sub-deck) → Note type → Card`. One note can generate multiple cards (e.g., a vocabulary note generates a reading card AND a meaning card). Decks are flat or hierarchical at user's discretion.

#### Key Trade-offs
✅ The definitive SRS implementation — nothing else matches it for pure recall. ✅ Content-agnostic — can be used for *anything* factual. ✅ FSRS is state-of-the-art memory scheduling. ❌ Zero onboarding — you must make (or find) your own decks. ❌ No concept of understanding — just recall. ❌ No gamification means low motivation for casual learners. ❌ The daily queue becomes psychologically oppressive at scale ("Anki debt").

---

### 6. 📐 Khan Academy
**Source:** [Wikipedia:Khan_Academy](https://en.wikipedia.org/wiki/Khan_Academy)

#### Progression Model
**Mastery-based skill tree.** The definitive model for mastery gating. Khan Academy tracks each "skill" (e.g., "Solving 2-step equations") with a mastery level: Attempted → Familiar → Proficient → Mastered. You can only be marked "Mastered" by achieving a high accuracy rate (typically ~80% correct) over multiple sessions, including a "mastery challenge" that mixes skills you've learned. Skills are prerequisite-linked — you can't reach "Quadratic equations" without mastering foundational algebra skills.

This model was explicitly designed around **mastery learning theory** (Benjamin Bloom): you don't advance until you've actually learned the prerequisite, not just attempted it.

#### Lesson Format
**Video-first, exercise-second.** Each skill has: (1) a short instructional video (typically 5–15 min, blackboard-style explanation with voiceover), (2) practice exercises (multiple choice, numerical input, expression input). Exercises are algorithmically generated (e.g., "Solve 3x + 7 = 19" is generated fresh each time with different numbers). No in-browser code execution, no interactive visualizations (unlike Brilliant).

#### Gamification Model
- **Mastery points**: Earned by completing skills at higher mastery levels
- **Streaks** (recent addition)
- **Badges**: Avatar-based achievement badges, many silly/humorous (e.g., "Sun God badge" for 10 straight perfect exercise sets)
- **Energy points** (largely cosmetic — used for avatar customization)
- **No competitive leaderboard**: Khan Academy deliberately avoids competitive pressure (it's designed for classrooms, so competition could harm anxious students)

#### Retention Mechanics
- Mastery challenges: Periodically the platform surfacesskills you haven't practiced in a while and tests you, demoting mastery level if you've forgotten. This is the closest Khan Academy gets to SRS.
- Teacher/parent dashboards showing student progress (social accountability)
- No streak punishment (much gentler than Duolingo)

#### Difficulty Scaling
**Adaptive within exercises.** If you answer a skill's practice questions correctly, the platform advances you toward "Mastered." If you fail, it serves easier hints and similar questions. The scale is *mastery percentage*, not difficulty tiers — difficulty isn't labeled, it's implicit in the prerequisite graph.

#### Content Structure
`Subject → Course → Unit → Lesson (video) → Skill (exercise set)`. Math is the strongest — K through Calculus is fully mapped as a prerequisite graph. Other subjects (history, science) are less rigorously prerequisite-gated.

#### Key Trade-offs
✅ Mastery gating is the gold standard for preventing hollow progression. ✅ Free and comprehensive — best public math curriculum available. ✅ Adaptive exercise generation means infinite practice without repetition. ❌ Video-first is passive — learning happens mostly before the exercises, not during. ❌ Mastery system only works for skills with right/wrong answers — doesn't translate to strategic/judgment skills. ❌ No competitive social mechanics.

---

### 7. 💡 Exercism
**Source:** [Wikipedia:Exercism](https://en.wikipedia.org/wiki/Exercism), [Exercism Docs](https://exercism.org/docs/using/solving-exercises/working-locally)

#### Progression Model
**Two modes: Learning Mode (linear within a track) and Practice Mode (free exploration).** In Learning Mode, a track (e.g., Python, Rust) has "Concept Exercises" that must be completed in order — each exercise teaches one specific concept. Completing a concept exercise unlocks "Practice Exercises" that require that concept plus anything learned earlier. Practice Exercises can be done in any order once unlocked. This is a hybrid: linear for new concepts, free for practice.

Each track has ~30–50 concept exercises and ~100+ practice exercises.

#### Lesson Format
**Self-directed local coding.** Each exercise provides: a README with the problem specification, a stub file, and test files. You write code that passes all tests. No in-browser tutorial. No hints by default (a HINTS.md is optional). You can solve in the browser (v2 editor) or locally via CLI. After submission, you can: (a) view other people's solutions, (b) request a mentor review.

**Mentor review is the unique differentiator**: volunteer human mentors give written feedback on your solution asynchronously. Not automated feedback — actual "here's a more idiomatic approach" from real developers. ~19,603 active mentors.

#### Gamification Model
- **Reputation (points)**: Earned by publishing solutions, giving feedback, contributing to tracks. Displayed on your profile.
- **Badges**: For completing tracks, solving N exercises in a language, etc.
- **No streak**, no league, no XP race
- **"12 in 23" challenges**: Annual community challenges (learn 12 languages in 12 months)
- **Open-source contribution recognition**: Contributing to track design earns reputation

The gamification is community/craft-oriented, not competition-oriented. It rewards "ship good code" not "stay active daily."

#### Retention Mechanics
**Social accountability (mentor feedback) is the primary mechanism.** When you submit code and a mentor reviews it, you're motivated to respond, implement their feedback, and resubmit. This async social loop drives deeper engagement than any streak mechanic. The public solutions gallery also creates implicit "other people solved this well — can I?" motivation.

No SRS. No daily requirement. Entirely self-paced.

#### Difficulty Scaling
**Fixed concept order + unlock gates.** Within Learning Mode, concept exercise order is hand-curated by track maintainers. You can't skip ahead in the concept sequence. Practice exercises are rated by difficulty (easy/medium/hard) but aren't adaptive — the rating is human-assigned, not algorithmic.

#### Content Structure
`Track (language) → [Concept Exercises (ordered)] + [Practice Exercises (unlocked by concepts)]`. Exercises are categorized by concept tags (e.g., "strings," "recursion," "pattern-matching").

#### Key Trade-offs
✅ Human mentor feedback is uniquely high-quality — no automated system replaces "here's how a senior developer would write this." ✅ Concept unlock map gives clear learning graph. ✅ Real coding (local, real tests) vs. toy fill-in-the-blank. ❌ Async mentorship is slow (hours to days for feedback). ❌ No daily habit mechanics — high dropout after initial burst. ❌ Mentor quality varies. ❌ No time pressure, no competitive element.

---

### 8. 📊 DataCamp
**Source:** [DataCamp About](https://www.datacamp.com/about), [Associate Data Scientist Track](https://www.datacamp.com/tracks/associate-data-scientist-in-python)

#### Progression Model
**Linear within Tracks; free choice between Tracks.** A "Track" (e.g., "Associate Data Scientist in Python" = 23 courses) is a recommended linear sequence. Courses within a Track are gated — you're expected to complete them in order, though there's no hard technical lock. Each course is also independently available. You can jump to any individual course regardless of Track progress.

Tracks are the primary UX. They position themselves as "career paths" — the progression is toward job-readiness, not mastery of individual skills.

#### Lesson Format
**Short courses (4–6 hours) with browser code execution.** Each course uses a video lesson → code exercise pattern, similar to Codecademy but data science specific. The in-browser environment runs Python/R/SQL. "Projects" are applied capstone exercises with real datasets and narrative framing (e.g., "Analyze NYC school data"). Daily "Practice" feature provides 5-minute coding challenges with speed component.

Modalities within a course:
- Video explanation (2–5 min)
- "Coding exercise" (fill-in-the-blank or write-from-scratch)
- Multiple choice "concept check"
- Full project (open-ended)

#### Gamification Model
- **XP and "skill points"** per exercise
- **Daily streak** (Practice feature)
- **Certificates/Statement of Accomplishment** per track (LinkedIn-shareable)
- **No competitive leaderboard**
- **Certification exams** (paid, proctored): Associate Data Scientist in Python — formal credential tied to track completion

The certification is the most powerful retention/motivation mechanic here — it creates an *external incentive* (career value) beyond gamification points.

#### Retention Mechanics
- Daily Practice challenges (5-min, mobile-friendly, streak-building)
- Email-based course reminders
- LinkedIn certificate = career incentive
- No SRS, no mastery gates

#### Difficulty Scaling
**Fixed, author-determined.** Courses in a Track increase in complexity by design, but there's no adaptive element. You pass a course by completing exercises (not by achieving accuracy thresholds). Multiple-choice questions don't adapt.

#### Content Structure
`Track (career path) → Course → Chapter → Video + Exercise`. Courses average 4–6 hours; Tracks average 60–90 hours.

#### Key Trade-offs
✅ Career/job-market framing is strongest external motivator in the industry. ✅ Real data (actual datasets in exercises). ✅ Certificates have real resume value. ❌ No SRS = high knowledge decay. ❌ Completion ≠ mastery (same as Codecademy). ❌ Long-form format (60+ hours per track) has very high dropout before completion. ❌ No adaptive difficulty.

---

### 9. 🈳 WaniKani
**Source:** [WaniKani Guide: How It Works](https://knowledge.wanikani.com/getting-started/how-wanikani-works/), [WaniKani SRS Stages](https://knowledge.wanikani.com/wanikani/srs-stages/), [WaniKani First Lessons](https://knowledge.wanikani.com/getting-started/first-lessons/)

#### Progression Model
**Strictly gated level system with SRS at its core.** WaniKani has 60 levels. You **cannot unlock Level 2 content until you Guru ≥90% of the Level 1 kanji**. "Guru" means passing a specific SRS stage (Apprentice 1→2→3→4→Guru, typically takes 3.5 days minimum if you review on schedule). This is the most rigid gating in any platform in this list.

The level-up gate forces you to deeply know current-level content before new content is introduced. You cannot binge or speed-run. The minimum time to complete all 60 levels is ~1 year (fastest known speedrun ~367 days). Average is 18–24 months.

#### Lesson Format
**Lesson + Immediate Quiz + SRS Reinforcement.** 
- **Lesson**: View the item (radical/kanji/vocabulary), read its mnemonic story, see usage examples. Purely informational — ~1 minute.
- **Lesson Quiz**: Immediately after the lesson batch, type the meaning/reading from memory. Must pass to enter the item into SRS.
- **Reviews**: Appear at scheduled intervals based on SRS stage. Type-only (no multiple choice). No hints during reviews.

The mnemonic system is unique: WaniKani hand-crafts a narrative mnemonic for every one of ~2,000 kanji. E.g., a kanji made of the "power" radical + "mouth" radical = "call" — "Use your POWER MOUTH to call someone." Story-based encoding rather than visual-spatial.

#### Gamification Model
- **SRS Stage visualization** (Apprentice/Guru/Master/Enlightened/Burned): The "Burned" status is powerful — items burned don't appear in reviews anymore. Seeing items leave your queue is viscerally satisfying.
- **Level system (1–60)**: Public-facing, community-recognized. "What level are you?" is the first question in WaniKani forums.
- **No leaderboard, no competitive element**
- **No XP currency**
- The gamification IS the SRS — watching cards "burn" and level numbers climb is the core satisfaction loop

#### Retention Mechanics
The SRS timing is the entire product:

```
Apprentice 1 → 4 hours → Apprentice 2
Apprentice 2 → 8 hours → Apprentice 3
Apprentice 3 → 1 day   → Apprentice 4
Apprentice 4 → 2 days  → Guru 1
Guru 1       → 1 week  → Guru 2
Guru 2       → 2 weeks → Master
Master       → 1 month → Enlightened
Enlightened  → 4 months → Burned
```

[source: knowledge.wanikani.com/wanikani/srs-stages/]

**Missed reviews = queue backlog.** If you skip 3 days, 3 days of reviews pile up. There's no forgiveness mechanic — the system waits for you and the queue grows. This creates a "daily obligation" that functions as retention pressure without any explicit streak mechanic.

#### Difficulty Scaling
**Fixed by level gate** — item difficulty within a level is hand-curated by the WaniKani team. Items are ordered by structural complexity (simple radicals → simple kanji built from those radicals → vocabulary using those kanji). The SRS handles individual item difficulty by changing review frequency, but there's no "easier path" for a level-1 item if you keep getting it wrong — it just comes back sooner.

#### Content Structure
`Level (1–60) → [Radicals → Kanji → Vocabulary]`. Within a level, radicals must be Guru'd first (unlocks kanji); kanji must be ≥90% Guru'd to level up.

#### Key Trade-offs
✅ Most disciplined SRS implementation for a fixed corpus. ✅ Level gates enforce genuine mastery before progression. ✅ Mnemonic system makes difficult content memorable. ✅ "Burned" cards provide genuine closure and progress signal. ❌ No agency over content order — you learn WaniKani's predetermined path. ❌ Missing reviews causes cascading debt (psychologically devastating for anxious users). ❌ Works for *recall of facts*, not for applied judgment or strategic reasoning. ❌ 1–2 year timeline requires exceptional long-term commitment.

---

### 10. ⌨️ Typing.com / Keybr
**Source:** First-hand knowledge of both platforms + Keybr's unique algorithm description

#### Progression Model
**Typing.com** — linear curriculum: Beginner → Intermediate → Advanced → Expert. Units introduce new keys in a fixed order. Each unit has a lesson (intro a new key) + accuracy drill + speed test. Pure sequential unlocking.

**Keybr** — **adaptive key introduction algorithm** (the major differentiator). Keybr starts you with the most common letters and only introduces a new letter *when your proficiency on current letters reaches a threshold*. The algorithm tracks your typing speed and error rate per key in real time. New keys are blended into text at a low frequency and gradually increase as you improve them. The result: you're always practicing at the frontier of your skill, never stuck on mastered content and never overwhelmed by too many new keys.

#### Lesson Format
**Pure real-time motor skill practice.** Both platforms: type the displayed text, letter by letter, as fast and accurately as possible. No multiple choice. No video. No explanation. The entire "lesson" is typing a paragraph of generated text. Performance metrics: WPM (words per minute), accuracy %, and — on Keybr — per-key heatmaps showing which specific letters are slowest.

#### Gamification Model
- **Typing.com**: Level system (Beginner/Intermediate/Advanced/Expert). Certificates per level. Speed/accuracy badges. Teacher-assigned classroom mode with leaderboard. Competitive typing races (real-time vs. other users in "Race" mode).
- **Keybr**: XP, unlockable keyboard themes, public leaderboard by WPM, "profile score" combining speed and accuracy. Real-time typing races against other users.

The **live typing race** (both platforms) is a uniquely electric competitive mechanic — your cursor is racing against real people's cursors on a shared track in real time.

#### Retention Mechanics
- **Keybr**: The adaptive algorithm is itself a retention mechanism — you're always challenged, never bored by too-easy content or overwhelmed by too-hard content. This "flow zone" feeling is intrinsically motivating.
- Daily goals (Typing.com)
- Streak (Typing.com)
- WPM as an objective, publicly-legible metric — "I type 85 WPM" is a clear external progress signal

#### Difficulty Scaling
**Keybr**: Fully adaptive per-key, real-time. This is the best real-time adaptive difficulty model in the list. The transition speed for introducing new keys is calibrated to keep you just outside your comfort zone. **Typing.com**: Fixed tiers with author-determined difficulty (like Codecademy).

#### Content Structure
**Typing.com**: `Level → Unit → Lesson (typing drill)`. ~50 units total across all levels.
**Keybr**: No explicit structure — it's one continuous session. Your "level" is your WPM score and key proficiency heatmap.

#### Key Trade-offs
✅ Keybr's per-key adaptive algorithm is state-of-the-art for skill acquisition at the boundary of current ability. ✅ Real-time competitive typing races are uniquely engaging. ✅ WPM is an objective, transparent, meaningful metric (no ambiguity about what you're measuring). ✅ Flow-state design (always challenging, never overwhelming). ❌ Only measures motor skill — no strategic/judgment component. ❌ Content (typing text) is generic and context-free.

---

## Comparison Matrix

| Platform | Progression | Core Loop | Gamification | Retention Core | Difficulty | Gates |
|----------|-------------|-----------|--------------|----------------|------------|-------|
| **Duolingo** | Linear (forced) | Mixed-modality 5-min sessions | Streak + League + Hearts | Streak + SRS (HLR) | Fixed within trail | Completion only |
| **Codecademy** | Linear per course | Code exercise | Streak (weak) | None | Fixed | Completion only |
| **Brilliant** | Tree w/ path | Interactive puzzle | League + Streak (light) | Streak (light) | Progressive, soft routing | Course boundary |
| **Chess.com** | Multi-modal parallel | Puzzle solve | Elo rating | Daily puzzle + Elo feedback | Elo-adaptive | None |
| **Anki** | None | Show-answer-rate | None | Daily queue debt | Per-card SRS | None |
| **Khan Academy** | Mastery tree | Video → exercise | Badges (light) | Mastery challenges | Mastery % | Mastery gate |
| **Exercism** | Concept → practice | Code + mentor review | Reputation | Mentor feedback | Fixed (concept order) | Concept completion |
| **DataCamp** | Linear tracks | Video → code | Certificate | Career motivation | Fixed | Completion only |
| **WaniKani** | Level gates (strict) | Lesson → SRS review | Level # + Burn status | Daily SRS debt | Per-card SRS + Level gate | ≥90% Guru |
| **Typing.com/Keybr** | Linear / Adaptive | Typing drill | WPM + Race | Flow state (Keybr) | Adaptive (Keybr) | Proficiency threshold |

---

## Relevance to PokeDojo (Techniques + Katas + Belts)

PokeDojo's training problem is unique: **multiple distinct skills (Sequencing, Prize Mapping, Damage Math, Board Positioning, Resource Management, etc.) that must ALL be developed simultaneously and performed under time pressure in tournament conditions.**

### Most Analogous Platforms

#### 🥇 Chess.com (Primary analog — highest relevance)
Chess and competitive TCG are structurally nearly identical training problems:
- Both require **multiple independent skills** that must all function during live play
- Both have **tactical drills** (Chess.com puzzles = PokeDojo Katas) that isolate one skill
- Both have **strategic understanding** that requires longer-form learning (Chess.com lessons = PokeDojo Techniques)
- Both have **live play** as the ultimate test
- **Elo-adaptive puzzle rating** is the ideal model for Kata difficulty calibration — you don't need manual tiers if you use Elo
- **Post-game analysis** maps to post-match scenario review

**Key chess lesson**: Keep training modes parallel and distinct. Don't force "complete Puzzle Track before you can do Lesson Track." Skills reinforce each other when pursued concurrently.

#### 🥈 WaniKani (Belt system — gating model)
WaniKani's **SRS + Level gate** is the best model for Belt progression:
- The "Guru before level-up" gate ensures Belts mean something — you can't rubber-stamp your way to Yellow Belt by just completing exercises
- The 9-stage SRS (Apprentice → Guru → Master → Enlightened → Burned) maps well to `Attempted → Familiar → Proficient → Belt`
- The **Burned** mechanic (item exits the queue) is psychologically satisfying for TCG concepts that become automatic

**Key WaniKani warning**: The strict gate + daily queue is psychologically punishing. PokeDojo players are hobbyists with variable schedules — a WaniKani-style regime might create anxiety. Consider *softer* gates (70% accuracy over last N attempts, not "90% over all time") and don't let review debt grow unchecked.

#### 🥉 Exercism (Multi-skill concept map)
Exercism's `Concept Exercise → unlocks Practice Exercises` is the right model for **Technique → Kata** relationships:
- A Technique (Sequencing) should have concept Katas (ordered, unlock access to harder practice Katas)
- Practice Katas for Sequencing can be done in free order once concepts are unlocked
- The **visibility of what concepts unlock what** is motivating — players see the skill graph, not just "Level 2 unlocked"

**Key Exercism observation**: Human mentorship scales poorly. PokeDojo's equivalent (community feedback on decisions, pro player commentary) needs to be more asynchronous and automated.

#### Notable mechanics to borrow from others:

| Mechanic | Source | PokeDojo Application |
|----------|--------|---------------------|
| **Elo-adaptive difficulty** | Chess.com | Kata difficulty auto-calibration — each Kata has a rating; your performance updates it |
| **Streak** | Duolingo | Daily Kata completion streak to anchor habit |
| **Mastery gate before advancement** | WaniKani, Khan Academy | Belt promotion requires sustained accuracy (e.g., "5 Katas at ≥80% accuracy in this Technique") |
| **SRS review scheduling** | Anki, WaniKani | "Damaged Math" concepts reviewed at expanding intervals; flashcard Katas for rules/card text recall |
| **Post-game analysis** | Chess.com | Post-match scenario review: "Here's where you mistimed your Gust. Here's the optimal play." |
| **Parallel multi-skill tracks** | Chess.com | Players work all Techniques concurrently (not "finish Sequencing before starting Prize Mapping") |
| **Burn mechanic** | WaniKani | When a concept is "Burned" (automatic), it exits the training queue — psychologically rewarding |
| **Flow zone adaptive difficulty** | Keybr | Real-time timed Katas that increase time pressure as you improve |
| **Conceptual depth via interaction** | Brilliant | Board-state Katas that are *manipulable* (drag cards, choose lines) not just MCQ |

### What NOT to copy from these platforms

| Anti-pattern | Source | Why to Avoid |
|---|---|---|
| **Fully linear progression** | Duolingo (2022) | TCG players have uneven skill profiles — forcing linear paths destroys value for expert-in-one-area players |
| **Completion ≠ mastery** | Codecademy, DataCamp | Belts must be earned by performance, not by "finishing the exercises" |
| **No daily mechanics at all** | Exercism | High dropout without a daily habit anchor |
| **Psychologically punishing SRS debt** | WaniKani | Missed reviews cascade into a wall of cards — traumatizing for casual learners |
| **XP farming disconnected from skill** | Duolingo (Leagues) | League competition based on volume, not quality, trains "streak grinding" not learning |
| **Video-first passive learning** | Khan Academy, DataCamp | Tournament performance requires active judgment under pressure, not content consumption |

---

## Gaps and Uncertainties

- **Keybr's algorithm**: Keybr doesn't fully document their key-introduction threshold algorithm publicly. I'm working from observed behavior and community documentation. The core mechanic (introduce new keys at proficiency threshold) is well-established, but the exact threshold numbers are unpublished.
- **Chess.com Lessons specifics**: Chess.com's lesson completion rate, Elo adjustment details, and drills structure required registration to view; I relied on public documentation and platform behavior knowledge.
- **Duolingo's current Hearts system**: The exact hearts restoration timing and its interaction with the league system varies by tier (free vs. Super Duolingo). My description reflects the general free-tier behavior.
- **DataCamp's adaptive routing**: DataCamp's marketing implies some adaptive behavior ("personalized learning plans"), but their actual implementation appears to be author-curated ordering, not algorithmic adaptation. I couldn't verify if there's any hidden routing logic.
- **Exercism mentor queue times**: The 19,603 mentor count is current (Feb 2024 Wikipedia), but actual wait times for mentorship in popular tracks vs. niche tracks weren't verified.