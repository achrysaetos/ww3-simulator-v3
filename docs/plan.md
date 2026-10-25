# Implementation plan

This is the build plan from where the game stands on 25 October 2026 to the vision in `docs/design.md`. It is written for an agent arriving with no context. Follow it in order. Each phase ends in something Cal can play.

Read first, in this order: `AGENTS.md` (how to work and Cal's taste), `docs/design.md` (the vision and the face/lever/moment rule), `docs/core.md` (how the engine works). Skim `docs/decisions.tsv` for the last 30 rows.

## 0. The one idea to keep in your head

The engine is good. The game is missing. Players feel nothing because the deepest systems have no **face** (seen on screen), no **lever** (something the player changes) and no **moment** (a visible payoff). Every phase below gives one system its face, lever and moment, all organised around the player's **aim**.

If a task you are doing does not add a face, a lever or a moment, or the foundation one of them needs, stop and ask yourself why you are doing it.

## 1. How to run every phase

Do these steps for each phase. Do not skip steps; the checks have caught real bugs every time.

1. **Re-read the phase.** Write its data shape as TypeScript types first (in a scratch file or the PR description). Getting the shape right makes the code obvious. Use the `pstack:architect` skill when the phase crosses module boundaries.
2. **Subtract first.** Look for code the phase makes obsolete and plan to delete it in the same change. Never leave an old path and a new path side by side.
3. **Build in small units.** Each unit ends with `npx tsc --noEmit` and `npx vitest run` passing, and a commit.
4. **Add behaviour tests** that would fail if the feature broke (see each phase's "Prove it"). Test what the player sees, not internals.
5. **Add or update a verify recipe** in `.claude/skills/verify/recipes/` that drives the feature through the real map with the real mouse, and a feature file in `.claude/skills/verify/features/`.
6. **Run every check** listed in `AGENTS.md`, and every recipe with its `play=` query. Rerun a timing failure alone before believing it.
7. **Look at it.** Take screenshots with the recipe and look at them yourself. Is the screen calm? Would a stranger understand it? If not, fix it before showing anyone.
8. **Log decisions** in `docs/decisions.tsv`, one row per real choice (6 tab-separated columns).
9. **Update docs.** `docs/core.md` for engine changes, `docs/design.md` "Where it stands" for the player-visible change.
10. **Publish and tell Cal** in a few short sentences: what you can now do, what to try first, the screenshot, and anything you are unsure of. Then continue with the next phase unless Cal redirects.

## 2. Rules that will save you

- **Topics are data, not modules.** A new kind of thing is a new row (a rule in `rules.ts`, a kind in `world.ts`, a data entry), never an "economy module" or "battle subsystem" with its own rules.
- **Same rules for everyone.** The player and AI nations use the same orders (`orders.ts`) and laws. If you give the player a lever, AI nations get it through `habits.ts` too.
- **Nations decide from what they have seen.** AI code reads foreign forces through `believed` in `knowledge.ts`, never the truth.
- **Every write goes through the cause recorder** so why-chains keep working (`why.ts`).
- **Determinism.** No `Math.random`, no iteration over `Map` insertion order that depends on timing, no wall-clock. Noise is `hash01` of seed, place and day.
- **Saves.** New state goes into `State` as typed arrays or plain data so `save.ts` picks it up. Keep `tests/save.test.ts` passing; bump `SAVE_FORMAT` if the meaning of a field changes.
- **Labels.** Every new number carries measured, sourced (with the source) or guess, in code next to it.
- **Speed.** `tools/year.ts` must simulate a year in under about 3 seconds. Profile (`node --cpu-prof`) before optimising; the hot spots are usually in `laws/convert.ts`, `reactions.ts` and `laws/supply.ts`.
- **Calm screen.** Nothing new on the map unless it matters at that zoom. Prefer showing something only when selected, or only at a close zoom.
- **No option menus.** Levers are drags, chips the player presses, or a slider in a panel. Never a list of "suggested actions".
- **No tuning to pass a check.** If a sanity check fails, find the cause through the why-chain. Checks catch absurd results; they are not targets.

## 3. Phase 0: finish the simplification (if not already merged)

On 25 October the overindexed internals were simplified (one shortage curve per good, one munitions stock, simple sight, 385 named sites). The last step was cutting the checks to one "nothing absurd" gate with a single command. Check `git log` for "sanity gate" or similar. If it is missing, do it: about 20 player-visible checks with wide bands (within about 3x), drop forecast-matching bands, one `npm run check` that runs everything headless.

## 4. Phase 1: formations are real things (foundation)

**Why.** Today forces are anonymous counts per region and owner (`force[(region * OWNERS + owner) * FORCE_KINDS + kind]` in `world.ts`), with equipment (armour, artillery, air defence) the same way. The 434 real formations in `data-build/out/world.json` (`formations`, each with name, owner, place, troops, source) are used only to place troops at the start and then forgotten. Nothing the player can grow attached to exists. Every later phase (arsenal, battles, history, supply per formation) needs formations as entities.

**Data shape.**

```ts
// world.ts (sketch)
export interface FormationDef {        // static, from the snapshot
  readonly name: string;               // "71st Group Army, 179th Combined Arms Brigade"
  readonly owner: number;
  readonly arm: 'army' | 'navy' | 'air';
  readonly command: number;            // theatre command index (commands.ts uses these)
  readonly label: Label; readonly source: string;
}
// State (dynamic, preallocated to MAX_FORMATIONS, a dead slot has alive = 0)
formation: {
  alive: Uint8Array;                   // 1 if in use
  owner: Int16Array;
  region: Int32Array;                  // where it stands
  arm: Uint8Array;
  people: Float64Array;                // troops, sailors or aircrew
  kit: Float64Array;                   // [f * KIT_TYPES + t] systems of each kit type (phase 3); start with the 3 equip classes
  readiness: Float64Array;
  experience: Float64Array;            // 0..1, grows in battle (phase 4)
  nameId: Int32Array;                  // index into names (defs, or generated "1st Detachment of ...")
}
```

- Every soldier, ship and plane belongs to exactly one formation. Forces not covered by a named formation go into one **garrison** formation per region and owner, named after the district ("Fuzhou garrison").
- Region and owner totals become a **derived view**, computed once per day into the existing force arrays, so laws that only need totals (supply, sight, strikes, battle strength) keep working unchanged at first. Migrate them to formations later only where it adds a face or lever.
- Orders that move forces (`move`, `take`, `give`, `strike`, `blockade` in `orders.ts`) gain an optional `formation` field. With it, that formation moves. Without it (a drag of "a share of what stands here"), the move takes whole formations nearest the share, splitting one only if needed into a new formation named "Detachment of X".
- Battles stay region-level (Lanchester in `laws/contest.ts` `battleLaws`). Losses are shared across the formations present: the front ones (highest kit share) take theirs first, which matches today's "kit to the front first" behaviour.
- Reinforcements and new recruits join the formation of their region that is furthest below its starting strength, else the garrison.

**Steps.**
1. Add `FormationDef` parsing in `snapshot.ts` from `world.formations`, plus navy groups (one per naval base fleet) and air wings (one per air base wing). Assign every starting force to a formation; put the remainder in garrisons. Invariant test: per region and owner, formation sums equal today's starting force totals exactly.
2. Add the `formation` arrays to `State` (preallocated, saved by `save.ts` automatically). Add `deriveForces(state)` that rebuilds region totals from formations, called once per step before the laws.
3. Make battles, strikes, attrition, recruitment and capture write to formations (losses shared as above) and then rederive. Keep `tools/year.ts` and personas passing.
4. Change moves to move formations. Keep the share drag working; add a formation field to orders.
5. UI: replace anonymous badges (`src/ui/badges.ts`) with formation chips. Zoomed out, keep the theatre command marks (`src/ui/commands.ts`). Closer in, show each formation's name on hover and its chip; clicking opens a **formation card** in the panel: name, where, people, kit by class, readiness, and (later) history. Dragging a chip moves that formation.
6. Habits (`habits.ts`) keep working on region totals; only `move` orders need to name formations. Do not rewrite AI decisions in this phase.

**Prove it.**
- Unit test: starting sums match; a battle removes losses from formations in the region and the sums still match; a move of a named formation moves exactly it; save/load keeps formations.
- Recipe `formations.cjs`: play China, click a brigade near Fuzhou, see its name and strength in the panel, drag it to Xiamen, see it arrive under the same name.
- Year gate, personas and fuzz unchanged within noise.

**Pitfalls.** Do not let formation count grow without bound (merge empty ones, reuse dead slots). Keep the step deterministic: iterate formations by index. Do not draw 400 chips at the East Asia zoom; Cal hates clutter.

## 5. Phase 2: the aim (the spine)

**Status.** Proposed to Cal on 25 Oct; check `docs/design.md` "Open questions" and the latest decisions rows for Cal's answer before starting. If Cal has not answered, build it behind the smallest surface and show it.

**Why.** The player needs to want something, see what stands in the way, and see their choices move it.

**Data shape.**

```ts
type AimVerb = 'take' | 'protect' | 'grow' | 'punish' | 'win';
interface Aim { readonly owner: number; readonly verb: AimVerb; readonly target: number /* region, or owner for punish/win */; readonly since: number /* day */ }
interface Obstacle { readonly key: string; readonly label: string; readonly value: number; readonly goal: number; readonly unit: string; readonly why: CauseRef }
// One function per aim verb, a table, not a switch spread across files:
const OBSTACLES: Record<AimVerb, (w: World, aim: Aim, seen: Picture) => Obstacle[]> = { ... };
```

- Obstacles are computed from what the nation **knows** (its picture), never the truth, and each links to a why-chain.
- Start with **take** (the Taiwan case) and **protect**. Obstacles for take a region across water: enemy air defence intact (share), enemy troops on the target versus what your lift can land (brigades of brigades needed at 3:1), sea control around the target, days until the weather window closes (`season.ts`), and the outside power's resolve (the entry stake from `habits.ts` `enterWars`, as a plain number). For protect: enemy forces near, your air defence, your stocks in days, your public's backing.
- **Lever: dragging your nation's flag** (a chip in the nation panel) onto a region or a nation sets the aim. The game shows a small strip of the 3 or 4 obstacles at the top or bottom edge, in plain words, live. No advice text.
- AI nations get aims from what their habits already do (`campaigns` in `habits.ts` gives take/punish/defend). Store them in the same `Aim` shape so later phases can show them.

**Prove it.** Test that each obstacle moves when its cause moves (strike air defence sites, the share falls; build landing ships, lift rises). Recipe `aim.cjs`: play China, drag the flag onto Taiwan, read the strip, blockade, watch "sea control" rise over days.

**Pitfalls.** Never show a "next step" or a score. Never show the true value of something the nation has not seen. Keep it to at most four obstacles.

## 6. Phase 3: the arsenal (kit with a face and a lever)

**Why.** Kit decides battles in the engine (`kit.ts`), but the player never sees it or chooses it.

**Data shape.**
- Add a data table of **real kit types** per nation, built by a script in `data-build/` from open sources (SIPRI arms transfers database, Wikipedia equipment lists, IISS figures where quoted publicly): `{ id, name: 'Type 99A', class: 'armour', owner, quality: 1.3, cost, label, source }`. Classes are the existing ones (armour, artillery, air defence) plus air (fighter, bomber), naval (destroyer, submarine, landing ship), missile. Quality multiplies the class values in `kit.ts`. Keep it to about 5 to 10 types per major nation. Do not model sub-variants.
- Formation kit becomes counts per type (`formation.kit[f * KIT_TYPES + t]`). Battle strength sums count times class values times quality.
- **Lever: production.** Each nation's arms works (`KIND.arms`, `laws/build.ts`) produce by a **production plan**: shares across kit types, set in the nation panel by dragging type chips into an order (simple reorderable list, no spreadsheet). AI nations keep today's "furthest short" habit as their plan.
- **Lever: assignment.** New kit goes to formations by rule (the formation furthest below its target mix), and the player can drag a kit chip onto a formation card to send the next deliveries there.
- **Lever: training.** A formation set to "train" leaves the front, gains readiness and experience slowly, and costs money. One toggle on the formation card.

**Face.** The formation card shows its kit as rows of type names with counts, with a small silhouette icon per class (draw simple, clean vector shapes in `src/ui/icons.ts`; no clip art). Production shows a short line in the nation panel: "Next: 12 J-20 in 30 days".

**Moment.** A new batch rolls out: a quiet toast "12 J-20 joined the 9th Air Brigade". Battle reports (phase 4) name decisive kit.

**Prove it.** Test: changing the plan changes what is made; a formation with better kit wins more against the same troops. Recipe: set China's plan to landing ships, run 90 days, see lift in the aim strip rise.

**Pitfalls.** Do not build a tech tree, research screens or a parts economy. Quality numbers are guesses; label them.

## 7. Phase 4: battles you can watch

**Why.** Battles are the emotional core and today they happen off-screen.

**Data shape.**

```ts
interface Battle {
  readonly id: number; readonly region: number; readonly started: number;
  readonly sides: readonly [number, number];           // owners
  readonly formations: readonly number[];               // present at the start, updated daily
  log: { day: number; strength: [number, number]; odds: number; beat?: string }[];
  state: 'fighting' | 'won' | 'lost' | 'stalled';
}
```

- A battle begins when hostile land forces share a region (or a landing hits a coast) and ends when one side breaks, retreats or the front stalls for N days. Derive it from `battleLaws` without changing its maths; the battle object is a record and a face.
- **Beats** are named moments detected from the numbers: a breakthrough (defender strength falls below half in a day), a rout, a last stand (a formation holds while outnumbered 3:1 for a week), air superiority won, out of fuel. Each beat names the formation and, if one kit type did most of the damage, the kit.
- **Clock.** When a battle involving the player begins, the game slows to a day a second (it already has speed control in `src/ui/main.ts`) and returns to the player's speed when it ends. A setting can turn this off.
- **Face.** The battle region opens on the map: both sides' formation chips facing each other along the front line (`src/ui/fronts.ts` already draws fronts), artillery and air arcs drawn briefly (`src/ui/raids.ts` style), two strength bars draining, the odds as a single plain number ("odds 3 to 2 in your favour"). Close it with a click; it never blocks the map.
- **Lever.** Before: where, when (the aim strip shows weather), with which formations and what air support (existing drags). During: **one** choice, offered as two plain buttons on the battle face, "Commit reserve" (sends formations from adjacent regions) or "Pull back". No other control.
- **Moment.** The beat is called out in one line. When the battle ends, each formation's card gets a history line ("Took Kinmen, 14 Mar 2025") and experience grows with the fighting it survived. Experience adds a small strength bonus (guess, label it).

**Prove it.** Test: a scripted landing produces a battle with beats and an outcome; experience rises; history lines exist. Recipe: play China, land on Kinmen, the clock slows, the battle face shows, press "Commit reserve", see the result and the history line.

**Pitfalls.** Do not add unit control, formations' positions inside the region, or a separate battle screen that hides the map. Keep the engine's battle maths as it is unless a test shows it wrong.

## 8. Phase 5: supply you can see

**Why.** Supply decides wars in the engine (`laws/supply.ts`, `planSupply`) and is invisible.

- **Face.** Draw supply lines from depots and ports to the player's fronts only when a formation or front is selected, or at a close zoom: line thickness for volume, colour turning red when the line is cut or contested. The formation card shows "Fuel for 9 days, ammunition for 14".
- **Lever.** Build a depot (a new build kind in `build.ts`) or a railhead; escort convoys (a `hold` on a sea zone already protects lanes); strike the enemy's depots and ports (existing strike drags, now visibly cutting their lines).
- **Moment.** "7th Corps is out of fuel; the attack at Hsinchu stalls." When the player cuts an enemy line, their front visibly slows.

**Prove it.** Test: cutting the line lowers days of fuel and slows the advance. Recipe: strike a port behind an enemy front and watch its supply line turn red.

## 9. Phase 6: public opinion with faces

**Why.** Beliefs are deep (`beliefs.ts`, `laws/change.ts`, `laws/politics.ts`) but appear as one panel sentence.

- **Face.** Own cities tint by backing for the government at a close zoom. A few **voices**: short sentences generated from the region's belief shares and their largest cause ("Kaohsiung dock worker: fuel costs triple, and for what?"). Pick the speaker from the region's age group and largest job; template the line from the cause in `why.ts`. Never invent facts; each voice traces to a number. The leader's backing shows next to the date.
- **Lever.** A small set of statecraft levers, each a real policy with costs: **rationing** (spreads shortage, lowers anger from prices, costs output), **concessions** (raise backing, cost money), **crackdown** (cuts protests now, cuts backing and loyalty later), **speech** (shifts blame for hardship toward the enemy, works only while the story is believable: a war you started gets less). Add them as `change` settings and laws, not a new subsystem.
- **Moment.** Election night (real dates are in the data), a protest swelling across the map, a coup attempt the player sees coming in the voices.

**Prove it.** Test each lever moves backing in the expected direction with its cost. Recipe: blockade Taiwan as China and read Taiwanese voices change over months.

## 10. Phase 7: readable AI intent, and AI that starts things

**Why.** AI nations act, but the player cannot read why, so their moves feel like noise.

- **Face.** The intelligence line on a foreign nation's panel shows its likely aim and preparations from what you have seen, with a confidence word ("likely: protect Okinawa; two carriers moving north; confidence moderate"). Derive from that nation's `Aim` (phase 2) seen through your picture; confidence from the age and kind of your looks.
- **Lever.** **Signals**: threats, reassurance, deals. Add a `signal` order (to, kind, about) that AI habits weigh in their entry and aim choices. Deals with conditions ("stop the blockade and we lift the export ban") are offers the AI accepts or refuses by its own stakes.
- **AI that starts things.** Only after Cal's answer (see `docs/design.md`). Recommended default: AI nations pick aims from real motives (claims, threats, opportunities), act on them rarely, and only when their own obstacle picture looks favourable. This makes an untouched world move.
- **Moment.** A crisis where the AI decides, and the intel line shows whether your signal changed its aim.

**Prove it.** Test that a credible threat lowers the US entry stake or raises it as expected; that an AI with a motive and a favourable picture acts within a year in some seeds and not in others.

## 11. Phase 8: presentation and pacing

Run alongside phases 2 to 7, a little each phase.

- **Art direction.** One consistent look: the clean map Cal picked on 25 Oct ("look A"), refined into a war-room style. A small palette, one typeface (Inter is in use), clean vector icons. Check every screen at the East Asia zoom and the strait zoom.
- **Sound.** Quiet ambient in peace; tension rises with crises and battles; short, tasteful cues for beats and deliveries. Web Audio, small files, off by default until the player clicks Start.
- **Pacing.** Auto-slow on big moments (war declared, battle begins, government falls, election night), auto-resume after. Quiet months compress.
- **First ten minutes.** A start that teaches by playing one aim through: pick China, the strip shows Taiwan's obstacles, the first drag, the first battle. No tutorial popups; the existing help card plus the aim strip carry it.

## 12. Later, after Cal has played the loop

In rough order: the US and Russia as playable nations; the rest of the world in thin then deeper detail (watch the speed budget; the engine was designed to scale to about 15,000 regions); organisations below the nation (companies, parties, militias); roads and railways the player builds; deception; refugees returning and wounded recovering.

## 13. Definition of done for any feature

- It has a face, a lever and a moment, or it is foundation one of them needs.
- It works for AI nations through the same orders and laws.
- Every check passes; a recipe drives it through the real map; screenshots look calm.
- Numbers are labelled; decisions are logged; docs are updated.
- Cal can try it in the published build, and you told Cal in plain words what to try.

## 14. When to ask Cal

Ask only about taste and product direction: what the game should feel like, which aim types matter, whether AI may start wars, art direction choices. Ask once, recommend an option, keep building your recommendation while you wait. Never ask about something you can find out by running it.
