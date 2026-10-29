# World map verification map

This directory is the maintained source for verifying what a player can do on the map. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- Start the server with `.claude/skills/verify/scripts/serve.sh`. Only drive an instance that `doctor.sh` reports as ours, with a build that matches the checkout.
- Every recipe loads a fresh page, so it starts on 1 Jan 2025 from the sourced snapshot. Nothing persists between runs: each drive opens a new browser, so no autosave carries over.
- The default player is China (`?play=CHN`).
- Engine changes pass `npm run check` (types, unit tests, year, personas, fuzz, sanity) before any recipe is worth driving.

## Driving conventions

- Find regions by name through `window.game.screenPoint(name)`, and find forces through `window.game.badges()`. Never hard-code pixel coordinates.
- Press DOM controls by their stable handles: `#bar button[data-speed=…]`, `select#who`, `#panel .row` filtered by text, `#ring button.danger`, `#ring button` filtered by text, `#help .close`.
- After the user path is proven, `window.game.advance(days)` may fast-forward time. Say that you used it.

## Proof and skip reporting

- Capture the action and the resulting state, using the run's screenshots and `log.txt`.
- Log the engine value behind a visible claim, such as an intent's status, a battle count or a day count.
- Report an entry point you did not drive as skipped. Do not report it as verified through a different path.

## Features

