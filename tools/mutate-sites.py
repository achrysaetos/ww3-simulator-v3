#!/usr/bin/env python3
"""Remove each site effect in turn and check that its test in tests/sites.test.ts fails.

    python3 tools/mutate-sites.py
"""
import os, subprocess, sys

WT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MUTATIONS = [
    ('power plant', 'src/engine/laws/convert.ts', ' * occupied * power;', ' * occupied;'),
    ('restore a wrecked site', 'src/engine/laws/people.ts', "    rx.term(cell(seatHolder(g, o), KIND.money), -SITE_KINDS[site.kind].repairUsd.value * site.size);\n", ''),
    ('restore a wrecked site', 'src/engine/laws/people.ts', 'Math.min(gap, P.repairPerDay)', '0'),
    ('closes the sea lanes', 'src/engine/laws/sea.ts', "let open = regionShare(g, s, lane.to, 'port') * (lane.from < R ? regionShare(g, s, lane.from, 'port') : 1);", 'let open = 1;'),
    ('closes the sea lanes', 'src/engine/laws/contest.ts', 'P.portPerDay * effectivePorts(g, s, land)', 'P.portPerDay * g.regions[land].ports'),
    ('refineries', 'src/engine/laws/flow.ts', ' * refining;', ';'),
    ('launch the sorties', 'src/engine/laws/contest.ts', " * (1 - P.sortieBase * (1 - regionShare(g, s, base, 'airbase')));", ';'),
    ('caught on the ground', 'src/engine/laws/contest.ts', '    if (s.amount[planes] > 0) rx.term(planes, -P.planesOnGround * (site.size / fields) * s.amount[planes]);\n', ''),
    ('naval bases', 'src/engine/laws/contest.ts', '      if (ships > 0) target *= ', '      if (ships < 0) target *= '),
    ('refused when malformed', 'src/engine/orders.ts', "      if (act.site !== undefined && (target === order.owner ||", "      if (act.site !== undefined && false && (target === order.owner ||"),
]

bad = 0
for test, path, old, new in MUTATIONS:
    full = f'{WT}/{path}'
    src = open(full).read()
    if src.count(old) != 1:
        print(f'SKIP {test}: pattern not found once in {path}')
        bad += 1
        continue
    open(full, 'w').write(src.replace(old, new))
    try:
        r = subprocess.run(['npx', 'vitest', 'run', 'tests/sites.test.ts', '-t', test], cwd=WT, capture_output=True, text=True)
    finally:
        open(full, 'w').write(src)
    failed = r.returncode != 0 and ' failed' in r.stdout
    print(f"{'caught ' if failed else 'MISSED '} {test}: {path}: {old.strip()[:70]}")
    bad += 0 if failed else 1
sys.exit(1 if bad else 0)
