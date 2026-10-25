# The simulation core

How `src/engine` turns the design (`docs/design.md`) into code. Read this before changing the engine.

## Shape

**The world is a reaction network over one array of cells.** A cell is `holder * KINDS + kind`, where a holder is a region (land, sea, outside) or an owner's **seat**. A seat is a region with no area that holds what belongs to the nation as a whole: its treasury and its technology. So taxes, budgets and arms purchases are ordinary recipes that move amounts between a region and its holder's seat, and a thin outside power is just an owner holding one big region.

Forces are the one amount that needs a second index, because several owners can stand in the same region. They live in their own array, `force[(region * OWNERS + owner) * FORCE_KINDS + forceKind]`, with readiness beside them.

**All four processes are reactions.** A reaction has a rate in units per day, set by its law, and a list of `(cell, coefficient)` terms. The daily step computes every rate, rations shared inputs proportionally, then adds `rate * coefficient` to every term.

| Process | Law | Example rows |
|---|---|---|
| Convert | Leontief: `min(capacity, input / per)` times modifiers | farming, eating, manufacturing, taxation, arms production |
| Flow | pressure: capacity times the gap in scarcity between two ends | food by rail, fuel by sea, trade with a counter-flow of money |
| Contest | Lanchester: losses proportional to hostile strength | battle, blockade, strike |
| Change over time | linear growth, or relaxation toward a target | births and deaths, wear, mood, technology |

Topics are rows in `src/engine/rules.ts`. A new kind of thing is a new row, never a new module. Every coefficient is a named, labelled parameter (measured, sourced or guess) so the harness can tune it by name.

**Causes are kept per cell.** Every write goes through one function that remembers the largest contributor to each cell today: the reaction and its binding constraint (the input that ran short, the link that was full, the order that drove it). A why-chain follows those pointers until it reaches an order, a drift or the starting snapshot. The chain stops at anything the asking nation cannot see.

**Owners see pictures, not the truth.** Each deep owner keeps an estimate, age and uncertainty for what it can watch in foreign regions. The map and every AI read the world only through a `View`, which has no method that returns the truth.

**One order type for everyone.** An order is an owner applying one of seven verbs (take, hold, strike, give, move, change, watch) to a target; making peace, stopping trade and entering a war are orders too. It becomes an intent, and intents become reactions, so orders take as long as the world allows. An order the player gives overrides the nation's habit for the same thing.

**Entering a war is a decision; starting one is the player's.** An attack is war with the target and, at once, with its treaty allies (`declareWar`). Any other nation that fights does so through the `enter` order, which joins a war already under way and so is open to habits. Each pair at war carries a commitment (`State.commit`): full, or limited, which is air strikes from bases the nation may fly from and nothing more. Every AI nation enters by the same rule (`habits.ts` `enterWars`): full once its own land or bases are struck; for a partner, limited against a bombing campaign and full against troops ashore, when its forces can reach; and as the host of an ally's bases, limited once that ally fights in full and the enemy fights near its shores, if its public is not against it. An ally's wings fly from a host's land only once the host is at war too. An overseas power fighting in full brings in forces from outside the map by lift (`laws/convert` `lift`).

**Determinism.** Fixed loop order, no random state (noise is a hash of seed, place and day), and only `+ - * / sqrt min max` inside the step.

## Synthesis decision

Three candidate designs were sketched in parallel (`docs/arena/`). The cross-judge and I both found the same core in all three: struct-of-arrays cells, topics as rule rows, one dominant cause per cell, per-owner pictures behind a read-only view, and one order type with the player's will over habits.

- **Base: candidate 1, the reaction network**, because it unifies all four processes in one loop and its seats remove every special case for national stocks and thin powers.
- **From candidate 3:** causes recorded on every write rather than from weekly checkpoints, so "why did this fall yesterday" works; a money counter-flow on trade so volumes are priced; the seven-verb order union.
- **From candidate 2:** properties stored as totals (mood mass rather than mood), so moving people carries their mood with no extra code; why-chains filtered by what the asker can see.
- **Rejected:** candidate 1's copy-on-write structure with stamped facts (too much to read for what it buys); candidate 2's task holders and grip amount (more concepts than the first slice needs); candidate 3's single unowned force stock (cannot represent an invasion).

## Goods, prices and munitions

**Goods are kinds like any other.** Food, crude oil, fuel, gas, coal and chips (`GOOD_DEFS` in `src/engine/goods.ts`) are held by every region and by the world market, which is the seat of the outside world (`WLD`). Food is counted in person-days, so a region eats its people in food each day. The rest are in their trade units: barrels, tonnes of LNG, tonnes of coal, dollars of chips at 2024 prices. Steel is merged out: every deep nation makes at least the steel it uses (goods.json), so a steel stock would never run short and would change nothing. Crude and fuel stay apart because refineries are things a strike can wreck.

**Making and using.** Farms make food from hands. Wells and mines make crude, gas and coal at the nation's trend, landing home crude at its refineries. Fabs make chips by their share of the nation's fabs, as far as the grid allows. Refineries turn crude into fuel barrel for barrel, as fast as the nation used fuel yesterday against 2024. Industry and homes use fuel, gas, coal and chips per dollar of output and per person. Power plants burn their share of each fuel by MW. Each use is its own reaction, so a shortage shows next day as a share of need met. Output then falls by the good's dependence (fuel 0.5, gas 0.2, coal 0.2, chips 0.25; guesses). The grid also loses the plants that went without fuel.

