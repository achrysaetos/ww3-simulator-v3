"""Where each deep nation's ground forces stand: named formations at the places open sources give, each
with a guessed strength. build.py adds provincial garrisons and folds what is left into city garrisons.

A unit is {"owner", "name", "place", "lon", "lat", "troops", "label", "source"}. The label says how the
place is known; strengths are guesses throughout, said once in the source text.
"""

import json
import re
from pathlib import Path

from sites import Gazetteer

CACHE = Path(__file__).resolve().parent.parent / "cache"

# China's 13 group armies and the two big frontier districts. HQ cities are from each formation's
# Wikipedia page (read 2026-10-25); coordinates are the city's. guess: a group army has about a dozen
# brigades of 3,000 to 5,000 (IISS Military Balance 2024 lists 13 for the 73rd, as reported on
# Wikipedia), so about 45,000; Xinjiang and Tibet hold several divisions.
PLA_ARMIES = [
    ("71st Group Army", "七十一", "Xuzhou", 117.18, 34.26, 45_000),
    ("72nd Group Army", "七十二", "Huzhou", 120.09, 30.89, 45_000),
    ("73rd Group Army", "七十三", "Xiamen", 118.10, 24.58, 45_000),
    ("74th Group Army", "七十四", "Huizhou", 114.42, 23.11, 45_000),
    ("75th Group Army", "七十五", "Kunming", 102.71, 25.04, 45_000),
    ("76th Group Army", "七十六", "Xining", 101.78, 36.62, 45_000),
    ("77th Group Army", "七十七", "Chongzhou", 103.67, 30.63, 45_000),
    ("78th Group Army", "七十八", "Harbin", 126.63, 45.75, 45_000),
    ("79th Group Army", "七十九", "Liaoyang", 123.17, 41.27, 45_000),
    ("80th Group Army", "八十", "Weifang", 119.16, 36.71, 45_000),
    ("81st Group Army", "八十一", "Zhangjiakou", 114.88, 40.82, 45_000),
    ("82nd Group Army", "八十二", "Baoding", 115.46, 38.87, 45_000),
    ("83rd Group Army", "八十三", "Xinxiang", 113.93, 35.30, 45_000),
]
COMBINED_ARMS_BRIGADE = 4_500  # guess: the 3,000 to 5,000 above, nearer the top for the manoeuvre brigades
SUPPORT_BRIGADE = 2_500        # guess: air assault, special operations, engineer brigades
# Xinjiang's four combined arms divisions at their garrisons, as listed on Wikipedia's Xinjiang Military
# District page (read 2026-10-25); the district's brigades stand at Urumqi with its HQ.
XINJIANG = ("Xinjiang Military District", "Urumqi", 87.62, 43.83, 70_000)
XINJIANG_DIVISIONS = [("4th Combined Arms Division", "Kuqa"), ("6th Combined Arms Division", "Kashgar"),
                      ("8th Combined Arms Division", "Wusu"), ("11th Combined Arms Division", "Urumqi")]
PLA_DIVISION = 12_000  # guess
TIBET = ("Tibet Military District", "Lhasa", 91.13, 29.65, 40_000)
# Every province-level unit has a military district or garrison command at its capital, with its
# reserve, coastal and border defence units, and the People's Armed Police contingent beside it.
PROVINCIAL_GARRISON = 15_000  # guess: both together, a division's worth per province
HONG_KONG_MACAO = [("PLA Hong Kong Garrison", "Hong Kong", 6_000), ("PLA Macao Garrison", "Macau", 1_000)]  # guess: as commonly reported

WIKI = "Wikipedia, {} (read 2026-10-25)"

