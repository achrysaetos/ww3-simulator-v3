# Marks that stay

Where something happened, a mark stands at the place it is true and stays as long as it is true (`src/ui/marks.ts`). Normal draws nothing. Hardship is graphite and ochre, never a nation's ink. Every mark is read from what the player's nation knows that day.

- **Stamp, then scar.** Each ended land battle the player's side fought leaves a rubber stamp above the district's centre, set over the tokens where none covers it: the outcome (`Taken`, `Beaten off`, or `Surrendered` when the beaten side had no one get away), the day it ended, and each side's losses from `Battle.lost` (killed, wounded and taken prisoner). After `STAMP_FULL_DAYS` (30, guess) it shrinks to a crossed-swords scar that stays for the rest of the game. Only a district's latest battle is drawn.
- **Smoke and damage.** A site under half its condition (as seen) and struck in the last `PLUME_DAYS` (14, guess) has smoke drifting off it. Its damage wedge on the place mark (under `SITE_WHOLE`, 98%) stays until it is repaired. Strike days come from the day reports (`Memory.record`); an opened game seeds them from the site's last cause.
- **Blackout.** The largest city shown in a district under half its energy met goes dark, with a faint halo.
- **Queue.** Five ochre ticks under the city where under 90% of food is met.
- **Crowd.** Ochre dots beside the capital of a nation whose protests run, and beside its cities backing the government under the protest line.
- **Resisters.** A tally beside an occupied city whose garrison is short; from scale 250 the count of resisters too.
- **Voices.** At most two of the player's own districts where backing for the government or the war moved 5 points or more over the last 30 days (guess), each a quote from `voices.ts` with its speaker, never the same words twice.
- **Mourning.** A home district whose people the nation knows were lost to the enemy (`State.mourned`, its own, its allies' and its enemies'), once 100 or more (guess): a black ribbon at its largest city, and from scale 100 a note beside it, ribbon at its head, `Quanzhou mourns 9,475`. It only grows. Formation cards read the same count as `home Quanzhou · 4,002 lost` (panel.ts `homeLine`).
- **Refugees.** From scale 100, a file of dots walks from a district people flee today (fought over or struck as a place, `report.fled`) to each neighbour they walked to in the last 5 days, with `about 110,000 a day leaving Xiamen` beside its largest city, once per district.
- **Scaffold.** Building sites keep the works ring of `drawWorks`; `marks()` reports them as `scaffold`.
- **Zoom.** Under scale 45 only a capital's blackout or crowd and a capital taken show. From 45 the stamps, smoke and city marks show; from 100 the scars and voices.

City marks (blackout, queue) are known where the nation sees today or looked in the last `STRIKE_SEEN_DAYS` (a strike's damage assessment counts). A struck plant is a small share of a connected grid, so Houshi wrecked leaves Xiamen lit (energy met 0.997, measured in scars.cjs); Taiwan's island grid goes dark when its eight largest plants are struck.

## Hook

`window.game.marks()` returns the marks drawn last frame: `{ kind, region, site, text, day, x, y }` with screen points. `kind` is one of `stamp`, `order` (an order of the player's that ended, pencil.md), `scar`, `plume`, `blackout`, `queue`, `crowd`, `resisters`, `voice`, `mourning`, `flight`, and `scar` or `scaffold` for a shown site's damage or works.

## Sub-features

- `scars-peace`: no marks on the first day, and no stamp, scar, smoke, blackout or resisters after a month of peace.
- `scars-plume`: Houshi struck by Taiwan carries smoke and its damage; Xiamen stays lit.
- `scars-dark`: Taiwan's cities go dark as China sees them after a week of strikes on its grid.
- `scars-stamp`: a beaten Kinmen landing leaves a stamp with outcome, date and losses, and a scar 60 days on.
- `home`: a beaten Kinmen landing is mourned at Quanzhou and Jinhu, Taiwan's strikes on Quanzhou walk people out of Xiamen, a landing brigade's card reads its home and losses (`recipes/home.cjs`).
- `scars-mend`: once China repairs Houshi it carries neither smoke nor scar.

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/scars.cjs` (play=CHN). It drags a Chinese wing onto Taizhong Taichung through the ring, then gives China's strikes on seven more plants, Taiwan's strikes on Houshi and China's landing on Jinhu through `sim.order` (setup), with Kinmen reinforced by `plant`. It turns Taiwan's wings from Houshi to Quanzhou (a strike that names a whole wing ends the one it flew) and advances until Houshi is whole, about 200 days in all.

## Gotchas

- A nation sees a foreign site's repair only when it looks there again, so playing the striker the scar can outlast the damage.
