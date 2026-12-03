import io
import json
import urllib.request
import zipfile
from pathlib import Path

CRICSHEET_ZIP_URL = "https://cricsheet.org/downloads/t20s_male_json.zip"

CRICKET_MATCHES = [
    {
        "file": "1415755.json",
        "id": "t20wc2024_final",
        "title": "India vs South Africa",
        "subtitle": "2024 T20 World Cup Final • IND won by 7 runs",
        "competition": "ICC Men's T20 World Cup 2024 Final",
        "phrasingQuality": "AI-phrased",
    },
    {
        "file": "1298150.json",
        "id": "t20wc2022_ind_pak",
        "title": "India vs Pakistan",
        "subtitle": "2022 T20 World Cup • Last-ball thriller",
        "competition": "ICC Men's T20 World Cup 2022",
        "phrasingQuality": "Template phrasing",
    },
]

CRICKET_SHORT_NAMES = {
    "V Kohli": "Kohli",
    "RG Sharma": "Rohit",
    "RR Pant": "Pant",
    "SA Yadav": "Suryakumar",
    "AR Patel": "Axar",
    "S Dube": "Dube",
    "HH Pandya": "Hardik",
    "RA Jadeja": "Jadeja",
    "JJ Bumrah": "Bumrah",
    "Arshdeep Singh": "Arshdeep",
    "Kuldeep Yadav": "Kuldeep",
    "KL Rahul": "KL Rahul",
    "R Ashwin": "Ashwin",
    "B Kumar": "Bhuvneshwar",
    "Mohammed Shami": "Shami",
    "Q de Kock": "De Kock",
    "RR Hendricks": "Hendricks",
    "AK Markram": "Markram",
    "T Stubbs": "Stubbs",
    "H Klaasen": "Klaasen",
    "DA Miller": "Miller",
    "M Jansen": "Jansen",
    "KA Maharaj": "Maharaj",
    "K Rabada": "Rabada",
    "A Nortje": "Nortje",
    "T Shamsi": "Shamsi",
    "Babar Azam": "Babar",
    "Mohammad Rizwan": "Rizwan",
    "Shan Masood": "Shan Masood",
    "Iftikhar Ahmed": "Iftikhar",
    "Shadab Khan": "Shadab",
    "Mohammad Nawaz": "Nawaz",
    "Shaheen Shah Afridi": "Shaheen",
    "Naseem Shah": "Naseem",
    "Haris Rauf": "Haris Rauf",
}


def short_cricket_name(raw: str) -> str:
    if raw in CRICKET_SHORT_NAMES:
        return CRICKET_SHORT_NAMES[raw]
    parts = raw.strip().split()
    return parts[-1] if parts else raw


