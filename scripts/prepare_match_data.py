import json
import urllib.request
from pathlib import Path

MATCH_ID = 3869685
EVENTS_URL = f"https://raw.githubusercontent.com/statsbomb/open-data/master/data/events/{MATCH_ID}.json"
LINEUPS_URL = f"https://raw.githubusercontent.com/statsbomb/open-data/master/data/lineups/{MATCH_ID}.json"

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
    "Marcos Javier Acuña": "Acuña",
    "Gonzalo Ariel Montiel": "Montiel",
    "Leandro Daniel Paredes": "Paredes",
    "Germán Alejandro Pezzella": "Pezzella",
    "Paulo Bruno Exequiel Dybala": "Dybala",
    "Lautaro Javier Martínez": "L. Martínez",
    "Kylian Mbappé Lottin": "Mbappé",
    "Antoine Griezmann": "Griezmann",
    "Olivier Giroud": "Giroud",
    "Ousmane Dembélé": "Dembélé",
    "Aurélien Djani Tchouaméni": "Tchouaméni",
    "Adrien Rabiot": "Rabiot",
    "Theo Bernard François Hernández": "T. Hernández",
    "Dayotchanculle Upamecano": "Upamecano",
    "Raphaël Varane": "Varane",
    "Jules Koundé": "Koundé",
    "Hugo Lloris": "Lloris",
    "Randal Kolo Muani": "Kolo Muani",
    "Marcus Thuram": "Thuram",
    "Kingsley Coman": "Coman",
    "Eduardo Camavinga": "Camavinga",
    "Youssouf Fofana": "Fofana",
    "Ibrahima Konaté": "Konaté",
    "Axel Disasi": "Disasi",
}

PHONETIC_HINTS = {
    "Messi": "Messy",
    "Di María": "Dee Mah-ree-ah",
    "Álvarez": "Al-vah-rez",
    "Mac Allister": "Mac Al-is-ter",
    "De Paul": "Deh Powl",
    "Enzo Fernández": "Enzo Fer-nan-dez",
    "Romero": "Ro-meh-ro",
    "Otamendi": "Oh-tah-men-dee",
    "Molina": "Mo-lee-nah",
    "Tagliafico": "Tal-yah-fee-ko",
    "E. Martínez": "Mar-tee-nez",
    "L. Martínez": "Lautaro Mar-tee-nez",
    "Acuña": "Ah-koon-yah",
    "Montiel": "Mon-tee-el",
    "Paredes": "Pah-reh-des",
    "Pezzella": "Pet-zel-lah",
    "Dybala": "Dee-bah-lah",
    "Mbappé": "Em-bap-pay",
    "Griezmann": "Greez-man",
    "Giroud": "Zhee-roo",
    "Dembélé": "Dem-beh-lay",
    "Tchouaméni": "Choo-ah-men-ee",
    "Rabiot": "Rab-ee-oh",
    "T. Hernández": "Er-nan-dez",
    "Upamecano": "Oo-pah-meh-kah-no",
    "Varane": "Vah-ran",
    "Koundé": "Koon-day",
    "Lloris": "Yor-ees",
    "Kolo Muani": "Ko-lo Mwah-nee",
    "Thuram": "Too-ram",
    "Coman": "Ko-man",
    "Camavinga": "Ka-ma-ving-ga",
    "Fofana": "Fo-fah-nah",
    "Konaté": "Ko-nah-tay",
    "Disasi": "Dee-sah-see",
}


def get_short_name(full_name: str, nickname: str | None = None) -> str:
    if full_name in SHORT_NAME_OVERRIDES:
        return SHORT_NAME_OVERRIDES[full_name]
    if nickname:
        return nickname
    parts = full_name.strip().split()
    return parts[-1] if parts else full_name


