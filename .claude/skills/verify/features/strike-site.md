# Infrastructure: striking and repairing sites

Ports, power plants, refineries, military air bases and naval bases from `data-build/out/sites.json`, and LNG terminals from `data-build/out/goods.json`, are things in the engine (`geo.sites`) when they are the biggest of their kind in their province, about 380 of 2,470; the smaller ones fold into their district's capacity (`geo.rest`), which counts as whole and cannot be struck. Each named site has a condition, 1 whole to 0 wrecked, kept as a cell of the world, and carries a share of something the engine models, by its size among the sites it works with:

- A port carries its share of its district's port capacity (troops landed, fleets supplied) and of the sea lanes that end there. A wrecked port closes those lanes like a blockade.
- A power plant gives its share of its supply network's generating capacity, as far as it gets the coal, gas or fuel it burns. Output across the network falls by 0.8 (guess) times the share lost, so wrecking Taizhong Taichung (5.5 of Taiwan's 37 GW) costs every Taiwanese district about 12% of its output. A plant whose fuel has run out counts as lost the same way.
- A refinery turns its share of its nation's crude into fuel. A wrecked one stops: the nation stops buying the crude it cannot refine and its fuel runs down.
- An LNG terminal lands its share of its nation's imported gas; the lanes into its district carry gas only as far as its terminals stand.
- An air base holds its share of its district's airfields. Air wings there fly that share of their sorties. A strike on one also destroys planes on the ground.
- A naval base holds its share of its nation's naval base capacity. Ships recover to less readiness as it falls.

Dragging an air wing onto an enemy site's icon strikes that site every day, instead of the district. A damaged site's chip turns pale grey over the share lost, clockwise from the top, under a thin red rim. A nation repairs its sites on its own ground at 0.6% a day (guess), paid in full from its treasury, but not on a day after the site was struck.

## Sub-features

- `site-drag` shows `Strike <site> · means war` beside the pointer while an air wing is over a site of a nation at peace, and `Strike <site>` when already at war. A red ring circles the site. Own and allied sites are not targets; the drop acts on the district.
- `site-ring` asks `Strike <site> (war with <nation>)` or `Cancel` on a nation at peace. At war the strike starts at once.
- `site-redirect` is said on the tag at every drop. The same wing dropped on a second site moves there, and the tag says so: `Air wings striking Mailiao Refinery every day: redirected from Yong-An LNG terminal.` With a key pressed for part of the wing, both strikes fly (recipe `strike-two.cjs`, at scale 150 with the clock running).
- `site-strike` keeps the strike live (`striking`, with the intent's `site` set) and lowers the site's condition by the damage that gets through air defence, over 1,000 damage for a whole site (guess). The raid's mark and, when selected, its arcs sit on the site.
- `site-panel` adds to the place panel a `Condition` row (exact for your own sites; for a foreign site `about N%, seen 3 days ago by patrols and radar` as last seen, else `unseen`), a line on what it supplies (and, for your own, how that whole stands now), and for your own damaged sites how long repair takes and what it will cost. Clicking `Condition` opens its why-chain, which names the strike order or the repairs; on a foreign site only on a day your nation looked at it, as its strikes do.
- `site-output-why` makes the region panel's `Output` row explain today's output: the limit that bound it, then, whenever the grid is short, a line naming the most damaged power plant or the fuel its plants ran short of, and why that fuel is short.
- `site-damaged` draws the damage on the map.
- `site-craters` puts one to three crater stamps in a row under a struck air base, by the share wrecked as your nation sees it, for as long as it reads under 98% (`window.game.marks()` kind `crater`). Air bases get no smoke.

## How to get to it (user POV)

- Zoom in until infrastructure icons show (from scale 80). Drag one of your air wing triangles onto an enemy site's icon and let go.
- Press a site's icon to open its panel, and click `Condition`.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Strike a plant.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/strike-site.cjs`. It zooms to the strait at scale 200, drags the Chinese air wing nearest Taizhong Taichung onto the plant's icon with the real mouse, screenshots the drag tag `Strike Taizhong Taichung · means war`, confirms the ring and reads the tag `Air wings striking Taizhong Taichung every day: war with Taiwan.`. It checks a live intent aims at the plant's site id.
- **Damage and panel.** It then fast-forwards 20 days with `advance` (the user path is already proven), zooms to the plant, checks its condition fell below 90% (one wing from Quanzhou does about 1% a day), presses the icon and reads `Condition about 80%` and the grid line, and clicks `Condition` to read `China ordered an air strike on Taizhong Taichung on day 0.`.
- **Craters.** It then drags the biggest idle Chinese wing onto Ching Chuang Kang Air Base, runs 3 days, and checks one crater mark stands on the base; it stands the strikes down by `hold`, runs 10 more days, and checks the craters stay while the base reads under 98%.
- **Proof.** Screenshots `drag-tag`, `plant-damaged`, `plant-panel` and `base-craters`; `log.txt` has the condition and the panel text.

Engine proofs, outside the browser: `npx vitest run tests/sites.test.ts` covers each kind's effect, refusals and repair cost; `python3 tools/mutate-sites.py` removes each effect and checks its test fails.

## Gotchas

- Only ports in the World Port Index are sites, and it lists none for South Korea or North Korea, so their ports have no sites to strike.
- A port site in a district whose engine port count is 0 still carries that district's sea lanes, but no landing capacity.
- Air wings sit on air bases and a press picks a formation first. Drag onto a base's icon where no badge covers it, or zoom in.
- Damage to a site shows only at the zoom where its icon shows.
- The ring for a nation at peace offers no gift: a site is a target, not a place to send forces.
