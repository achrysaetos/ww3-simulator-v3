# What the player's nation knows

The player sees other nations' forces as their nation last saw them, not as they are. A foreign badge stands where the last look put it and carries that look's rounded estimate. It fades over 30 days. Clicking the region shows `<Nation> forces about 40k troops` and a faint `Last look` row: `seen 3 days ago by patrols and radar`, `seen today by its strikes`, `open sources, 20 days ago`. Land the nation has not looked at for more than 3 days carries a faint grey haze that deepens with age; the sea stays clear. Watch mode (`play=-1`) shows the truth with no haze.

Looks come from the player's own land, whatever lies within reach of its forces (land and troops one link out, ships and air wings two), its allies' and partners' looks (the US and Taiwan are partners), and its strikes. Beyond that a nation has only the open-source picture taken when it starts watching, so North Korea's view of South Korea's interior is the clearest place to watch a sighting go stale.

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

- **Stale.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/fog.cjs play=PRK`. The recipe picks a coastal South Korean district North Korea knows only from open sources, moves the army out through the engine shortcut, and advances until it has gone. It clicks the district and asserts the panel still reads `South Korea forces about Nk troops` with `Last look open sources, N days ago`, and that `badges()` has a South Korean army there with `age` of 1 or more.
- **Fresh.** It then sails a North Korean fleet off that coast (the `order` shortcut), advances until the fleet's look is fresh, clicks again and asserts `Last look seen today` with no South Korean troops (a port district keeps its navy).
- **Proof.** `01-stale.png` shows the panel and the faded badge; `02-seen-again.png` shows the district empty. `log.txt` logs the real troops there (`truth`) beside what the panel says.

## Gotchas

- Moving another nation's army is an engine shortcut (`sim.order`), not a user path; it only sets up what the player then sees.
- A district next to North Korean land or forces is watched live, so it never goes stale. The recipe skips those (`look(name).how` of 3 or more).
- The wait for the fresh look is the fleet's sailing time, so it varies with where the district is.
