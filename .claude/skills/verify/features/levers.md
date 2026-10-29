# Levers: look, evacuate, rest, attack at sea

Four orders a player gives from the ring, each through the one order type (`src/engine/orders.ts`) and each with a face on the map or the card. AI nations at war use two of them by the same orders (`evacuate` and `rest` in `src/engine/will/will.ts`).

- **Look.** Drag an air wing onto another nation's land at peace: the tag reads `Look over or strike Zhangpingxian · all 147 aircraft · last seen 2 days ago, counts within 30%`, the ring leads with `Look over Zhangpingxian (not war)`. A pair of its aircraft flies one day over the place (`fly` with `look`): no war, nothing struck, the closest look there is (`LOOK.recon`, within 5%). The told line is `Looking over Zhangpingxian: a pair of aircraft looks over Zhangpingxian today, under China's air defence.` The next day the chronicle says `A reconnaissance flight over Zhangpingxian counted about 115k troops of China.`, with the aircraft lost to the holder's launchers when any were brought down. A gathering bracket's second line now gives how close its count is, `seen today · within 5% · confidence high`, and its corners stand wider of the place the looser the count (`err` in `src/ui/brackets.ts`), so a look draws them in.
- **Evacuate.** Drag the flag (`#flag`) onto a district of your own: the ring reads `Aim to protect Taichung`, `Evacuate Taichung (2.9m people)`, `Cancel`. People leave by its land links at 5% a day until 15% remain (`peopleLaws`), drawn as the refugee stream (features/scars.md), `about 130,000 a day leaving Taichung`. The district's card adds `Evacuating · 1.6m gone of 2.9m`. Dragging the flag there again offers `Let Taichung's people stay`. An island with no road to your own land is refused. A battle there later kills fewer civilians (`battleKill` in `rules.ts`).
- **Rest.** Drag an army whose readiness is under 70% onto quiet ground of its side: the tag reads `Move to or rest at Nantou · 30% ready · ...`, the ring `Move to Nantou`, `Rest at Nantou until 80% ready, then back`. Its card shows `55%` over `ready, resting until 80%, then back to Taichung`. Readiness settles four times as fast while it rests out of battle; once at 80% (or after 21 days) it marches back on its own and the chronicle says `Forces arrived at Taichung.` A worn formation not resting shows `ready` with its share.
- **Attack at sea.** Drag a fleet or wing onto a sea zone where you see the ships of a nation at peace with you: the tag reads `Move to Taiwan Strait off Magong or attack China's ships · ...`, the ring's danger item `Attack China's ships (war with China)`. It is war with that nation, and the fleet fights them there or the wing strikes them.

## How to get to it (user POV)

Play Taiwan. China's coast guard is in your waters from the first days, so the attack ring shows on a fleet dragged onto it. Any worn army (after a battle) gets the rest choice; the flag onto any district of yours gets the evacuation.

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/levers.cjs play=TWN`. It plants 120k Chinese troops at Zhangpingxian (`window.game.plant`), sets an army at Taichung to 30% readiness by writing its formations, and drives the four drags with the real mouse.

On 2026-10-29 (seed 1): the open-source count at Zhangpingxian was 639, the look counted 115k; Taichung's stream read 130,000 a day and 1.6m of 2.9m had gone by day 18; the 586th Armored Brigade went from 30% to 55% in four days at Nantou and was back at Taichung at 82% on day 12.
