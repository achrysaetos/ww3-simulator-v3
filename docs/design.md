# Design

This is the agreed design for the world simulation, settled with Cal in conversation on 24 October 2026. Every level is open to amendment when a real case shows it is wrong. The full discussion lives in the design page at https://claude.ai/artifact/BCzqL4G6D9AqHtpGUHVRyE.

## The game in one paragraph

The game starts as the real world on one date, built from sourced data, and the world runs on its own. The player is the free-floating will of one nation. Wherever the player steps in, the nation follows that intent. Everywhere else it carries on by its own habits. The player can attempt anything a person might want, and the world's rules decide what happens. There are no advisors and no menus of options. Every other nation, and every population, decides under the same rules and sees only what it knows. There is no built-in goal. The player brings an ambition, and the world supplies the pressure.

## The core abstraction

**The world is regions holding amounts of things, joined by links, each owned by someone who decides.**

| Piece | What it is |
|---|---|
| Regions | Real districts (admin level 2), merged or split so each is roughly 20 to 150 km across. Seas are zones of similar size. |
| Amounts | Real quantities in a region: people, food, fuel, goods, money, factories, forces, technology. Properties ride along, such as people's mood or forces' readiness. |
| Links | Roads, rail, sea lanes, pipelines and borders between regions. Treaties and trade deals are links between owners. |
| Owners | Nations, and groups that can appear from inside them. Owners hold regions and amounts and decide from their own estimates. Leaders live inside owners. Laws and policies are settings on owners and regions. |

Four processes change the world.

1. **Convert.** Amounts turn into other amounts inside a region (factories and people make goods; goods and fuel make forces).
2. **Flow.** Amounts move along links, limited by capacity.
3. **Contest.** An owner acts against another's regions or amounts: fighting, capturing, destroying. Uprisings, coups and elections are contests too.
4. **Change over time.** People are born and age, equipment wears, moods drift, technology accumulates.

Anything new is a new kind of amount, never a new system. Nothing below region size is modelled.

## The agreed levels

1. **The world.** A fixed real snapshot of one date. Runs on its own plausibly if untouched. Not at war by default.
2. **What is feasible.** Anything a person might want to do, within what the world represents. The world decides results. No advisors offering options. Information says what is true and never suggests what to do.
3. **Who you are.** A free-floating will inhabiting one nation (nations only). Limits come as consequences, not permissions. You see only what your nation knows.
4. **What exists.** Real things with real properties. No abstract meters. Totals that are real and checkable ("38% approve") are fine.
5. **How you act.** Drag a thing onto a thing and the obvious verb happens. A fixed ring of seven verbs (take, hold, strike, give, move, change, watch) appears only for momentous acts: hard to undo, against a thing's usual purpose, or giving away what's yours.
6. **Time.** One continuous clock, no turns, a speed dial. It slows itself for notable events and never asks anything. Actions take real time.
7. **How the world answers.** Things react only to what reaches them. Stocks create delay. Every change remembers its cause. Nations decide like the player. People choose simple responses (comply, work, protest, leave, fight).
8. **What you see.** The map is the screen, down to about city scale. You see as your nation knows. Details and why-chains on demand. No dashboards. "Let them fight, I steer": the smallest military thing the player acts on is an army or a front. Generals never recommend; a front shows its state (advancing, stalled, falling back, losses, supply) and stops if its task becomes impossible.
9. **What makes it a game.** No built-in goal, no scenarios. Your own ambition is the spine of a session; the world's pressure threatens it. Your own regions are tinted by condition. No fixed game length; a one-to-three-hour sitting covers months to a couple of years.

## First slice

- **Scope.** East Asia in depth: China, Taiwan, Japan, North and South Korea, and US forces there. The rest of the world is present but thin (the US, Europe, Russia and major trading partners act, trade and react without district detail).
- **Amounts in the first slice.** People (count and mood), food, fuel, goods, money, factories, forces, technology.
- **Deferred.** Finance beyond budget and debt, detailed demographics, splits inside nations, deception, nuclear use, weather.
- **Build order.** Each step gates the next.
  1. A headless harness that runs a year and checks it against real 2025 figures.
  2. Data for the region.
  3. The core: regions, amounts, links, owners, the four processes, the clock.
  4. Owners deciding, simply at first.
  5. A map to watch.
  6. The player steps in as China.

## Rules for building

- Every number carries a label: **measured** (computed by a script from a named input), **sourced** (quoted from a named document), or **guess** (judgement with no document).
- Data is fetched and built by scripts so anyone can rerun them.
- Prefer the simplest rule that can be measured. Add to a rule only where the watched year looks wrong.