def main():
    print("Downloading lineups...")
    lineups_raw = json.loads(urllib.request.urlopen(LINEUPS_URL, timeout=30).read().decode("utf-8"))
    print("Downloading events...")
    events_raw = json.loads(urllib.request.urlopen(EVENTS_URL, timeout=30).read().decode("utf-8"))

    players = {}
    squads = {"Argentina": [], "France": []}

    for team_obj in lineups_raw:
        team_name = team_obj["team_name"]
        for p in team_obj["lineup"]:
            pid = p["player_id"]
            full_name = p["player_name"]
            short_name = get_short_name(full_name, p.get("player_nickname"))
            positions = p.get("positions", [])
            pos = positions[0]["position"] if positions else "Sub"
            started = len(positions) > 0 and positions[0].get("start_reason") == "Starting XI"
            player_entry = {
                "id": pid,
                "fullName": full_name,
                "shortName": short_name,
                "phonetic": PHONETIC_HINTS.get(short_name, short_name),
                "team": team_name,
                "jerseyNumber": p.get("jersey_number"),
                "position": pos,
                "started": started,
            }
            players[pid] = player_entry
            if team_name in squads:
                squads[team_name].append(player_entry)

    # Sort squads: starters first, then by jersey number
    for team_name in squads:
        squads[team_name].sort(key=lambda x: (not x["started"], x["jerseyNumber"] or 99))

    # Track which events are kept and compute monotonic timelineSec
    kept_types = {
        "Pass",
        "Carry",
        "Shot",
        "Goal Keeper",
        "Foul Committed",
        "Bad Behaviour",
        "Substitution",
        "Interception",
        "Clearance",
        "Block",
        "Half Start",
        "Half End",
    }

    score_home = 0
    score_away = 0
    pen_home = 0
    pen_away = 0

    # Compute period offsets to handle stoppage time cleanly without backward jumps
    # We'll track last_timeline_sec so timestamps are strictly non-decreasing
    last_timeline_sec = 0
    normalized_events = []

    for idx, e in enumerate(events_raw):
        etype = e["type"]["name"]
        if etype not in kept_types:
            continue

        period = e["period"]
        minute = e["minute"]
        second = e["second"]
        raw_sec = minute * 60 + second
        timeline_sec = max(last_timeline_sec, raw_sec)
        last_timeline_sec = timeline_sec

        team_name = e["team"]["name"]
        p_obj = e.get("player")
        pid = p_obj["id"] if p_obj else None
        pname = players[pid]["shortName"] if pid and pid in players else (
            get_short_name(p_obj["name"]) if p_obj else None
        )

        recip_id = None
        recip_name = None
        outcome = None
        is_goal = False
        is_big_chance = False
        is_card = False
        card_type = None
        is_assist = False
        sub_replacement_id = None
        sub_replacement_name = None
        xg = None

        loc = e.get("location")
        loc_x = round(loc[0], 1) if loc and len(loc) >= 2 else None

        if etype == "Pass":
            pass_data = e.get("pass", {})
            recip = pass_data.get("recipient")
            if recip:
                recip_id = recip["id"]
                recip_name = players[recip_id]["shortName"] if recip_id in players else get_short_name(recip["name"])
            out_obj = pass_data.get("outcome")
            outcome = out_obj["name"] if out_obj else "Complete"
            is_assist = bool(pass_data.get("goal_assist"))

        elif etype == "Shot":
            shot_data = e.get("shot", {})
            outcome = shot_data.get("outcome", {}).get("name", "Off Target")
            xg = round(shot_data.get("statsbomb_xg", 0.0), 3)
            if outcome == "Goal":
                is_goal = True
                is_big_chance = True
                if period == 5:
                    if team_name == "Argentina":
                        pen_home += 1
                    else:
                        pen_away += 1
                else:
                    if team_name == "Argentina":
                        score_home += 1
                    else:
                        score_away += 1
            elif xg >= 0.15 or outcome in ("Saved", "Post"):
                is_big_chance = True

        elif etype == "Goal Keeper":
            gk_data = e.get("goalkeeper", {})
            gk_type = gk_data.get("type", {}).get("name", "")
            gk_out = gk_data.get("outcome", {}).get("name", "")
            outcome = f"{gk_type}: {gk_out}".strip(": ")
            if "Save" in gk_type or "Saved" in gk_out:
                is_big_chance = True

        elif etype == "Foul Committed":
            fc = e.get("foul_committed", {})
            card = fc.get("card", {}).get("name")
            if card:
                is_card = True
                card_type = card
                outcome = card
            elif fc.get("penalty"):
                outcome = "Penalty Conceded"
                is_big_chance = True
            else:
                outcome = "Foul"

        elif etype == "Bad Behaviour":
            bb = e.get("bad_behaviour", {})
            card = bb.get("card", {}).get("name")
            if card:
                is_card = True
                card_type = card
                outcome = card

        elif etype == "Substitution":
            sub = e.get("substitution", {})
            rep = sub.get("replacement")
            if rep:
                sub_replacement_id = rep["id"]
                sub_replacement_name = (
                    players[sub_replacement_id]["shortName"]
                    if sub_replacement_id in players
                    else get_short_name(rep["name"])
                )
            outcome = "Substitution"

        elif etype == "Interception":
            outcome = e.get("interception", {}).get("outcome", {}).get("name", "Won")

        # Skip incomplete/noise Half Start & Half End duplicates (StatsBomb logs 2 per half, one per team)
        if etype in ("Half Start", "Half End") and team_name != "Argentina":
            continue

        normalized_events.append({
            "id": e["id"],
            "idx": len(normalized_events),
            "period": period,
            "minute": minute,
            "second": second,
            "t": timeline_sec,
            "type": etype,
            "team": team_name,
            "pId": pid,
            "pName": pname,
            "rId": recip_id,
            "rName": recip_name,
            "subId": sub_replacement_id,
            "subName": sub_replacement_name,
            "outcome": outcome,
            "locX": loc_x,
            "xg": xg,
            "isGoal": is_goal,
            "isBigChance": is_big_chance,
            "isCard": is_card,
            "cardType": card_type,
            "isAssist": is_assist,
            "sHome": score_home,
            "sAway": score_away,
            "pHome": pen_home,
            "pAway": pen_away,
        })

    output = {
        "match": {
            "id": MATCH_ID,
            "competition": "FIFA World Cup 2022 Final",
            "date": "2022-12-18",
            "homeTeam": "Argentina",
            "awayTeam": "France",
            "finalScore": "3 - 3 (4 - 2 pens)",
            "attribution": "Data powered by StatsBomb Open Data (CC BY 4.0)",
        },
        "squads": squads,
        "events": normalized_events,
    }

    out_path = Path("public/data/wc2022_final.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"Wrote {len(normalized_events)} normalized events to {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")
    print(f"Final score tracked: {score_home}-{score_away} (pens {pen_home}-{pen_away})")
    print(f"Goals: {sum(1 for ev in normalized_events if ev['isGoal'])}, Cards: {sum(1 for ev in normalized_events if ev['isCard'])}, BigChances: {sum(1 for ev in normalized_events if ev['isBigChance'])}")


if __name__ == "__main__":
    main()
