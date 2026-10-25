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
| Change over time | linear growth, or relaxation toward a target | births and deaths, wear, beliefs, technology |

Topics are rows in `src/engine/rules.ts`. A new kind of thing is a new row, never a new module. Every coefficient is a named, labelled parameter (measured, sourced or guess) so the harness can tune it by name.

**Causes are kept per cell.** Every write goes through one function that remembers the largest contributor to each cell today: the reaction and its binding constraint (the input that ran short, the link that was full, the order that drove it). A why-chain follows those pointers until it reaches an order, a drift or the starting snapshot. The chain itself reads the truth, so the region panel offers one only for the player's own forces and those it sees exactly.

**Owners see pictures, not the truth.** Each nation keeps its last look at every region: when, how, and roughly what stood there (`knowledge.ts`, see Knowledge below). The AI's habits and the map read foreign forces only from that picture.

**One order type for everyone.** An order is an owner applying one of seven verbs (take, hold, strike, give, move, change, watch) to a target; making peace, stopping trade and entering a war are orders too. It becomes an intent, and intents become reactions, so orders take as long as the world allows. An order the player gives overrides the nation's habit for the same thing.

**Entering a war is a decision; starting one is the player's.** An attack is war with the target and, at once, with its treaty allies (`declareWar`). Any other nation that fights does so through the `enter` order, which joins a war already under way and so is open to habits. Each pair at war carries a commitment (`State.commit`): full, or limited, which is air strikes from bases the nation may fly from and nothing more. Every AI nation enters by the same rule (`habits.ts` `enterWars`): full once its own land or bases are struck; for a partner, limited against a bombing campaign and full against troops ashore, when its forces can reach; and as the host of an ally's bases, limited once that ally fights in full and the enemy fights near its shores, if its public is not against it. An ally's wings fly from a host's land only once the host is at war too. An overseas power fighting in full brings in forces from outside the map by lift (`laws/convert` `lift`).

**People push back through beliefs, not meters.** Each region holds three beliefs as counts of people: those who back their government, those who back their nation's war (at peace, who would back one to defend it), and those who see themselves as belonging to their nation (`beliefs.ts`). Each starts at a real poll's share where one exists and a labelled guess where none can be taken (China, North Korea). Backing and war support relax toward a target set by what people live through (`laws/change`): casualties by the log of their count per million (Mueller), a rally on going to war that fades, hunger, fuel and power shortages, living costs (the price of food, fuel and gas against 2024, felt up to a doubling), lost work, taxes, printed money, land lost or won, bombed cities, a lost capital, and, for the government, a war people have turned against. They shift at a pace set by the RSF press-freedom score, so China's and North Korea's controlled media slow every shift. People act once a share crosses a line, through laws that already exist: below a quarter backing the government, protests and strikes cut output (`laws/convert`); below a third backing the war, soldiers desert (`laws/people`) and fewer answer the call-up; elections are lost once backing falls ten points below its poll; a government falls after 90 days under 15%; and where no elections are held the generals remove a government whose war fewer than 30% back (`laws/politics`). A new government offers peace (`habits.ts`). The player's nation runs under the same laws, so its war is limited by these consequences and never by a refused order.

**Determinism.** Fixed loop order, no random state (noise is a hash of seed, place and day), and only `+ - * / sqrt min max` inside the step.

