import json
import urllib.request
from pathlib import Path

MATCHES = [
    {
        "sb_id": 3869685,
        "id": "wc2022_final",
        "title": "Argentina 3-3 France",
        "subtitle": "2022 World Cup Final • 4-2 Pens",
        "competition": "FIFA World Cup 2022 Final",
        "date": "2022-12-18",
        "homeTeam": "Argentina",
        "awayTeam": "France",
        "finalScore": "3 - 3 (4 - 2 pens)",
        "phrasingQuality": "AI-phrased",
    },
    {
        "sb_id": 3943043,
        "id": "euro2024_final",
        "title": "Spain 2-1 England",
        "subtitle": "UEFA Euro 2024 Final",
        "competition": "UEFA Euro 2024 Final",
        "date": "2024-07-14",
        "homeTeam": "Spain",
        "awayTeam": "England",
        "finalScore": "2 - 1",
        "phrasingQuality": "Template phrasing",
    },
    {
        "sb_id": 3869321,
        "id": "wc2022_ned_arg",
        "title": "Netherlands 2-2 Argentina",
        "subtitle": "2022 World Cup QF • 3-4 Pens",
        "competition": "FIFA World Cup 2022 Quarter-Final",
        "date": "2022-12-09",
        "homeTeam": "Netherlands",
        "awayTeam": "Argentina",
        "finalScore": "2 - 2 (3 - 4 pens)",
        "phrasingQuality": "Template phrasing",
    },
]

SHORT_NAME_OVERRIDES = {
    "Lionel Andrés Messi Cuccittini": "Messi",
    "Ángel Fabián Di María Hernández": "Di María",
    "Julián Álvarez": "Álvarez",
    "Alexis Mac Allister": "Mac Allister",
    "Rodrigo Javier De Paul": "De Paul",
    "Enzo Jeremías Fernández": "Enzo Fernández",
    "Cristian Gabriel Romero": "Romero",
    "Nicolás Hernán Otamendi": "Otamendi",
    "Nahuel Molina Lucero": "Molina",
    "Nicolás Alejandro Tagliafico": "Tagliafico",
    "Damián Emiliano Martínez": "E. Martínez",
    "Lautaro Javier Martínez": "L. Martínez",
    "Kylian Mbappé Lottin": "Mbappé",
    "Antoine Griezmann": "Griezmann",
    "Olivier Giroud": "Giroud",
    "Ousmane Dembélé": "Dembélé",
    "Aurélien Djani Tchouaméni": "Tchouaméni",
    "Theo Bernard François Hernández": "T. Hernández",
    "Randal Kolo Muani": "Kolo Muani",
    "Lamine Yamal Nasraoui Ebana": "Yamal",
    "Nicholas Williams Arthuer": "Nico Williams",
    "Rodrigo Hernández Cascante": "Rodri",
    "Álvaro Borja Morata Martín": "Morata",
    "Daniel Olmo Carvajal": "Dani Olmo",
    "Fabián Ruiz Peña": "Fabián Ruiz",
    "Daniel Carvajal Ramos": "Carvajal",
    "Marc Cucurella Saseta": "Cucurella",
    "Mikel Oyarzabal Ugarte": "Oyarzabal",
    "Jude Victor William Bellingham": "Bellingham",
    "Harry Edward Kane": "Kane",
    "Bukayo Saka": "Saka",
    "Philip Foden": "Foden",
    "Cole Jermaine Palmer": "Palmer",
    "Declan Rice": "Rice",
    "Kobbie Mainoo": "Mainoo",
    "Jordan Pickford": "Pickford",
    "Wout Weghorst": "Weghorst",
    "Virgil van Dijk": "Van Dijk",
    "Frenkie de Jong": "De Jong",
    "Cody Mathès Gakpo": "Gakpo",
    "Memphis Depay": "Depay",
}

PHONETIC_HINTS = {
    "Messi": "Messy",
    "Di María": "Dee Mah-ree-ah",
    "Álvarez": "Al-vah-rez",
    "Mbappé": "Em-bap-pay",
    "Griezmann": "Greez-man",
    "Tchouaméni": "Choo-ah-men-ee",
    "Dembélé": "Dem-beh-lay",
    "Yamal": "Yah-mal",
    "Oyarzabal": "Oy-ar-zah-bal",
    "Cucurella": "Coo-coo-reh-yah",
}