def process_cricket_match(zf: zipfile.ZipFile, cfg: dict) -> dict:
    raw = json.loads(zf.read(cfg["file"]).decode("utf-8"))
    info = raw["info"]
    teams = info["teams"]
    home_team, away_team = teams[0], teams[1]
    dates = info.get("dates", ["2024-06-29"])

    squads = {}
    player_id_map = {}
    for team in teams:
        squads[team] = []
        for idx, pname in enumerate(info["players"].get(team, [])):
            pid = f"{team[:3].upper()}_{pname.replace(' ', '_')}"
            short = short_cricket_name(pname)
            player_id_map[pname] = pid
            squads[team].append({
                "id": pid,
                "fullName": pname,
                "shortName": short,
                "phonetic": short,
                "team": team,
                "jerseyNumber": idx + 1,
                "position": "Squad XI",
                "started": True,
            })

    events_out = []
    t = 0
    inn1_summary = ""
    target = None

    for inn_idx, inn in enumerate(raw["innings"]):
        innings_num = 1 if inn_idx == 0 else 2
        batting_team = inn["team"]
        bowling_team = away_team if batting_team == home_team else home_team
        total_runs = 0
        wickets = 0
        legal_balls = 0

        events_out.append({
            "id": f"{cfg['id']}_inn{innings_num}_start",
            "idx": len(events_out),
            "t": t,
            "label": f"Inn {innings_num}",
            "period": innings_num,
            "periodLabel": f"{'1st' if innings_num == 1 else '2nd'} Innings",
            "type": "period",
            "team": batting_team,
            "pId": None,
            "pName": None,
            "rId": None,
            "rName": None,
            "subId": None,
            "subName": None,
            "outcome": f"{batting_team} batting{' (Target ' + str(target) + ')' if target else ''}",
            "scoreText": f"{batting_team} 0/0 (0.0)",
            "isKey": True,
            "isGoalOrWicket": False,
            "isCard": False,
            "cardType": None,
            "locX": None,
            "xg": None,
        })

        for over_obj in inn["overs"]:
            over_num = over_obj["over"]
            over_runs = 0
            over_wickets = 0
            ball_in_over = 0

            for d_idx, d in enumerate(over_obj["deliveries"]):
                t += 12  # 12 seconds per delivery in 1x replay
                extras = d.get("extras", {})
                is_wide_or_nb = "wides" in extras or "noballs" in extras
                if not is_wide_or_nb:
                    ball_in_over += 1
                    legal_balls += 1

                runs_total = d["runs"]["total"]
                runs_batter = d["runs"]["batter"]
                total_runs += runs_total
                over_runs += runs_total

                batter_raw = d["batter"]
                bowler_raw = d["bowler"]
                batter_short = short_cricket_name(batter_raw)
                bowler_short = short_cricket_name(bowler_raw)
                batter_id = player_id_map.get(batter_raw)
                bowler_id = player_id_map.get(bowler_raw)

                has_wicket = bool(d.get("wickets"))
                if has_wicket:
                    wickets += len(d["wickets"])
                    over_wickets += len(d["wickets"])

                if has_wicket:
                    etype = "wicket"
                    w_info = d["wickets"][0]
                    w_kind = w_info.get("kind", "out")
                    w_player = short_cricket_name(w_info.get("player_out", batter_raw))
                    outcome = f"{w_player} ({w_kind})"
                    is_key = True
                elif runs_batter == 6:
                    etype = "six"
                    outcome = "SIX"
                    is_key = True
                elif runs_batter == 4:
                    etype = "four"
                    outcome = "FOUR"
                    is_key = True
                elif runs_total == 0:
                    etype = "dot"
                    outcome = "Dot ball"
                    is_key = False
                else:
                    etype = "run"
                    outcome = f"{runs_total} run{'s' if runs_total > 1 else ''}"
                    is_key = False

                over_str = f"{over_num}.{ball_in_over}"
                score_str = (
                    f"{inn1_summary} • {batting_team} {total_runs}/{wickets} ({over_str})"
                    if innings_num == 2 and inn1_summary
                    else f"{batting_team} {total_runs}/{wickets} ({over_str})"
                )

                crr = round((total_runs / max(1, legal_balls)) * 6, 2)
                balls_rem = max(0, 120 - legal_balls)
                rrr = (
                    round(((target - total_runs) / max(1, balls_rem)) * 6, 2)
                    if innings_num == 2 and target is not None
                    else None
                )

                events_out.append({
                    "id": f"{cfg['id']}_i{innings_num}_o{over_num}_d{d_idx}",
                    "idx": len(events_out),
                    "t": t,
                    "label": over_str,
                    "period": innings_num,
                    "periodLabel": f"{'1st' if innings_num == 1 else '2nd'} Innings",
                    "type": etype,
                    "team": batting_team if etype != "wicket" else bowling_team,
                    "pId": batter_id,
                    "pName": batter_short,
                    "rId": bowler_id,
                    "rName": bowler_short,
                    "subId": None,
                    "subName": None,
                    "outcome": outcome,
                    "scoreText": score_str,
                    "isKey": is_key,
                    "isGoalOrWicket": has_wicket,
                    "isCard": False,
                    "cardType": None,
                    "locX": None,
                    "xg": None,
                    "cricket": {
                        "innings": innings_num,
                        "over": over_num,
                        "ball": ball_in_over,
                        "runs": runs_total,
                        "totalRuns": total_runs,
                        "wickets": wickets,
                        "target": target,
                        "ballsRemaining": balls_rem,
                        "wicketsRemaining": 10 - wickets,
                        "crr": crr,
                        "rrr": rrr,
                    },
                })

            # Over end summary
            t += 4
            over_end_label = f"Ov {over_num + 1}"
            over_end_score = (
                f"{inn1_summary} • {batting_team} {total_runs}/{wickets} ({over_num + 1}.0)"
                if innings_num == 2 and inn1_summary
                else f"{batting_team} {total_runs}/{wickets} ({over_num + 1}.0)"
            )
            events_out.append({
                "id": f"{cfg['id']}_i{innings_num}_o{over_num}_end",
                "idx": len(events_out),
                "t": t,
                "label": over_end_label,
                "period": innings_num,
                "periodLabel": f"{'1st' if innings_num == 1 else '2nd'} Innings",
                "type": "over_end",
                "team": batting_team,
                "pId": None,
                "pName": batting_team,
                "rId": None,
                "rName": None,
                "subId": None,
                "subName": None,
                "outcome": f"{over_runs} runs, {over_wickets} wkt",
                "scoreText": over_end_score,
                "isKey": True,
                "isGoalOrWicket": False,
                "isCard": False,
                "cardType": None,
                "locX": None,
                "xg": None,
            })

        if innings_num == 1:
            inn1_summary = f"{batting_team} {total_runs}/{wickets}"
            target = total_runs + 1
            t += 20

    final_score = events_out[-1]["scoreText"] if events_out else ""
    out = {
        "match": {
            "id": cfg["id"],
            "sport": "cricket",
            "competition": cfg["competition"],
            "date": dates[0],
            "homeTeam": home_team,
            "awayTeam": away_team,
            "finalScore": final_score,
            "attribution": "Cricket ball-by-ball data powered by Cricsheet (CC BY 4.0)",
            "phrasingQuality": cfg["phrasingQuality"],
        },
        "squads": squads,
        "events": events_out,
    }

    out_path = Path(f"public/data/matches/{cfg['id']}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(events_out)} cricket events to {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")

    return {
        "id": cfg["id"],
        "title": cfg["title"],
        "subtitle": cfg["subtitle"],
        "sport": "cricket",
        "filename": f"/data/matches/{cfg['id']}.json",
        "phrasingQuality": cfg["phrasingQuality"],
    }


def main():
    print("Downloading Cricsheet T20I archive...")
    req = urllib.request.Request(CRICSHEET_ZIP_URL, headers={"User-Agent": "Mozilla/5.0"})
    zf = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(req, timeout=45).read()))

    idx_path = Path("public/data/matches_index.json")
    existing = json.loads(idx_path.read_text(encoding="utf-8")) if idx_path.exists() else []
    existing = [m for m in existing if m.get("sport") != "cricket"]

    for cfg in CRICKET_MATCHES:
        existing.append(process_cricket_match(zf, cfg))

    idx_path.write_text(json.dumps(existing, indent=2), encoding="utf-8")
    print(f"Updated {idx_path} with {len(existing)} total matches.")


if __name__ == "__main__":
    main()