**Saves are generic over the state.** `src/engine/save.ts` walks the sim's changing parts field by field: `State`, `Causes` (so why-chains survive), yesterday's `DayReport` (today's laws read it) and the intents, plus the player and the next order id. Typed arrays are stored as runs of one value, about 1 MB a game. A new field in any of these, typed array or plain data, is saved with no edit to the serializer; a `Map` or class instance throws on save. A save is refused unless its format number, a hash of the geography and the layout of every field (names, array types, lengths) match the running build, so a new kind or site that changes `cellCount` makes older saves fail with a message instead of loading shifted. Two things are not checked and need `SAVE_FORMAT` bumped: a change in what an intent's fields mean, and state kept anywhere else (a closure in `createSim`, a scratch buffer that lives across days). `tests/save.test.ts` runs 100 days, saves, loads into a fresh sim and runs 100 more against 200 straight; it fails on any such missed state.

## Synthesis decision

Three candidate designs were sketched in parallel (`docs/arena/`). The cross-judge and I both found the same core in all three: struct-of-arrays cells, topics as rule rows, one dominant cause per cell, per-owner pictures behind a read-only view, and one order type with the player's will over habits.

- **Base: candidate 1, the reaction network**, because it unifies all four processes in one loop and its seats remove every special case for national stocks and thin powers.
- **From candidate 3:** causes recorded on every write rather than from weekly checkpoints, so "why did this fall yesterday" works; a money counter-flow on trade so volumes are priced; the seven-verb order union.
- **From candidate 2:** properties stored as totals (the number of people holding a belief rather than its share), so moving people carries their beliefs with no extra code; why-chains filtered by what the asker can see.
- **Rejected:** candidate 1's copy-on-write structure with stamped facts (too much to read for what it buys); candidate 2's task holders and grip amount (more concepts than the first slice needs); candidate 3's single unowned force stock (cannot represent an invasion).

## Goods, prices and munitions

**Goods are kinds like any other.** Food, crude oil, fuel, gas, coal and chips (`GOOD_DEFS` in `src/engine/goods.ts`) are held by every region and by the world market, which is the seat of the outside world (`WLD`). Food is counted in person-days, so a region eats its people in food each day. The rest are in their trade units: barrels, tonnes of LNG, tonnes of coal, dollars of chips at 2024 prices. Steel is merged out: every deep nation makes at least the steel it uses (goods.json), so a steel stock would never run short and would change nothing. Crude and fuel stay apart because refineries are things a strike can wreck.

**Making and using.** Farms make food from hands. Wells and mines make crude, gas and coal at the nation's trend, landing home crude at its refineries. Fabs make chips by their share of the nation's fabs, as far as the grid allows. Refineries turn crude into fuel barrel for barrel, as fast as the nation used fuel yesterday against 2024. Industry and homes use fuel, gas, coal and chips per dollar of output and per person. Power plants burn their share of each fuel by MW. Each use is its own reaction, so a shortage shows next day as a share of need met. Output then falls by the good's dependence (fuel 0.5, gas 0.2, coal 0.2, chips 0.25; guesses). The grid also loses the plants that went without fuel.

**The price rule.** Each supply network prices each good once a day as `price0 * (normal / now)` between half and ten times, where `normal` is the days of stock the nation keeps (goods.json) times today's need. It is then pulled toward the world price as far as the nation imports the good (`net0 / use0`). The world price follows the same rule on the world market's stock against its normal 60 days of the box's trade. The market law is still one reaction per network and good. Its coefficients sum to zero, so it only moves goods.

**Trade.** A deep nation buys each good to cover what it does not make and to refill its stocks over 30 days toward at least what its 2024 use called for. A nation with a surplus sells it. The trade spreads over its open import lanes by where the good lands: gas at its LNG terminals, crude at its refineries, the rest evenly. Each lane carries at most twice its 2024 share, scaled by how open it is and, for gas, by how much of the terminals at its end stand. Every trade reaction moves the good between the port region and the world market and pays the world price the other way, so goods and money are both conserved. Exports a nation's former buyers no longer take are not sold. Other exports pay for a nation's goods bill as they did in 2024, as far as they still reach market.

**The rest of the world** supplies the world market with what the box has come to expect to buy. It tracks the box's net purchases over a year (`worldAdjustDays`), and its spare capacity refills the market's stock by at most a tenth of normal trade a day. A blockade or a run on gas is felt as a world price. Ten years of growth are absorbed.

**Munitions** (missiles, interceptors, shells) are stocks at each seat, from goods.json; United States stocks are counted at `usInRegionShare` of the worldwide total. Strikes fire missiles, defending surface-to-air kit fires interceptors, and battles fire shells on land and missiles at sea. Each firing is a reaction, so rationing caps it at what is left, and the share fired is tomorrow's `ammo`. Out of missiles, a strike does `1 - missileShare` of its damage. Out of interceptors, air defence kit stops defending. Out of shells, artillery keeps `dryFire` of its firepower. Each nation keeps a reserve of guided munitions (`SETTING.reserve`, a share of its snapshot stock, 30% by default, a guess): once the day's firings would dig into it, every firing of that munition is cut in proportion, the share met becomes tomorrow's `ammo`, and the why-chain says the rest was kept back (`holdReserve` in `laws/shared.ts`). The player sets it with the Keep in reserve slider; an AI nation spends it (sets 0) once an enemy stands on its home land or its own troops are on their way to take enemy land, and keeps it otherwise. Arms works make munitions at their peacetime pace for each of the snapshot's works standing with power, so works lost make less and works built make more, drawing chips. Above the peacetime budget a nation buys up to three times that pace at unit cost.

**People adapt to dear food:** they waste less of it, down to `1 - foodWaste` of the peacetime supply once its price has doubled. Farms keep working whatever people think of the government; protests cut other output.

## Battles in depth

**Only the front fights; the depth sustains it.** A region's front is `frontDensity` men per km across it (`frontKm`, the square root of its area). Men beyond that are the depth, and the depth works in four ways:

- It keeps the front full. Losses are spread over the whole stack, so the front stays at its width until the depth is spent, and capture needs the whole stack ground down.
- It absorbs shock. Readiness falls with the share of the whole stack lost, so a deep side breaks later than a shallow one taking the same losses.
- It holds the kit. The front fields the kit first, as far as its men can crew it, so reservists added behind the front never thin out the tanks and guns that fight.
- It pursues. A side that breaks loses `retreatLoss` times `1 + fresh enemy depth / its own men`, up to `pursuitMax` times, as fresh reserves counter-attack it on the way out.

So a mobilised defender costs an attacker more: the same North Korean assault on Suwon loses 76k on day 0 and 113k after 90 days of South Korean call-up (accept `timing`). As a check against the 3:1 rule, with equal quality and no kit, an attack takes open farmland from 2:1, high mountains from 2.5:1, and a dense city held at its full width not at all within 30 days, even at 4:1.

## Seasons at sea

**The date sets what can cross.** `src/engine/season.ts` gives each sea zone a climate (the Taiwan Strait belt, the northern seas, the South China Sea) by its latitude and longitude, and each climate a month-by-month share of a calm day's beach landings and sea lift, eased between month centres. Troops embarking from land onto the sea get that share of their ships' lift, and beaches pass that share of their calm-day rate; harbours are sheltered and pass their full rate. The Taiwan Strait allows 30% in January and 95% in April, with typhoons from July to September and the plum rains in May and June (guesses after Easton, The Chinese Invasion Threat, 2017, recalled). A landing cut by the season records it as its cause, so the why-chain says, for example, that heavy seas from the winter monsoon kept 70% of the troops from embarking. The date bar names the season in the strait, or in the Yellow Sea for the Koreas.

## Growth and building

**Capacity grows only by investment.** Each day a region adds `savings x yesterday's output / (rebuildCostYears x 365)` of capacity, where savings is the nation's gross savings share of output (`SAVINGS` in `src/engine/build.ts`: sourced for China, Taiwan, Japan and South Korea, a guess for North Korea). It wears out at `savings / rebuildCostYears x working / working0 - outputTrend`. That one calibrated rate makes an untouched world grow at each nation's sourced trend while its output keeps up with what its workers make. A war or blockade that cuts output cuts investment with it. The rate follows the working share because a shrinking workforce alone does not shrink real economies; they put more capital behind each worker (guess). The law is `investLaws` in `src/engine/laws/build.ts`.

**Wrecked capacity is its own kind.** A strike moves capacity to `KIND.wrecked`. Rebuilding moves it back at `rebuildPerDay`, paying as before, and takes coal, fuel, chips and workers like any building. It uses at most a fifth of the region's workers (`REBUILD_HANDS`, guess). The nation's trend, which its spending, wells and mines follow, is its undamaged capacity (capacity plus wrecked) against the snapshot's.

**Building.** A build order (`{ verb: 'build', at, what }`) starts work in a region the nation holds on a power plant, refinery, LNG terminal, port, air base, factory or arms works (`BUILD_DEFS`, with a sourced or guessed cost and build time each). Each region has one build cell per kind, from 0 to 1. Each day the work moves on by a day of its build time, as far as the region's workers allow, and the treasury pays a day's share. Coal for steel and cement, fuel, and chips come from the region's stocks, so the market brings them there. Its builders are away from their usual jobs and cost output. A strike on the work sets it back, and the crews stand down the next day. Losing the region stops the work and leaves what was built for the next holder.

**New sites are slots.** Every deep land region has one site per buildable kind, appended after the snapshot's sites with size 0 and placed near the region's centre. LNG terminals go only where a sea lane lands and ports only on a coast. A slot counts at its built size once its build cell is done (`siteSize` in `src/engine/sites.ts`). It then has a condition, can be struck and repaired, and shares the work of its kind. Built power plants and refineries share the load of their grid or nation rather than adding demand; a built LNG terminal adds what it lands a year to the gas lanes into its region; a built port adds one to the region's ports. A finished factory adds capacity at the capital-output ratio, and finished arms works add equipment. Slots keep the cell arrays fixed and the sites region-ordered, which recorded causes and every kind-filtered loop rely on (docs/decisions.tsv).

**Nations build by habit under the same rules** (`src/engine/plans.ts`). At each weekly review a nation not played may start one building: power plants or refineries in the region that lost most once it has lost a tenth of them, an LNG terminal when under 80% of its usual gas lands, and arms works at full war on a raised budget. It builds one of each kind at a time, and nothing past half the debt lenders bear. These thresholds are guesses.
## Knowledge

**A nation knows what it last saw.** `State.picture` holds, for each nation and region, the day and kind of its latest look, and for up to four foreign nations there, rounded estimates of their troops, ships, planes and kit. It also holds each foreign site's condition, how far work on a foreign building had got, and each foreign nation's munitions stocks, as last seen. A foreign building appears on the map only once a look has caught its work begun. Nothing in the picture decays by itself: a look stays as it was taken until a newer one replaces it, so its age is the uncertainty.

**Looks come from sensors.** Each day, after the reactions, every nation that matters takes its looks (`look`):

- Its own land and the land next to it, the seas two zones out from its coasts and fleets, and two rings around its air wings. These are watched live: troops to two significant figures, within 10%.
- Satellites. A nation with imaging satellites passes over every Tth region each day, where T is its revisit (USA and China 2 days, Japan 4, South Korea 5, Russia 6, the EU 7, India 8, Pakistan 20, any other with satellites 10; all guesses). Cloud by latitude and month spoils a pass (guesses); half the passes are by radar satellites, which see through it. One significant figure, within 25%.
- Strikes. A nation that strikes a region sees it that day, within 20%.
- Allies. A look is shared at once along the sharing table: the US with Japan and South Korea both ways (GSOMIA 2007, Combined Forces Command 1978, sourced), Japan with South Korea (GSOMIA 2016, sourced), the US to Taiwan and Russia to North Korea (guesses after the Taiwan Relations Act and the 2024 treaty). The panel names the look, not the giver.
- Open sources. Every 60 days a nation re-reads each armed nation's munitions stocks to one figure; a nation with no other eyes on a region has only the peacetime open-source figure, within 30%.

Estimates are rounded with deterministic hash noise (`hash01` of watcher, owner, region and day), so the same game gives the same picture and a save holds no seed.

**Only involved nations keep a picture.** The player, every nation at war, and every nation whose ally or partner is at war take daily looks. A nation that becomes involved first takes a peacetime survey: an orbital look everywhere it has satellites or a sharing partner, open sources elsewhere. This keeps a quiet year as cheap as before (`tools/year.ts`).

**Decisions read the picture.** The habits count enemies from `believed`, so battle odds, air defence, air support targets, peace and aid use estimates. The entry rule reacts only to troops a nation has seen on its partner's land, or to land already taken. A strike order is refused at sea or on friendly ground not looked at in 3 days (`strikeUnseen`); enemy-held land is always a target. A strike on a fleet that has sailed away flies, spends its missiles, takes its losses and hits empty sea; the next day the intent stands down, once the picture shows nothing there.

**The player sees the same picture.** Foreign badges and panel rows show the last look, "about 20k troops", with a "Last look" line ("seen 3 days ago from orbit"). Badges fade over 30 days; land not looked at for more than 3 days carries a faint haze that deepens with age. Watch mode, with no nation chosen, shows the truth.

## What it deliberately does not do

No per-topic modules. No unit smaller than a region. No scores or meters. No random number generator with state, so a save holds no seed.