- [What the player's nation knows](./fog.md) covers foreign forces shown as last seen, with their age, the haze over land not looked at lately, and strikes refused or ended for want of a look.
- [Region panel and why-chains](./region-panel.md) covers clicking a region, the details shown under fog, and following a row's why-chain.
- [Places, rail and shipping](./places.md) covers the real sites drawn by zoom, their panels, rail, and merchant ships on the engine's lanes.
- [The aim](./aim.md) covers dragging the flag to set an aim to take or protect a district, the obstacle block, the target's mark and dropping the aim.
- [The arsenal](./arsenal.md) covers kit named by type on an army's card, the arms works line that sets what war money makes, and the monthly delivery line.
- [Battles](./battles.md) covers the margin's one battle card (place, day, troops, strength bar, odds, last moment) and a line for each other battle, Commit reserve and Pull back, the slowed clock, moment lines in the chronicle, and a formation's days in battle and history lines.
- [Supply](./supply.md) covers the card line saying where a force draws food and fuel and how many days that place holds, the cut-off card, red supply lines to a starved front, and the out-of-supply line.
- [Opinion](./opinion.md) covers the `N% back you` line in the clock strip, voices in a district's panel, and the relief steps and crackdown button.
- [The margin](./margin.md) covers the column at the right: the clock strip with the next calm window, the aim block, the hand with daily changes, peace offers, one battle card and lines, and the nation card with the national levers; nothing in the DOM over the map.
- [The chronicle](./chronicle.md) covers the margin's headline and lines: every moment the player's nation knows, momentous ones inked in while the clock slows, each line's why-chain, and what an act did held on the drag tag.
- [Presence](./presence.md) covers foreign forces in a nation's waters at peace: the cost and wear of meeting them, the weekly chronicle line, the bracket, the wing card and China's pressure in its Footing line.
- [Quarantine](./quarantine.md) covers a nation's ships inspecting a rival's energy shipping short of war: the ring's two items, the headline, the weekly line with LNG days, the cordon, the Footing line, the lift button and the why-chain.
- [Intelligence](./intel.md) covers the intelligence and footing lines in a foreign nation's panel, the warning, stand-down and entry chronicle lines, AI aims at peace, their buildup and the rare war of choice.
- [Weather at sea](./weather.md) covers the wind streaks, typhoon curls and fog drawn on the water from the season table, and the strait clearing in its crossing windows.
- [Formations](./formations.md) covers named formations drawn as framed kit tokens with their names, the formation card, and dragging one formation.
- [Commands and zoom](./commands.md) covers forces drawn one mark per real command zoomed out, garrisons behind the lines in between, and every formation at the strait view.
- [Motion](./motion.md) covers formations moving along their paths, landings as boats, sorties, strike flashes, fronts and captures, and what pausing stops.
- [Postures](./postures.md) covers each token's posture mark, switching it with one click, and the counter-attacks, patrols and support strikes postures give at war.
- [The lens](./lens.md) covers the round inset at the bottom-left that draws the battle the margin's card shows close in, clicking it to fly there, and the footing word under a nation's name.
- [A city close in](./city.md) covers built-up land from the population grid at close zoom, graphite over a dark district's built-up land, wrecked sites going dark, chip fabs as places, and the hover line a place shows.
- [Fronts](./fronts.md) covers ground held by degrees: a front drawn inside a district as far as a side has pushed across it, the ground behind it hatched, and the line moving day by day.
- [Screens and unrest](./occupation.md) covers the screen a move leaves on held ground next to the enemy, and resistance under an occupier: the unrest line, the garrison it bleeds and the ground that goes back when nobody holds it.
- [Flows](./flows.md) covers supply particles to the fronts and a blockade stopping the merchant ships on the lanes.
- [Marks that stay](./scars.md) covers the battle stamp that shrinks to a scar, smoke and damage on struck sites, dark cities, queues, crowds, resisters, mourning tallies, refugee streams and the two voices, and the `marks()` hook.
- [The commander's pencil](./pencil.md) covers the player's live orders as pencil roads with the beach ticked, the planned arrival, the knot where troops wait, the stamp when an order ends, and the `pencil()` hook.
- [The calm screen](./calm.md) covers the label budget and which formations are named, no lane web until a port is selected, and land carrying only its holder's tint.
- [People dots](./people-dots.md) covers the dots that show where civilians live, and how they thin out where people die, flee or are called up.
- [Drag orders](./drag-order.md) covers dragging forces to move or take, the verb ring for momentous takes, chronicle lines, and the order playing out.
- [Clock](./clock.md) covers the speed buttons, the space key and pausing.
- [Season](./season.md) covers the season at sea beside the date: heavy seas, typhoons, summer rains or a crossing window.
- [Blockade](./blockade.md) covers dragging a fleet onto a foreign coast and the closing of its sea lanes.
- [Goods](./goods.md) covers goods as days left and prices in the region panel, missiles and interceptors in the hand, LNG terminals, and a blockade running a nation's gas dry.
- [Air strikes](./strike.md) covers air wings striking forces or industry every day, and AI air support.
- [Infrastructure](./strike-site.md) covers striking a port, power plant, refinery, LNG terminal, air base or naval base by dragging onto its icon, what each supplies, damage on the map and repairs.
- [Gifts of forces](./give.md) covers giving forces to a nation at peace through the ring, and AI aid to partners at war.
- [Peace](./peace.md) covers offering and accepting peace on current lines from the panel, and AI offers, including talks once a front stands still.
- [Trade](./trade.md) covers trade stopping in war or by choice from the panel, what it costs each side, AI sanctions, and nations entering a war under way (the United States in full, Japan's bases).
- [Beliefs](./beliefs.md) covers what each region's people believe, shown in plain words with the poll behind each share, what moves those shares, and protests, desertion and slow call-ups when they fall.
- [Politics](./politics.md) covers election dates in the panel, elections held, lost or put off, governments falling to unrest, and the new government's peace offer.
- [Saved games](./save.md) covers the autosave, continuing from the help card, saving and opening a file, and refusing a save from another build.
- [Nation picker](./nation-picker.md) covers switching which nation you play, or watching with no fog.
- [Help card](./help.md) covers the card that opens every page and the ways to close it.
- [The hand](./hand.md) covers spending the hand on the map: the treasury dragged onto another nation (a gift) or your district (a building), the reservists dragged onto your town (a battalion forming, then raised), and the budget steps on the treasury row.
- [Building](./build.md) covers dragging the treasury onto your ground with keys 1 to 7 picking what, sites rising on the map, their panels and why-chains, and the finishing line.