# (owner, name, place to look up, troops, label, source). The place is the city GeoNames knows it by;
# "sourced" places are from the named Wikipedia page, "guess" places are recalled, not fetched.
HAND = [
    # Japan: every army, division and brigade with its camp, from the JGSDF page. guess strengths: an army
    # HQ with its army-level units 4,000; a division 6,000 to 8,000; a brigade 2,500 to 4,000.
    ("JPN", "Northern Army HQ", "Sapporo", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "North Eastern Army HQ", "Sendai", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "Eastern Army HQ", "Nerima", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "Central Army HQ", "Itami", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "Western Army HQ", "Kumamoto", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "1st Division", "Nerima", 6_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "2nd Division", "Asahikawa", 8_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "3rd Division", "Itami", 6_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "4th Division", "Kasuga", 8_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "6th Division", "Higashine", 6_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "7th Division (armoured)", "Chitose", 6_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "8th Division", "Kumamoto", 6_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "9th Division", "Aomori", 6_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "10th Division", "Nagoya", 6_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "5th Brigade", "Obihiro", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "11th Brigade", "Sapporo", 4_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "12th Brigade (air assault)", "Shibukawa", 4_000, "sourced", "Japan Ground Self-Defense Force; Camp Somagahara in Shinto, placed at neighbouring Shibukawa"),
    ("JPN", "13th Brigade", "Hiroshima", 4_000, "sourced", "Japan Ground Self-Defense Force; Kaita, placed at neighbouring Hiroshima"),
    ("JPN", "14th Brigade", "Zentsuji", 2_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "15th Brigade", "Naha", 2_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "1st Airborne Brigade", "Funabashi", 2_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "Amphibious Rapid Deployment Brigade", "Sasebo", 3_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "1st Artillery Brigade", "Chitose", 2_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "2nd Artillery Brigade", "Yufu", 1_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "1st Helicopter Brigade", "Kisarazu", 1_500, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "1st Anti-Aircraft Artillery Brigade", "Chitose", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "2nd Anti-Aircraft Artillery Brigade", "Iizuka", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "1st Engineer Brigade", "Koga", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "2nd Engineer Brigade", "Shibata", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "3rd Engineer Brigade", "Eniwa", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "4th Engineer Brigade", "Uji", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    ("JPN", "5th Engineer Brigade", "Ogori", 1_000, "sourced", "Japan Ground Self-Defense Force"),
    # South Korea: the corps and commands, each with its divisions and brigades. guess strengths: a forward
    # corps of three or four divisions and two armoured brigades about 50,000 to 60,000.
    ("KOR", "Ground Operations Command HQ", "Yongin", 5_000, "guess", "Ground Operations Command (South Korea); HQ town recalled"),
    ("KOR", "I Corps", "Goyang", 55_000, "guess", "I Corps (South Korea): 1st, 9th, 25th divisions, 2nd and 30th Armoured brigades; HQ town recalled"),
    ("KOR", "II Corps", "Chuncheon", 50_000, "sourced", "II Corps (South Korea)"),
    ("KOR", "III Corps", "Inje", 60_000, "guess", "III Corps (South Korea): 12th, 21st, 22nd divisions, 1st Mountain, 23rd Security, 20th and 102nd Armoured brigades; HQ town recalled"),
    ("KOR", "V Corps", "Pocheon", 50_000, "guess", "Republic of Korea Army (six corps); HQ town recalled"),
    ("KOR", "VII Maneuver Corps", "Icheon", 40_000, "guess", "VII Corps (South Korea); HQ town recalled"),
    ("KOR", "Capital Defense Command", "Seoul", 15_000, "guess", "Republic of Korea Army; recalled"),
    ("KOR", "Special Warfare Command", "Icheon", 10_000, "sourced", "Republic of Korea Army Special Warfare Command"),
    ("KOR", "Second Operations Command HQ", "Daegu", 30_000, "guess", "Republic of Korea Army (two field armies); HQ city recalled"),
    # North Korea: four forward corps hold the DMZ. guess strengths: set so that, with the 820th, about 70%
    # of the army stands within about 100 km of the DMZ, as recalled from South Korea's Defense White Paper.
    ("PRK", "I Corps", "Kumgang", 170_000, "sourced", "I Corps (North Korea): HQ in Kumgang County"),
    ("PRK", "II Corps", "Pyongsan", 170_000, "sourced", "II Corps (North Korea): HQ in Pyongsan County"),
    ("PRK", "IV Corps", "Haeju", 170_000, "sourced", "IV Corps (North Korea)"),
    ("PRK", "V Corps", "Sepo", 170_000, "sourced", "V Corps (North Korea): HQ in Sepo County"),
    ("PRK", "820th Armoured Corps", "Sariwon", 50_000, "sourced", "Korean People's Army Ground Force: HQ in Sariwon"),
    ("PRK", "Pyongyang Defense Command", "Pyongyang", 70_000, "sourced", "Pyongyang Defense Command"),
    ("PRK", "III Corps", "Nampo", 50_000, "guess", "Korean People's Army Ground Force (nine infantry corps); HQ city recalled"),
    ("PRK", "VII Corps", "Hamhung", 50_000, "guess", "Korean People's Army Ground Force (nine infantry corps); HQ city recalled"),
    ("PRK", "IX Corps", "Chongjin", 40_000, "guess", "Korean People's Army Ground Force (nine infantry corps); HQ city recalled"),
    ("PRK", "X Corps", "Hyesan", 40_000, "guess", "Korean People's Army Ground Force (nine infantry corps); HQ city recalled"),
    ("PRK", "XI Corps (Storm Corps)", "Tokchon", 60_000, "guess", "Korean People's Army Special Operations Forces; HQ town recalled"),
    # Taiwan: the three army corps with their manoeuvre brigades, and the island commands, from the ROC Army
    # page. guess: brigade garrisons recalled; a corps HQ with its artillery, engineer and signals groups
    # 8,000; a brigade 4,000; the island commands a few battalions each.
    ("TWN", "6th Army Corps HQ", "Taoyuan", 8_000, "guess", "Republic of China Army: northern Taiwan; HQ at Longtan, Taoyuan, recalled"),
    ("TWN", "269th Mechanized Infantry Brigade", "Taoyuan", 4_000, "guess", "Republic of China Army, 6th Army Corps; garrison at Yangmei recalled"),
    ("TWN", "542nd Armored Brigade", "Hsinchu", 4_000, "guess", "Republic of China Army, 6th Army Corps; garrison at Hukou recalled"),
    ("TWN", "584th Armored Brigade", "Hsinchu", 4_000, "guess", "Republic of China Army, 6th Army Corps; garrison at Hukou recalled"),
    ("TWN", "10th Army Corps HQ", "Taichung", 8_000, "sourced", "10th Army Corps (Republic of China): moved to Taichung in 1972"),
    ("TWN", "234th Mechanized Infantry Brigade", "Taichung", 4_000, "guess", "Republic of China Army, 10th Army Corps; garrison recalled"),
    ("TWN", "586th Armored Brigade", "Taichung", 4_000, "guess", "Republic of China Army, 10th Army Corps; garrison recalled"),
    ("TWN", "8th Army Corps HQ", "Kaohsiung", 8_000, "guess", "Republic of China Army: southern Taiwan; HQ at Qishan, Kaohsiung, recalled"),
    ("TWN", "333rd Mechanized Infantry Brigade", "Kaohsiung", 4_000, "guess", "Republic of China Army, 8th Army Corps; garrison recalled"),
    ("TWN", "564th Armored Brigade", "Pingtung", 4_000, "guess", "Republic of China Army, 8th Army Corps; garrison recalled"),
    ("TWN", "Hua-Tung Defense Command", "Hualien", 5_000, "sourced", "Republic of China Army: eastern Taiwan"),
    ("TWN", "Aviation and Special Forces Command", "Taoyuan", 6_000, "guess", "Republic of China Army; HQ at Longtan recalled"),
]
# Towns GeoNames cities15000 does not list: (lon, lat), recalled to within about 10 km.
TOWNS = {
    "Nerima": (139.65, 35.74), "Yongin": (127.18, 37.24), "Inje": (128.17, 38.07), "Pocheon": (127.20, 37.89),
    "Kumgang": (127.85, 38.62), "Pyongsan": (126.40, 38.33), "Sepo": (127.36, 38.63), "Pingtung": (120.49, 22.67),
}
# Island commands GeoNames does not list as cities: (owner, name, lon, lat, troops, source). guess: coordinates of the main island.
ISLANDS = [
    ("TWN", "Kinmen Defense Command", 118.32, 24.44, 7_000, "Republic of China Army"),
    ("TWN", "Matsu Defense Command", 119.94, 26.16, 3_000, "Republic of China Army"),
    ("TWN", "Penghu Defense Command", 119.57, 23.57, 3_000, "Republic of China Army"),
]


def unit(owner, name, place, lon, lat, troops, label, source) -> dict:
    return {"owner": owner, "name": name, "place": place, "lon": round(lon, 3), "lat": round(lat, 3), "troops": troops, "label": label, "source": source}


def garrison(page: str) -> str | None:
    m = re.search(r"^\s*\|\s*garrison\s*=\s*(.*)$", page, re.M)
    links = re.findall(r"\[\[([^\]|]+)", m.group(1)) if m else []
    return links[-1] if links else None


def garrison_coords() -> dict[str, dict]:
    """Wikidata coordinates of each garrison town's zh.wikipedia article. A town with several (a county-level
    city that spans a desert, say) takes the one nearest the others."""
    rows = json.loads((CACHE / "wikidata" / "pla_garrisons.json").read_text())["results"]["bindings"]
    points: dict[str, list[tuple[float, float]]] = {}
    for r in rows:
        lon, lat = map(float, re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r["coord"]["value"]).groups())
        points.setdefault(r["title"]["value"], []).append((lon, lat))
    out = {}
    for title, pts in points.items():
        lon, lat = min(pts, key=lambda p: sum(abs(p[0] - q[0]) + abs(p[1] - q[1]) for q in pts))
        out[title] = {"lon": lon, "lat": lat}
    return out


