"""Score the plan spread gate from spread.cjs output files.

    python3 prototypes/continuous/gate.py base.json [variant.json ...]

For each file: the spread of outcomes (who yields, end day, Chinese losses) and the plans that clearly beat the naive
all-in landing at Taichung. A plan clearly beats it when it wins where naive loses, or wins at least five days sooner,
or wins with at least a quarter fewer Chinese losses. Across files: how often each plan wins.
"""
import json
import statistics
import sys


def score(path):
    rows = json.load(open(path))
    naive = next(r for r in rows if r["name"] == "naive all-in, Taichung")
    win = lambda r: r["winner"] == "CHN"
    beats = []
    for r in rows:
        if r is naive or not win(r):
            continue
        if not win(naive) or r["day"] <= naive["day"] - 5 or r["chnLost"] <= 0.75 * naive["chnLost"]:
            beats.append(r["name"])
    days = [r["day"] for r in rows]
    lost = [r["chnLost"] for r in rows]
    ends = {}
    for r in rows:
        ends[r["result"]] = ends.get(r["result"], 0) + 1
    battles = [b for r in rows for b in r["battles"]]
    named = sum(1 for b in battles if b["factor"] != "none")
    explained = sum(1 for b in battles if b["explained"])
    factors = {}
    for b in battles:
        factors[b["factor"]] = factors.get(b["factor"], 0) + 1
    return rows, {
        "plans": len(rows), "endings": ends, "naive": f"{naive['result']} on day {naive['day']}, {naive['chnLost']} Chinese lost",
        "day min/median/max": (min(days), statistics.median(days), max(days)),
        "chinese lost min/median/max": (min(lost), int(statistics.median(lost)), max(lost)),
        "beat naive": beats, "battles": len(battles), "why names a factor": named, "named factors explain the gap": explained,
        "deciding factors": factors,
    }


if __name__ == "__main__":
    tally = {}
    for i, path in enumerate(sys.argv[1:]):
        rows, s = score(path)
        print(f"== {path}")
        for k, v in s.items():
            print(f"  {k}: {v}")
        for r in rows:
            t = tally.setdefault(r["name"], [0, 0])
            t[0] += r["winner"] == "CHN"
            t[1] += 1
    if len(sys.argv) > 2:
        print("== China wins per plan across all files")
        for name, (w, n) in sorted(tally.items(), key=lambda x: -x[1][0]):
            print(f"  {w}/{n}  {name}")