def get_short_name(full_name: str, nickname: str | None = None) -> str:
    if full_name in SHORT_NAME_OVERRIDES:
        return SHORT_NAME_OVERRIDES[full_name]
    if nickname:
        return nickname
    parts = full_name.strip().split()
    return parts[-1] if parts else full_name


def format_minute_label(period: int, minute: int) -> str:
    if period == 5:
        return "PENS"
    if period == 1 and minute >= 45:
        return f"45+{minute - 45}'"
    if period == 2 and minute >= 90:
        return f"90+{minute - 90}'"
    if period == 3 and minute >= 105:
        return f"105+{minute - 105}'"
    if period == 4 and minute >= 120:
        return f"120+{minute - 120}'"
    return f"{minute}'"


def get_period_label(period: int) -> str:
    return {
        1: "1st Half",
        2: "2nd Half",
        3: "Extra Time 1",
        4: "Extra Time 2",
        5: "Penalties",
    }.get(period, "Live")


def process_match(cfg: dict) -> dict:
    sb_id = cfg["sb_id"]
    print(f"Fetching StatsBomb match {sb_id} ({cfg['title']})...")
    lineups_url = f"https://raw.githubusercontent.com/statsbomb/open-data/master/data/lineups/{sb_id}.json"
    events_url = f"https://raw.githubusercontent.com/statsbomb/open-data/master/data/events/{sb_id}.json"

    lineups_raw = json.loads(urllib.request.urlopen(lineups_url, timeout=30).read().decode("utf-8"))
    events_raw = json.loads(urllib.request.urlopen(events_url, timeout=30).read().decode("utf-8"))

    players = {}
    squads = {cfg["homeTeam"]: [], cfg["awayTeam"]: []}

    for team_obj in lineups_raw:
        team_name = team_obj["team_name"]
        for p in team_obj["lineup"]:
            pid = str(p["player_id"])
            full_name = p["player_name"]
            short_name = get_short_name(full_name, p.get("player_nickname"))
            positions = p.get("positions", [])
            pos = positions[0]["position"] if positions else "Sub"
            started = len(positions) > 0 and positions[0].get("start_reason") == "Starting XI"
            entry = {
                "id": pid,
                "fullName": full_name,
                "shortName": short_name,
                "phonetic": PHONETIC_HINTS.get(short_name, short_name),
                "team": team_name,
                "jerseyNumber": p.get("jersey_number"),
                "position": pos,
                "started": started,
            }
            players[pid] = entry
            if team_name in squads:
                squads[team_name].append(entry)

    for tname in squads:
        squads[tname].sort(key=lambda x: (not x["started"], x["jerseyNumber"] or 99))

    s_home = 0
    s_away = 0
    p_home = 0
    p_away = 0
    last_t = 0
    events_out = []

    passes_total = 0
    passes_recip = 0

    for e in events_raw:
        raw_type = e["type"]["name"]
        period = e["period"]
        minute = e["minute"]
        second = e["second"]
        t = max(last_t, minute * 60 + second)
        last_t = t

        team_name = e["team"]["name"]
        if raw_type in ("Half Start", "Half End") and team_name != cfg["homeTeam"]:
            continue

        p_obj = e.get("player")
        pid = str(p_obj["id"]) if p_obj else None
        pname = players[pid]["shortName"] if pid and pid in players else (
            get_short_name(p_obj["name"]) if p_obj else None
        )

        rid = None
        rname = None
        sub_id = None
        sub_name = None
        outcome = None
        is_key = False
        is_goal = False
        is_card = False
        card_type = None
        xg = None
        loc = e.get("location")
        loc_x = round(loc[0], 1) if loc and len(loc) >= 2 else None

        unified_type = None

        if raw_type == "Pass":
            passes_total += 1
            unified_type = "pass"
            pass_data = e.get("pass", {})
            recip = pass_data.get("recipient")
            if recip:
                passes_recip += 1
                rid = str(recip["id"])
                rname = players[rid]["shortName"] if rid in players else get_short_name(recip["name"])
            out_obj = pass_data.get("outcome")
            outcome = out_obj["name"] if out_obj else "Complete"
        elif raw_type == "Carry":
            unified_type = "carry"
        elif raw_type == "Shot":
            shot_data = e.get("shot", {})
            outcome = shot_data.get("outcome", {}).get("name", "Off Target")
            xg = round(shot_data.get("statsbomb_xg", 0.0), 3)
            if outcome == "Goal":
                unified_type = "goal"
                is_goal = True
                is_key = True
                if period == 5:
                    if team_name == cfg["homeTeam"]:
                        p_home += 1
                    else:
                        p_away += 1
                else:
                    if team_name == cfg["homeTeam"]:
                        s_home += 1
                    else:
                        s_away += 1
            else:
                unified_type = "shot"
                if xg >= 0.15 or outcome in ("Saved", "Post"):
                    is_key = True
        elif raw_type == "Goal Keeper":
            gk = e.get("goalkeeper", {})
            gk_type = gk.get("type", {}).get("name", "")
            gk_out = gk.get("outcome", {}).get("name", "")
            outcome = f"{gk_type}: {gk_out}".strip(": ")
            unified_type = "save"
            if "Save" in gk_type or "Saved" in gk_out:
                is_key = True
        elif raw_type == "Foul Committed":
            fc = e.get("foul_committed", {})
            card = fc.get("card", {}).get("name")
            if card:
                unified_type = "card"
                is_card = True
                is_key = True
                card_type = card
                outcome = card
            elif fc.get("penalty"):
                unified_type = "foul"
                outcome = "Penalty Conceded"
                is_key = True
            else:
                unified_type = "foul"
                outcome = "Foul"
        elif raw_type == "Bad Behaviour":
            card = e.get("bad_behaviour", {}).get("card", {}).get("name")
            if card:
                unified_type = "card"
                is_card = True
                is_key = True
                card_type = card
                outcome = card
        elif raw_type == "Substitution":
            unified_type = "sub"
            rep = e.get("substitution", {}).get("replacement")
            if rep:
                sub_id = str(rep["id"])
                sub_name = players[sub_id]["shortName"] if sub_id in players else get_short_name(rep["name"])
            outcome = "Substitution"
        elif raw_type in ("Interception", "Clearance", "Block"):
            unified_type = "defensive"
            outcome = raw_type
        elif raw_type in ("Half Start", "Half End"):
            unified_type = "period"
            outcome = raw_type
            is_key = True

        if not unified_type:
            continue

        score_text = (
            f"{s_home} - {s_away} (Pens {p_home}-{p_away})"
            if period == 5
            else f"{s_home} - {s_away}"
        )

        events_out.append({
            "id": e["id"],
            "idx": len(events_out),
            "t": t,
            "label": format_minute_label(period, minute),
            "period": period,
            "periodLabel": get_period_label(period),
            "type": unified_type,
            "team": team_name,
            "pId": pid,
            "pName": pname,
            "rId": rid,
            "rName": rname,
            "subId": sub_id,
            "subName": sub_name,
            "outcome": outcome,
            "scoreText": score_text,
            "isKey": is_key,
            "isGoalOrWicket": is_goal,
            "isCard": is_card,
            "cardType": card_type,
            "locX": loc_x,
            "xg": xg,
        })

    print(f"  -> {len(events_out)} events, pass recipients: {passes_recip}/{passes_total} ({passes_recip*100//max(1,passes_total)}%)")

    out = {
        "match": {
            "id": cfg["id"],
            "sport": "football",
            "competition": cfg["competition"],
            "date": cfg["date"],
            "homeTeam": cfg["homeTeam"],
            "awayTeam": cfg["awayTeam"],
            "finalScore": cfg["finalScore"],
            "attribution": "Football data powered by StatsBomb Open Data (CC BY 4.0)",
            "phrasingQuality": cfg["phrasingQuality"],
        },
        "squads": squads,
        "events": events_out,
    }

    out_path = Path(f"public/data/matches/{cfg['id']}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {
        "id": cfg["id"],
        "title": cfg["title"],
        "subtitle": cfg["subtitle"],
        "sport": "football",
        "filename": f"/data/matches/{cfg['id']}.json",
        "phrasingQuality": cfg["phrasingQuality"],
    }


def main():
    index_entries = []
    for cfg in MATCHES:
        index_entries.append(process_match(cfg))

    idx_path = Path("public/data/matches_index.json")
    idx_path.write_text(json.dumps(index_entries, indent=2), encoding="utf-8")
    print(f"Updated {idx_path} with {len(index_entries)} football matches.")


if __name__ == "__main__":
    main()
