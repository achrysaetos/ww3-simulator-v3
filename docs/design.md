# Design

What the game is, what it should feel like, where it stands and where it is going. Settled with Cal in conversation from 24 October 2026 onward. Each part says whether it is **agreed** with Cal or **proposed** and still awaiting Cal. Every agreed part stays open to amendment when a real case shows it is wrong. How the engine implements this is in `docs/core.md`; how to work on it is in `AGENTS.md`.

## The vision

The most capable, realistic world simulation we can build, made into a game that is genuinely enjoyable. Anything possible in real life should be representable, but the player should only ever feel the parts that bear on what they want.

The game starts as the real world on one date, built from sourced data, and runs on its own. The player is the free-floating will of one nation. Wherever the player steps in, the nation follows that intent; everywhere else it carries on by its own habits. The player can attempt anything a person might want, and the world's rules decide what happens. Every other nation, and every population, decides under the same rules and sees only what it knows. There is no built-in goal. The player brings an ambition; the world supplies the pressure.

## What makes it a game: intentionality, not gimmicks (agreed 25 Oct)

Cal played the build on 25 October and found it did not feel like a game: units were bubbles, kit was invisible, and nothing the player did shaped a force they could be proud of. The diagnosis: we had built a simulation an auditor can read, not one a player can feel.

**The rule.** Every feature has three things, or it is unfinished:

1. **A face.** The player can see it while playing, not only as a number in a panel.
2. **A lever.** The player can change it, at the level a head of state would.
3. **A moment.** There is a point where it visibly pays off: "your J-20s won the air over the strait, so the landing went in."

A system with none of the three stays invisible underneath or is cut. Effects added for their own sake (explosions, badges, music, veterancy stars as decoration) are gimmicks and are not wanted.

**The loop the player should live in.** I want something. I can see what stands in my way. I commit scarce things toward it, and every choice costs something else. I watch the plan meet reality. I can tell why it worked or failed, and it was my doing. Pride and regret come from that ownership.

**Feature test.** For any feature, ask: what decision does this create, and how will the player see that it mattered?

## The aim as the spine (proposed 25 Oct, awaiting Cal)

