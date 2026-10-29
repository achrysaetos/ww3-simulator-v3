---
name: verify
description: Drive the world simulation's map (a canvas web page built with Vite) in headless Chromium to prove a change works the way a player sees it. Use after any change to src/ui, src/engine or the data build, or when asked to check, screenshot or play the game.
---

# Verify the world map

The game is one page: a canvas map of East Asia (`#map`) and a margin column at the right (`#margin`) holding the clock strip (`#bar`: `#date`, `#season`, `#window`, speed buttons `button[data-speed="0|1|7|30"]`, nation picker `select#who`, save `#save` and open `#open`), the aim block (`#aim`, `#flag`), the hand (`#hand`, `button.nation` opens the nation card), peace offers (`#offers`), battles (`#battles`), the chronicle and the selected card (`#panel`, rows `.row`, why-chain `.why`); and over the map only a verb ring (`#ring`, momentous choice `button.danger`). Regions are drawn on the canvas, so they have no DOM handles. The page exposes `window.game` for that: it maps region names to screen points and reads state, and recipes click and drag at those points with the real mouse.

Engine-only checks do not need this skill. Run `npm run check`, the one gate: types, unit tests, the believable year (`tools/year.ts`), personas, fuzz (20 games of 120 days) and the sanity checks (`tools/sanity.ts`, outcomes a player would notice, with wide bands), one after another, in about two and a half minutes. It prints one line per step and exits non-zero on any failure. `npx tsx tools/scenario.ts <name>` plays a single shock.

## Launch

```bash
.claude/skills/verify/scripts/serve.sh          # builds into .verify/run-4173/dist, serves it, prints http://localhost:4173/
PORT=4180 .claude/skills/verify/scripts/serve.sh # a second, isolated instance
```

It is ready when it prints the URL. It refuses a port that is already answering but that it did not start, so it never drives someone else's instance. Each port builds into its own `.verify/run-<port>/dist`, so two instances never share files. That folder also holds the pid, the server log and `source`, a hash of the commit plus uncommitted source changes the build was made from (`scripts/source-hash.sh`). The build is a snapshot: after editing `src/`, `index.html` or `data-build/out/`, run `stop.sh` and then `serve.sh` again.

## Doctor

```bash
.claude/skills/verify/scripts/doctor.sh
```

Read-only. It checks that the server is ours and answering and that the build's source hash matches the sources now. A stale build fails. It then boots the page once and fails on any page error or console error. Run it first, after any failed drive, and whenever something looks off.

## Drive

```bash
node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/<recipe>.cjs [query]
```

`query` defaults to `play=CHN`. Add `&seed=N` to run another seed (default 1). Use `play=TWN`, `play=JPN`, `play=KOR` or `play=PRK` to play another nation. Any code that is not a nation, such as `play=-1`, watches with no fog. A thin nation's code, such as `play=USA`, makes it the player although the picker has no option for it; avoid that.

Every page opens with a help card (`#help`). After boot the driver presses its `Start` button (`#help-go`) and logs that, so recipes start on a clear map. `recipes/help.cjs` reloads the page to check the card itself.

A recipe is `module.exports = async ({ page, game, shot, log, mouse }) => {}`:

- `game(fn)` runs `fn` in the page. Use it to call `window.game`.
- `shot(label)` saves a numbered screenshot.
- `log(...)` writes to the run log.
- `mouse.drag(from, to)` and `mouse.click(point)` take `[x, y]` screen points.
- Assertions come from Node's `assert`. A throw fails the run, takes a failure screenshot and exits 1. Any page error or `console.error` also exits 1.

Shipped recipes, one per feature in `features/`:

