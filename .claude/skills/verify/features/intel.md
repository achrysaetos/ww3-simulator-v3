# Intelligence and wars of choice

AI nations start wars on their own, rarely, with a motive (`src/engine/habits.ts`: `declareAim`, `deterred`, `startWar`). The rival sees it coming through the intelligence line.

- **Aim at peace.** A nation whose constitution claims another's land (`CLAIMS` in `aims.ts`: China on Taiwan, the two Koreas on each other) sets an aim to take a claimed district next to its ground, or the rival's capital, when two things hold. First, it is not deterred: its military budget is at least 1.5 times the rival's plus every ally or partner of the rival whose people would back a war (a thin nation such as the US always counts). Second, the defenders it has seen are outnumbered 1.5 to 1 by what it can bring. It drops the aim when either stops holding.
- **Buildup.** On the first review after it sets the aim it moves half the troops beside its staging ground there.
- **War.** After 60 days of holding the aim, with its people backing a war, still not deterred, at 3 to 1 odds as it sees them, with the sea and the crossing window in its favour, it moves on 10% of its weekly reviews with a take of the aimed district. Habits may start a war only with a take of their declared aim (`issue` in `orders.ts`).
- **Intelligence line.** Every foreign nation's panel (a district of theirs) has an `Intelligence` line from `aimSeen` in `aims.ts`: the aim, the troops and sailors on warships of theirs you have seen in and around the target and in the ports in reach of it, how fresh the look is, and a confidence (high within 7 days with a watched look, moderate within 30, else low). With nothing seen it says `No sign of an aim in what you have seen of its forces.` Both sides of a claim keep their pictures day by day (`involved` in `knowledge.ts`).

## Sub-features

- `no-sign`: in the untouched world the US deters China and the line shows no sign of an aim.
- `aim-seen`: with the US partnership cut, China aims at Jinhu (Kinmen) and Taiwan reads it with high confidence.

## How to get to it (user POV)

Press any district of another nation. The line sits under the stance and the favour line.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/intel.cjs play=TWN`.

On 2026-10-25, with the US partnership cut, Taiwan read China aiming at Jinhu with 69k troops and 38k sailors on warships seen today, confidence high, 30 days in.

## Gotchas

- Cutting a partnership is setup only (it writes `geo.partners`); there is no order that does it.
- In the untouched world no nation holds an aim at peace, so the line always reads no sign.
