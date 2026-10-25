# What the player's nation knows

The player sees other nations' forces as their nation last saw them, not as they are. A foreign badge stands where the last look put it and carries that look's rounded estimate. It fades over 30 days. Clicking the region shows `<Nation> forces about 40k troops` and a faint `Last look` row: `seen 3 days ago from orbit`, `seen today by patrols`, `open sources, 20 days ago`. Land the nation has not looked at for more than 3 days carries a faint grey haze that deepens with age; the sea stays clear. Watch mode (`play=-1`) shows the truth with no haze.

Looks come from the player's own land and patrols, its satellites and its allies' (the US shares with Japan, South Korea and Taiwan; Russia with North Korea), and its strikes. North Korea sees the south from orbit only every few days, so it is the clearest place to watch a sighting go stale.

## Sub-features

- `fog-stale` keeps a foreign army on the map and in the panel, with its age, after it has moved away and until the next look.
- `fog-fresh` drops it once a new look finds the region empty.
- `fog-haze` draws the haze on land not looked at for more than 3 days.
- `fog-strike` refuses a strike at sea or on friendly ground not looked at in 3 days (`has not seen <region> for N days`), and ends a strike on a fleet that sailed away after one empty pass (`no enemy seen there any more`).

## How to get to it (user POV)

- Play North Korea, let time run, and click a South Korean district away from the border.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=PRK`.

- **Stale.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/fog.cjs play=PRK`. The recipe picks a South Korean district North Korea sees only from orbit, waits for a fresh pass, moves the army out through the engine shortcut, and advances until it has gone. It clicks the district and asserts the panel still reads `South Korea forces about Nk troops` with `Last look seen N days ago from orbit`, and that `badges()` has a South Korean army there with `age` of 1 or more.
- **Fresh.** It then advances to the next pass, clicks again and asserts no South Korean forces row.
- **Proof.** `01-stale.png` shows the panel and the faded badge; `02-seen-again.png` shows the district empty. `log.txt` logs the real troops there (`truth`) beside what the panel says.

## Gotchas

- Moving another nation's army is an engine shortcut (`sim.order`), not a user path; it only sets up what the player then sees.
- A district next to North Korean land or forces is watched live, so it never goes stale. The recipe skips those (`look(name).how` of 4 or more).
- A satellite pass can be lost to cloud, so the wait for a fresh pass varies by date.