- `recipes/region-panel.cjs`
- `recipes/drag-order.cjs`
- `recipes/clock.cjs`
- `recipes/season.cjs`
- `recipes/peace.cjs`
- `recipes/trade.cjs`
- `recipes/margin.cjs` asserts nothing in the DOM sits over the map, the clock strip names the next calm window, the aim block reads `No aim` beside the flag and fills after a flag drag onto Jinhu, the hand counts treasury, reservists, missiles and interceptors and a military budget step in the nation card lowers the treasury's daily change, and three battles show one card and two lines, a line picking its battle.
- `recipes/chronicle.cjs` lands on Jinhu by drag and asserts what the drop did stays on the tag, the war inks in as the headline, the chronicle tells war, landing, beaten and evacuation in order with three lines showing and the rest behind a click, a line opens its why-chain, and no toast DOM exists.
- `recipes/entry.cjs` lands on Taiwan by drag and asserts the United States' entry line names its reason (`United States enters the war against you: China's troops are ashore at ...`), every entry line names one, and a Japanese line shows exactly when Japan has entered.
- `recipes/intel.cjs` (run with `play=TWN&seed=10`) runs a seeded crisis untouched: China's panel gives its footing and the intelligence line names the gathering at Quanzhou, a bracket in China's ink rings Quanzhou with the line's count, age and how close its count is (`within 10%`), Beijing reads `pressing`, the United States warns China in the headline and surges from its home at the east edge; deterred from a landing, China quarantines Taiwan's energy in a headline that names the United States as not fighting a quarantine (shot `cordon`: one cordon in China's ink; shot `beijing-quarantine`: Beijing reads `quarantine`), then lifts it and stands down at Quanzhou in a headline naming the US and Taiwanese escorts (shot `china-lifts`), then the United States stands down and the cordon is gone. Seed 10 is the quarantine seed of `tools/crises.ts`.
- `recipes/presence.cjs` (run with `play=TWN`) gives no order: China's own coast guard patrols and the aircraft over them bring it. It asserts China's card names its pressure from day 0, two weekly chronicle lines in the first 15 days count ships and aircraft a day (4 to 16 aircraft, near Taiwan's 2024 count of 8.4), what was met and the cost (not headlines), one bracket in China's ink rings the zones it patrolled with the same count, and a meeting wing's card reads a readiness of 51 to 100% over `ready, meeting China's patrols`.
- `recipes/quarantine.cjs` drags the Eastern Theatre's fleets onto Kaohsiung and picks `Quarantine Taiwan's energy (not war)`: no war, the start line, the headline `United States answers your quarantine of Taiwan: ...` within 14 days (shot `escort-headline`), Taiwan's chip-ban line naming the quarantine, weekly lines whose LNG days fall and whose turned-back share falls once the escorts named in them arrive, one cordon in China's ink through at least four zones with US fleet tokens in it (shot `cordon-escorts`), and a second fleet's ring whose blockade item says `United States has ships in Taiwan's waters` (shot `ring-escorts`).
- `recipes/quarantined.cjs` (run with `play=TWN`) has China quarantine Taiwan by order: the headline, the cordon with no presence bracket, the weekly line, China's Footing line, and Taiwan's ships in the cordon zones cutting the turned-back share by more than half.
- `recipes/threat.cjs` (run with `play=KOR`) plants 60k South Korean troops at Kimchaek and drags them onto Paekam (war): within one review the headline reads `North Korea threatens you with nuclear weapons: its 50 warheads stand behind its demand that your troops leave its land. ...` with the running clock at a day a second (shot `threat-headline`), a stamp `Nuclear threat ... / against you` stands on Pyongyang with no crater or smoke (shot `pyongyang-stamp`), and North Korea's card gives war support for South Korea and the United States with the points the threat holds each down (shot `poll-line`).
- `recipes/threaten.cjs` drags China's `600 warheads` chip from the nation card onto Taipei: the tag states what the threat does, the ring asks, China stands at the threat rung still at peace, the line is a headline, a stamp stands on Beijing naming Taiwan (shot `beijing-stamp`), and the same chip dragged again withdraws it to China's floor, pressure.
- `recipes/footing.cjs` drags the Eastern Theatre's army onto Quanzhou, asserts Taiwan's warning line, its panel's Footing line and `ready` under Taipei, and that Taiwan's watched tokens show their active posture while its unwatched ones show none.
- `recipes/blockade.cjs`
- `recipes/goods.cjs` (run with `play=TWN`)
- `recipes/build.cjs` (run with `play=TWN`)
- `recipes/strike.cjs` drags a wing onto Taipei and asserts the tag counts it in aircraft.
- `recipes/air-raid.cjs` raids Taipei and Taichung for three days and asserts each raid's arc, the marks' aircraft lost and the chronicle's loss line.
- `recipes/air-cover.cjs` at war drags a wing onto the Taiwan Strait and asserts the tag says Cover, an orbit circles the zone the next day with no strike mark, the wing's token reads `covering the Taiwan Strait off Magong` (`badges()` `mission`), clicking the orbit opens the zone's card with its Sky row and the mission, Stand down ends it and the orbit goes; then a wing dragged onto one of China's air bases says Rebase and moves there.
- `recipes/carrier.cjs` (run with `play=USA`) has China strike Taipei and the United States enter a limited war, then asserts the carrier east of Taiwan shows its air wing as a token of its own named `CVW-2 from the Carl Vinson` in aircraft, drags it onto the Philippine Sea off Hualien City (tag `Cover ... · all 76 aircraft`), and two days on finds an orbit in the US ink over the zone, the zone washed in the US ink (an indigo of its own for the sky, so it reads on the sea), the headline `You and Taiwan now hold the air over the Philippine Sea off Hualien City.` (one sky for nations fighting the same enemy) and the fleet unmoved.
- `recipes/air-line.cjs` at war covers the strait with every Chinese wing in reach and asserts a strait zone washes in China's ink (a soft wash on the water only, cut off by the coast), the headline "You now hold the air over the Taiwan Strait ..." after two days, and the aim on Taichung reads the air off the beach as seen.
- `recipes/strike-site.cjs` strikes Taiwan's largest plant by drag, reads its damage, panel and why-chain, then craters Ching Chuang Kang Air Base and asserts the craters stay while it is repaired.
- `recipes/salvo.cjs` drags the 614 Brigade (DF-17) onto Hsinchu Air Base: the tag `Fire on Hsinchu Air Base · 19 missiles a day · means war`, no aircraft flown or lost, the brigade's missiles falling, craters on the base, its token's mission; then Taiwan's Strategic Strike Group fires on Quanzhou's airport by the same order and China's base and wing cards there say they fly fewer sorties.
- `recipes/scars.cjs` strikes Houshi and Taiwan's grid and lands on a reinforced Kinmen: smoke over Houshi with Xiamen lit, Taiwan's cities dark, a stamp at Jinhu that is a scar 60 days on, and no smoke or scar once Houshi is repaired; peace draws no marks (`window.game.marks()`).
- `recipes/levers.cjs` (run with `play=TWN`) drives four ring choices: a wing onto an unseen Chinese gathering at Zhangpingxian offers `Look over Zhangpingxian (not war)`, and the next day a bracket in China's ink rings it `within 5%` with a chronicle line counting it, still at peace (shots `look-ring`, `look-bracket`); the flag onto Taichung offers `Evacuate Taichung (N people)`, a stream walks out (shot `evacuate-stream`) and its card counts those gone (shot `evacuate-card`); an army worn to 30% dragged onto Nantou offers `Rest at Nantou until 80% ready, then back`, its card reads `ready, resting until 80%, then back to Taichung` with readiness climbing (shot `rest-card`) and it is back at Taichung once ready; a fleet onto China's coast guard in Taiwan's waters offers `Attack China's ships (war with China)`, which is war (shot `attack-ring`).
- `recipes/home.cjs` reinforces Kinmen, lands the Quanzhou army on Jinhu and has Taiwan strike Quanzhou: once the landing is beaten, Quanzhou carries `Quanzhou mourns N` (N at least the battle's Chinese losses) and Jinhu mourns its defenders as China knows them, a file of dots walks out of Quanzhou with `about N a day leaving Xiamen` at Xiamen (shots `quanzhou-mourns-xiamen-leaves`, `xiamen-stream-close`), the label budget holds, and a landing brigade's card reads `home Quanzhou · N lost` (shot `card-home-lost`).
- `recipes/pencil.cjs` lands the Quanzhou army on Jinhu by drag, which sends every army formation an order for Quanzhou would (those too small to draw too): a pencil road with the beach ticked and the arrival stamped as `intent.eta` gave it, a knot at Quanzhou with the lift's stall words a day on, no pencil for China's orders when playing Taiwan, one stamp at Jinhu reading how the order ended, set clear of every token, whose click opens its chronicle line (`Jinhu taken by you from Taiwan.`), and the 614 Brigade's launcher silhouette (`window.game.pencil()`).
- `recipes/lens.cjs` takes Jinhu with the Quanzhou army and asserts the lens opens at the bottom-left on the battle the margin's card shows, its front share equals `fronts()` for Jinhu in the same frame, a click flies the view to the lens's scale centred on Jinhu (`window.game.view()`) and the lens steps aside, it stands again at the strait view, and it closes when the battle ends (`window.game.lens()`).
- `recipes/city.cjs` shows Taipei built up and lit as Taiwan at peace, then as China zooms close in over Xiamen: built-up land darker than open land (pixels), Houshi's hover line `... · working`, the layer's own draw cost while panning; Taiwan strikes Houshi: its line reads `wrecked, N% left, struck <date>` with smoke and its dark chip, Xiamen stays lit; Taiwan's struck cities go graphite (`window.game.city().dark`) and a dark city's line says `lights out`; the strait view draws no built-up land and the label budget holds.
- `recipes/strike-two.cjs` drags one wing onto two targets in turn and asserts the second replaces the first, that each strike names the dragged badge's wings only (Zhangpingxian's army aviation brigade stays home), and that half the wing (key 5) flies beside the other half.
- `recipes/landing.cjs`
- `recipes/campaign.cjs` (run with `play=TWN`) has Taiwan strike Quanzhou and watches China's own war: its rocket forces fire on Taiwan's air bases the day after the war begins (at least 3 craters, shot `salvo-craters`), raids on them in its first week (raid marks on Taiwan), China's wings covering the seas off the beach and its ink on a sea off it as the landing sails (shot `sky-before-the-ships`), then a landing of at least 20k troops on Taiwan itself when the crossing window opens in April; within 30 days an emptied landing fleet is seen sailing home (shot `lift-sails-home`), within 45 days more than 10k more Chinese troops are on Taiwan, and the chronicle has told Taiwan that China requisitioned its ferries at Fuzhou.
- `recipes/beaten-landing.cjs` reinforces Kinmen, lands on Jinhu by drag, presses the battle card's Pull back and asserts the troops re-embark and are home at Quanzhou with nobody at sea alone; then a second landing breaks and a chronicle line says who went aboard, and a third, its ships sent home, surrenders and a chronicle line names who.
- `recipes/surge.cjs` asserts Russia's forces at home are drawn at the map's north-west edge and the United States' fleets and wings at the east edge, named "off the map"; then lands on Taiwan, asserts China sees the fleets and wings set out from home along their routes, and that US planes at Naha rise once the wings land.
- `recipes/sea-names.cjs` plants China's and Taiwan's fleets in the zone off Hualien and asserts the battle card, the zone's panel and the fleet there all read the zone's name in words ("Philippine Sea fleet off Hualien City"), with no coordinate.
- `recipes/give-part.cjs` (run with `play=KOR`)
- `recipes/statecraft.cjs` (run with `play=KOR`) drags the hand's treasury onto Fukuoka and the chips chip onto Qingdao, drags the treasury onto Busan with key 6 for a factory, fast-forwards, and asserts Japan's warmer view, China's boycott and colder view in its panel, the factory's opening line and row, the month in the nation section and the factory in the output why-chain.
- `recipes/settings.cjs` presses the 25% tax step and the ×2 budget step and reads the marks, the told lines and the tax's why-chain.
- `recipes/hand.cjs` spends the hand by drag: the treasury onto Fukuoka (a gift, the treasury falls at once) and onto Quanzhou with key 6 (a factory), the reservists onto Taichung (refused) and Quanzhou (`Forming 0 of 600`, then `Forming 200 of 600` ten days on, its italics not repeating the count, with the hand's reservists 200 lower, the card, then the Quanzhou Reserve Battalion standing after 30 days, a token of its own at the strait view too), and the ×3 budget step spending faster; no slider or build chip is left.
- `recipes/give.cjs`
- `recipes/politics.cjs`
- `recipes/beliefs.cjs`
- `recipes/nation-picker.cjs`
- `recipes/help.cjs` reloads to the help card: it names every verb of the game as it is (aim, evacuate, rest, look over, cover, attack ships, quarantine, nuclear threat, the hand, the lens, the chronicle and marks, scroll to a city), none of the stale words, and fits the screen.
- `recipes/save.cjs`
- `recipes/people-dots.cjs`
- `recipes/places.cjs`
- `recipes/motion.cjs`
- `recipes/commands.cjs`
- `recipes/flows.cjs`
- `recipes/fog.cjs` (run with `play=PRK`)
- `recipes/war-view.cjs` reaches fixed war states through the order shortcut and `advance` (a war over Taiwan at the strait and East Asia views, a raided target before and after clicking it, raided by China's wings in reach on order, since China is the player, a blockade close in, the Korean front), screenshots each and logs `lines()` and `raids()`. It asserts that the raided target carries one mark counting its raids, that no arc shows until the target is clicked, that clicking it draws fewer arcs than raids, and that the blockade close in (scale 300) shows at most 20 Chinese fleet tokens on screen (9 measured; 55 when a blockade split every fleet over every zone). Run it before and after a change to how war is drawn.
- `recipes/fronts.cjs` (run with `play=KOR`) sends South Korea north on three axes, steps the war a day at a time and photographs the front inside Changdo as the push crosses it. It asserts that the push is drawn for several days, moves forward day by day, and does not take the district on its first day.
- `recipes/screens.cjs` (run with `play=KOR`) goes to war by drag, drags the border armies onto Changdo, asserts the tag says `leaves a screen in Wonju (N)`, and once the advance has left Wonju clicks the one token there and asserts its card reads `Screen of ...`.
- `recipes/unrest.cjs` (run with `play=CHN`) lands the Fuzhou army on Keelung by drag, waits for Keelung to fall, clicks its ground and asserts the unrest line (`N resisters; your garrison of N is short of the N it needs`, or `holds them down`), then logs the China forces row's why-chain.
- `recipes/postures.cjs` (run with `play=TWN`) checks every token's posture mark, clicks an army's mark to counter and a fighter wing's to support, and asserts the counter-attack on Chinese troops at Keelung and the support strike there are posture orders, and that the strike ends back on defend.
- `recipes/calm.cjs` asserts the calm screen: at most 20 formation names at the strait view at the start and in the `war-view` war, none foreign until hovered, no lane route until a port is selected, and Taiwan's land in a blockade crisis (play Taiwan) matching its holder's tint in sampled pixels.
- `recipes/frame-time.cjs` measures frame time with the clock at a month a second, at the strait view and the whole East Asia view, then in a war over Taiwan at a week a second, at the strait view and close in. It logs rAF intervals and the work per frame from `frames()`. It asserts nothing. Compare its numbers before and after a change.

`window.game` reference:

- `screenPoint(name)` returns `[x, y]`, the region's screen point at the current view. Formation chips and place icons often sit on it, so a press there picks them.
- `groundPoint(name)` returns `[x, y]` on the region's open ground, clear of chips and icons, so a click there opens the district panel. Zoom in first when the district is small on screen.
- `zoomTo(name, k)` centres the view on the region at scale `k`, which is required. `zoomToPoint(lon, lat, k)` does the same for a point. The opening view frames the Taiwan Strait, about 136 at 1400x900; the whole of East Asia is about 28. Neither zooms out past the point where the mapped world fills the screen (about 21 at 1400x900), and both keep the view inside it, so a point near its edge does not land mid-screen. District names show at 40 and above, except where they would cover a badge or a louder name.
- `city()` returns the built-up layer as last drawn: `share` (0 under scale 220, 1 from 320), `dark` (names of districts whose built-up land is graphite) and `ms` (its draw time). `card()` returns the hover line of the place under the pointer as last drawn, or `''`. `screenPointAt(lon, lat)` gives a point's `[x, y]` on screen.
- `places()` returns the places as last drawn: `{ name, kind, region, x, y }`, with `kind` one of `city`, `port`, `power`, `refinery`, `terminal` (an LNG terminal), `airbase`, `airport`, `navalbase` or `fab` (a chip fab from goods.json, never an engine site). Which places show depends on the zoom: each real site shows from a scale set by its size, and a mark that would cover an earlier one is left out. Press a place at its `x, y` to open its panel. Each also has `siteId`, the engine site (`geo.sites`) for ports, power plants, refineries, LNG terminals, air bases and naval bases or -1 for cities, civil airports and fabs, `condition`, that site's condition from 0 to 1 or null, and `progress`, how far the work on a site being built has come (1 for a site that stands, null for cities and civil airports). Sites built in the game show from scale 40.
- `ships()` returns the merchant ships sailing on screen in the last frame, `{ total, byNation, waiting }`, keyed by the nation holding each lane's port. Ships follow the engine's lanes, so a blockade thins the blockaded nation's count. `waiting` counts the ships drawn waiting before a blockading fleet.
- `convoys()` returns the groups on the move as drawn in the last frame: `{ id, owner, arm, afloat, here, next, pos, x, y }`. `id` is the order's intent id, `here` and `next` are the engine's regions, `pos` is the drawn path index plus the share of the hop, and `afloat` is troops at sea, drawn as boats. The drawn position runs up to a day behind the engine.
- `flows()` returns `{ supply, stops }`: the supply particles drawn in the last frame, and `{ lane, x, y }` where a hostile fleet stops a lane's traffic. Sea cargo is the merchant ships in `ships()`; no particles or tracks are drawn on the lanes.
- `fronts()` returns `{ fronts, contested, pushes }`: the number of front segments drawn (borders and lines inside districts), the names of the districts drawn with ground pushed into, and each push drawn as `{ region, by, share, km }`, with `share` the part of the district crossed as drawn now (it eases toward the engine's `km` over depth for about a second) and `km` the engine's `State.push`.
- `flashes()` returns how many strike flashes were drawn in the last frame.
- `lines()` returns the lines drawn in the last frame: `{ raids, lanes, routes, orders }`, the raid arcs, the denied-lane stubs, the lanes drawn for a selected port (0 with none selected) and the segments of the player's order arrows.
- `labels()` returns `{ budget, names }`: the formation names drawn in the last frame, in priority order (`{ name, owner, arm, x, y, regions }`), and the most a view may draw (20).
- `holderTint(name)` returns the hex tint a region's land carries for its holder, to compare sampled pixels against.
- `raids()` returns the raid marks as last drawn: `{ x, y, wings, planes, targets }`, each mark's target screen point, the strike orders and planes it bundles, and the names of the regions it covers.
- `frames(reset?)` returns the milliseconds of work in each recent frame; `frames(true)` starts a fresh count.
- `badges()` returns the force badges as last drawn: `{ owner, arm, total, age, regions, x, y, moving }`, with `moving` the intent id of a group on the move (-1 for a standing one) and `regions` the names of the regions it covers. `arm` is `army` (a chip with a tank, troops), `fleet` (a ship, ships) or `air` (a jet, planes). For a foreign owner `total` is what the player's nation believes, the sum of its last looks, and `age` is the days since the oldest of them (0 for its own and allies' forces and in watch mode). `mission` is what an air token of the player's side flies today (`covering the ...`, `striking ...`, or `''`), shown after its count on the token's second line. `posture` is the posture its token shows and `mark` the screen point of its mark: for the player's own and allies' forces the posture most of their formations stand on; for another nation's, an active posture (counter, patrol, support) only where the player watches every district the token covers today; otherwise both are null. `command` is the name of the command a badge stands for, or `''` for a formation. Below scale 45 a nation's forces at home draw one badge per command and arm at its headquarters (China's five theatre commands, Japan's regional armies, and so on; see [Commands and zoom](./features/commands.md)). Below scale 100 a nation keeps its garrisons behind the lines (inland, off the borders, with no front beside them) in one badge per command and arm. Otherwise forces of one owner and arm within 90 px on screen share a badge. A group on the move never merges with standing forces, but below scale 100 columns of one owner and arm within 90 px share one. So one badge can cover several regions, and overlapping badges are pushed apart, so a badge can sit a little off its regions.
- `panelText()` returns the panel's text.
- `chronicle()` returns the chronicle's lines, oldest first: `{ day, text, big, at, why }`, with `big` momentous, `at` the region's name or `''` and `why` the why-chain kept with it.
- `heard()` returns everything told this session in order: what each act did and each chronicle line as it came.
- `said()` returns what the last act did while it still shows on the drag tag, or `''`.
- `tag()` returns the drag tag beside the pointer as last drawn, for a drag of the player's forces or of a statecraft chip, or `''` when neither is under way. Read it between `mouse.down()` and `mouse.up()`.
- `tagBox()` returns where that tag was drawn, `{ x, y, w, h, lines, right }` in screen pixels with `right` the map's edge left of the margin panel, or null when no tag shows. A long tag breaks at its ` · ` stops into lines.
- `look(name)` returns the player's nation's latest look at a region: `{ age, how }`, with `how` 0 never, 1 open sources, 2 a strike, 3 patrols and radar, 4 its own ground.
- `truth(name, iso, kind?)` returns the real number of a nation's troops (kind 0), ships (1) or planes (2) in a region, to log beside what the player is shown.
- `select(name)` opens the panel without clicking. It is a shortcut and not a user path.
- `advance(days)` steps the world without the clock. Use it to fast-forward after the user path is proven, and say so in the proof.
- `day()` returns the day count.
- `sim` is the engine. Read it for state and do not write to it.
- `order(verb, from, to, arm?)` issues a `move`, `take` or `give` without dragging. It is a shortcut.
- `regionId(name)`, `setSpeed(daysPerSecond)`, `world()` and `raw` are read helpers and shortcuts like the above.

## Evidence

Every run writes `.verify/evidence/<recipe>-<time>/`, which holds the numbered screenshots and `log.txt` (the run log). `stop.sh` never deletes evidence.

Proof standards:

- Drive the user path. Click and drag on the canvas at `groundPoint`, `screenPoint` and `badges()` positions, and press the bar's buttons. Do not use `select`, `order` or direct `sim` writes as the proof of a UI feature.
- Capture the action and the result. For example, take a screenshot of the ring before confirming and another of the map after.
- Check the state change behind what is visible. Read `game.sim.intents`, `game.sim.report()` or `game.sim.world.state` after an order.
- A screenshot alone does not prove a number. Log the value.

## Cleanup

```bash
.claude/skills/verify/scripts/stop.sh            # or PORT=4180 .../stop.sh
```

It kills only the process group this skill started on that port and removes `.verify/run-<port>/`. Evidence stays in `.verify/evidence/`, which git ignores.

## Gotchas

- Motion (columns, sorties, particles, ships, the breathing of fronts) runs on a clock that stops while the game is paused. To see something move, press play. Front and capture fades run on real time, so they finish while paused.
- The UI runs the simulation in the page. At 30 days a second, a slow day costs frame rate. Use `advance` for long fast-forwards.
- Foreign forces are shown as the player's nation last saw them, rounded, and may no longer be there (see [What the player's nation knows](./features/fog.md)). Foreign regions hide what their people believe, their food and their output. A missing or stale row is fog, not a bug. Read results about other nations in `Watch the world`.
- A drag starts only on the player's own badge or on a region holding the player's forces. Anywhere else, a drag pans the map.
- A drag onto a nation at peace opens the ring, which pauses the clock and offers the act of war, a gift, or Cancel. A drag onto a nation already at war, or an air wing onto enemy forces at sea, orders at once. A drag onto an ally's ground is always a move.
- The player's nation runs its own war habits (reserves, retakes, air support, sorties) wherever the player has not ordered. Only peace and aid wait for the player. Expect habit columns and strikes beside yours; habits draw no arrow.
- What an act did (an order, a panel button, a refusal) stays on the drag tag where the pointer let go for 3 seconds; read it with `game.said()` or later in `game.heard()`. Everything else the player's nation learns is a chronicle line in the margin (`#chronicle`): the newest momentous one as `.headline` for three game days, three `.line`s under it and the rest behind `button.more`. `game.chronicle()` returns every line and `game.heard()` everything told this session, in order, so nothing is pushed out before a recipe reads it.
- The page loads IBM Plex from Google Fonts. With no network that is a console error, and the run fails.
- Armies, fleets and air wings are separate badges. Filter `badges()` by `arm` before dragging. Below scale 45, a command's fleet and air wing sit small on either side of its army; a press picks the badge whose centre is nearest relative to its size.