The world creates situations (an election swing, a carrier leaving, a drought, a rival's build-up); the player supplies the intent.

- The player declares an aim by dragging their flag onto a target: take, protect, grow, punish or win over. Few and coarse, changeable at any time. No quests, no scripted goals.
- The aim focuses what the player sees: the three or four biggest obstacles between them and the aim, each with a live number ("Taiwan's air defence 70% intact; landing lift 2 of 8 brigades; strait closes in 6 weeks"). It shows the truth that matters, never a suggestion.
- Each lever visibly moves an obstacle, so trade-offs are felt (landing ships instead of J-20s moves lift, not air defence).
- AI nations have aims and obstacles too, and their intent is readable through intelligence, so their moves are puzzles to answer rather than noise.

## The faceless systems and how to give them faces (proposed 25 Oct)

An audit on 25 October found the deepest systems had neither face nor lever: kit, battles, supply, public opinion and AI intent. The plan:

| System | Face | Lever | Moment |
|---|---|---|---|
| Kit, your arsenal | Formations show what they field (real types and strength) | What factories make and which formations get it | Battle reports name what decided it |
| Battles | The clock slows and the front opens on the map: both sides' kit, strength draining, odds swinging | Before: when, with what, what support. During: one call only, commit the reserve or pull back | Breakthrough, rout or last stand called out; the formation's history records it |
| Supply | Lines from depots to fronts, thickness for volume, red when cut; days left per formation | Depots, rail, convoy escorts, strikes on their lines | "7th Corps is out of fuel; the attack stalls" |
| Public opinion | Cities shift colour with mood; a few real voices drawn from polls; the leader's standing | Speeches and framing, rationing, concessions, crackdowns, who gets blamed | Election night, a swelling protest, a coup to survive |
| AI intent | Intelligence shows each rival's likely aim and preparations, with confidence | Threats, reassurance, deals, deterrent moves | A crisis where they decide, and whether your signal landed |

Formations become things the player owns: named (73rd Group Army, the Liaoning carrier group), with real kit, a history, veterancy earned in battle and commanders with traits. Shaping them happens between battles, never in them.

On top sits a presentation layer done with purpose: a consistent stylised art direction (a beautiful war room, not a debug view), sound and music that follow tension, and a first ten minutes that teaches by playing one aim through. The bar is a great-looking stylised strategy game: Hearts of Iron's depth, Into the Breach's clarity, Frostpunk's drama. A full AAA art budget is out of reach; AAA intentionality is not.

Proposed order: the aim spine, then the arsenal, then watchable battles (one complete loop: want, build, fight, own the result), then supply, opinion and AI intent, with art and sound alongside.

## The core abstraction (agreed 24 Oct)

**The world is regions holding amounts of things, joined by links, each owned by someone who decides.**

| Piece | What it is |
|---|---|
| Regions | Real districts, merged so each is at least about 4,000 km2. Seas are zones of similar size. |
| Amounts | Real quantities in a region: people (by age group), goods, money, capacity, forces, kit, munitions. Properties ride along as totals (people holding a belief). |
| Links | Roads, rail, sea lanes and borders between regions. Treaties, trade and stances are links between owners. |
| Owners | Nations. They hold regions and amounts and decide from their own picture of the world. Laws and policies are settings on owners. |

Four processes change the world: **convert** (amounts become other amounts), **flow** (amounts move along links), **contest** (fighting, capture, destruction, protests, coups, elections) and **change over time** (ageing, wear, beliefs drifting). Anything new is a new kind of amount or a new rule row, never a new system.

## The agreed levels (24 Oct, amended since)

1. **The world.** A real snapshot of 1 January 2025 that runs on its own plausibly if untouched. Not at war by default.
2. **What is feasible.** Anything a person might want to do, within what the world represents. The world decides results. No advisors offering options; information never suggests actions.
3. **Who you are.** A free-floating will inhabiting one nation. Limits come as consequences, not permissions. You see only what your nation knows.
4. **What exists.** Real things with real properties. No abstract meters. Checkable totals ("38% back the government") are fine.
5. **How you act.** Drag a thing onto a thing and the obvious verb happens. A verb ring appears only for momentous acts. Keys send part of a force.
6. **Time.** One continuous clock with a speed dial. It slows itself for big moments and compresses quiet months. Actions take real time.
7. **How the world answers.** Things react only to what reaches them. Stocks create delay. Every change remembers its cause. Nations and people decide under the same rules as the player.
8. **What you see.** The map is the screen. Details and why-chains on demand. No dashboards. Battles are fought by generals: the player chooses where, when and with what, never controls units inside a battle (Cal rejected in-battle control as "too granular", 25 Oct).
9. **What makes it a game.** No built-in goal and no scenarios. The player's own aim is the spine; the world's pressure threatens it. See the two sections above.

## Foundation versus detail (agreed 25 Oct)

Cal's direction: build the core foundation without overindexing on details, then make it an enjoyable game. Expert forecasts are guesses too, with many hidden factors, so the game does not chase them. Checks catch absurd results (off by several times), nothing finer.

**Core, keep and deepen:** the connected engine with why-chains; the real map, people, output and trade; drag to act; forces made of people with automatic battles weighing troops, kit and ground; supply; goods and prices; fog; beliefs as shares of people; building and investment; AI war aims, entry and peace; a calm map; saving.

**Simplified on 25 Oct because it was overindexed:** per-user rationing tables became one shortage curve per good; a separate leading-edge chip stock folded into chips (high prices now cost buyers output); three munitions became one stock and the player's reserve slider went; satellite schedules and treaty sharing rules became simple sight (own land, force reach, allies); about 2,400 strikeable sites became 385 named ones, with the rest folded into district capacity; forecast-matching checks were cut to one sanity gate (`npm run check`).

**Deferred as detail:** calibration against more events beyond a few sanity checks, wounded soldiers as a separate account, roads and railways the player builds, deception, organisations below the nation, street-level zoom, the rest of the world beyond a thin layer.

## Where it stands (25 Oct, late)

Playable as China, Taiwan, Japan, South Korea or North Korea. The US is a deciding AI nation but not playable. Built: real districts, population, output and trade; real sites, goods with prices, munitions; named formations with real kit, drawn as Atlas tokens; the aim flag and its obstacles strip; what the arms works make; battle cards with kit, odds, moments, reserves and pull back, and experience; supply you can see; opinion with voices, relief and crackdown; fog and an intelligence line on foreign nations; AI nations that start wars rarely, with a claim, when not deterred, after a visible buildup; weather drawn on the sea; politics, building, statecraft and saves.

Rough judgement (guess): about two thirds of the East Asia vision and a third of the whole-world vision. Inputs are mostly sourced; behaviour constants are almost all guesses, checked only against absurd results. The biggest gaps: fun is unproven until Cal plays; the air war drives outcomes but cannot be seen or steered; the US has no people, so its will cannot waver; there is no escalation ladder below war or nuclear layer.

## Open questions for Cal

- Build the rest of the Atlas Alive look (pencil route and stamp, blackouts and wrecks, headlines and a chronicle)?

## Rules for building

- Every number carries a label: measured, sourced or guess.
- Data is fetched and built by scripts so anyone can rerun them.
- Prefer the simplest rule that produces what the player sees. Add to a rule only where play shows it wrong.
- Every feature passes the face, lever, moment test before it is called done.