**The price rule.** Each supply network prices each good once a day as `price0 * (normal / now)` between half and ten times, where `normal` is the days of stock the nation keeps (goods.json) times today's need. It is then pulled toward the world price as far as the nation imports the good (`net0 / use0`). The world price follows the same rule on the world market's stock against its normal 60 days of the box's trade. The market law is still one reaction per network and good. Its coefficients sum to zero, so it only moves goods.

**Trade.** A deep nation buys each good to cover what it does not make and to refill its stocks over 30 days toward at least what its 2024 use called for. A nation with a surplus sells it. The trade spreads over its open import lanes by where the good lands: gas at its LNG terminals, crude at its refineries, the rest evenly. Each lane carries at most twice its 2024 share, scaled by how open it is and, for gas, by how much of the terminals at its end stand. Every trade reaction moves the good between the port region and the world market and pays the world price the other way, so goods and money are both conserved. Exports a nation's former buyers no longer take are not sold. Other exports pay for a nation's goods bill as they did in 2024, as far as they still reach market.

**The rest of the world** supplies the world market with what the box has come to expect to buy. It tracks the box's net purchases over a year (`worldAdjustDays`), and its spare capacity refills the market's stock by at most a tenth of normal trade a day. A blockade or a run on gas is felt as a world price. Ten years of growth are absorbed.

**Munitions** (missiles, interceptors, shells) are stocks at each seat, from goods.json; United States stocks are counted at `usInRegionShare` of the worldwide total. Strikes fire missiles, defending surface-to-air kit fires interceptors, and battles fire shells on land and missiles at sea. Each firing is a reaction, so rationing caps it at what is left, and the share fired is tomorrow's `ammo`. Out of missiles, a strike does `1 - missileShare` of its damage. Out of interceptors, air defence kit stops defending. Out of shells, artillery keeps `dryFire` of its firepower. Arms works make munitions at their peacetime pace, drawing chips. Above the peacetime budget a nation buys up to three times that pace at unit cost.

**People adapt to dear food:** they waste less of it, down to `1 - foodWaste` of the peacetime supply once its price has doubled. Farms keep working whatever the public's mood.

## Growth and building

**Capacity grows only by investment.** Each day a region adds `savings x yesterday's output / (rebuildCostYears x 365)` of capacity, where savings is the nation's gross savings share of output (`SAVINGS` in `src/engine/build.ts`: sourced for China, Taiwan, Japan and South Korea, a guess for North Korea). It wears out at `savings / rebuildCostYears x working / working0 - outputTrend`. That one calibrated rate makes an untouched world grow at each nation's sourced trend while its output keeps up with what its workers make. A war or blockade that cuts output cuts investment with it. The rate follows the working share because a shrinking workforce alone does not shrink real economies; they put more capital behind each worker (guess). The law is `investLaws` in `src/engine/laws/build.ts`.

**Wrecked capacity is its own kind.** A strike moves capacity to `KIND.wrecked`. Rebuilding moves it back at `rebuildPerDay`, paying as before, and takes coal, fuel, chips and workers like any building. It uses at most a fifth of the region's workers (`REBUILD_HANDS`, guess). The nation's trend, which its spending, wells and mines follow, is its undamaged capacity (capacity plus wrecked) against the snapshot's.

**Building.** A build order (`{ verb: 'build', at, what }`) starts work in a region the nation holds on a power plant, refinery, LNG terminal, port, air base, factory or arms works (`BUILD_DEFS`, with a sourced or guessed cost and build time each). Each region has one build cell per kind, from 0 to 1. Each day the work moves on by a day of its build time, as far as the region's workers allow, and the treasury pays a day's share. Coal for steel and cement, fuel, and chips come from the region's stocks, so the market brings them there. Its builders are away from their usual jobs and cost output. A strike on the work sets it back, and the crews stand down the next day. Losing the region stops the work and leaves what was built for the next holder.

**New sites are slots.** Every deep land region has one site per buildable kind, appended after the snapshot's sites with size 0 and placed near the region's centre. LNG terminals go only where a sea lane lands and ports only on a coast. A slot counts at its built size once its build cell is done (`siteSize` in `src/engine/sites.ts`). It then has a condition, can be struck and repaired, and shares the work of its kind. Built power plants and refineries share the load of their grid or nation rather than adding demand; a built LNG terminal adds what it lands a year to the gas lanes into its region; a built port adds one to the region's ports. A finished factory adds capacity at the capital-output ratio, and finished arms works add equipment. Slots keep the cell arrays fixed and the sites region-ordered, which recorded causes and every kind-filtered loop rely on (docs/decisions.tsv).

**Nations build by habit under the same rules** (`src/engine/plans.ts`). At each weekly review a nation not played may start one building: power plants or refineries in the region that lost most once it has lost a tenth of them, an LNG terminal when under 80% of its usual gas lands, and arms works at full war on a raised budget. It builds one of each kind at a time, and nothing past half the debt lenders bear. These thresholds are guesses.

## What it deliberately does not do

No per-topic modules. No unit smaller than a region. No scores or meters. No random number generator with state.