def pla(gaz: Gazetteer) -> tuple[list[dict], list[str]]:
    """Each group army's brigades at the garrison their zh.wikipedia page gives; the rest of the army,
    its support brigades and those without a page, at its HQ."""
    units, missed = [], []
    zh = CACHE / "wikipedia-zh"
    coords = garrison_coords()
    for name, numeral, city, lon, lat, strength in PLA_ARMIES:
        page = (zh / f"中国人民解放军陆军第{numeral}集团军.wikitext").read_text()
        titles = sorted(set(re.findall(r"\[\[(中国人民解放军陆军(?:合成|空中突击|特种作战|工程防化)第[^\]|]*旅)[|\]]", page)))
        left = strength
        for title in titles:
            path = zh / f"{title}.wikitext"
            where = garrison(path.read_text()) if path.exists() else None
            hit = coords.get(where) or gaz.find("CHN", where or "")
            if not hit:
                missed.append(f"{title} ({where or 'no garrison'})")
                continue
            troops = COMBINED_ARMS_BRIGADE if "合成" in title else SUPPORT_BRIGADE
            short = title.removeprefix("中国人民解放军陆军")
            units.append(unit("CHN", f"{name}, {short}", where, hit["lon"], hit["lat"], troops, "sourced",
                              f"zh.wikipedia {title}, garrison {where}, placed by its Wikidata coordinates; strength a guess"))
            left -= troops
        units.append(unit("CHN", f"{name} HQ and support brigades", city, lon, lat, left, "sourced",
                           f"{WIKI.format(name)} for the HQ city; the brigades with no garrison on zh.wikipedia stay with it; strength a guess"))
    name, city, lon, lat, strength = XINJIANG
    for div, town in XINJIANG_DIVISIONS:
        hit = gaz.find("CHN", town)
        units.append(unit("CHN", f"{name}, {div}", hit["name"], hit["lon"], hit["lat"], PLA_DIVISION, "sourced", WIKI.format(name) + "; strength a guess"))
    units.append(unit("CHN", f"{name} HQ and brigades", city, lon, lat, strength - PLA_DIVISION * len(XINJIANG_DIVISIONS), "sourced", WIKI.format(name) + "; strength a guess"))
    name, city, lon, lat, strength = TIBET
    units.append(unit("CHN", name, city, lon, lat, strength, "sourced", WIKI.format(name) + "; its brigades' garrisons are not given there; strength a guess"))
    for name, city, troops in HONG_KONG_MACAO:
        hit = gaz.find("CHN", city)
        units.append(unit("CHN", name, hit["name"], hit["lon"], hit["lat"], troops, "sourced", "garrison city sourced; strength a guess as commonly reported"))
    return units, missed


def named(iso: str, gaz: Gazetteer) -> tuple[list[dict], list[str]]:
    """Every named formation of one nation, and the places that could not be found."""
    if iso == "CHN":
        return pla(gaz)
    units, missed = [], []
    for owner, name, place, troops, label, source in HAND:
        if owner != iso:
            continue
        hit = gaz.find(owner, place)
        if hit:
            units.append(unit(owner, name, hit["name"], hit["lon"], hit["lat"], troops, label, f"Wikipedia (read 2026-10-25), {source}; strength a guess"))
        elif place in TOWNS:
            units.append(unit(owner, name, place, *TOWNS[place], troops, label, f"Wikipedia (read 2026-10-25), {source}; town coordinates recalled; strength a guess"))
        else:
            missed.append(f"{owner} {name} ({place})")
    for owner, name, lon, lat, troops, source in ISLANDS:
        if owner == iso:
            units.append(unit(owner, name, name.split()[0], lon, lat, troops, "sourced", WIKI.format(source) + "; coordinates of the main island; strength a guess"))
    return units, missed
