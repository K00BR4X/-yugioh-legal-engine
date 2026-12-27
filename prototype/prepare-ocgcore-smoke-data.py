#!/usr/bin/env python3
"""Extract deterministic vanilla and effect-card fixtures from a ProjectIgnis CDB."""
import json
import sqlite3
import sys
from pathlib import Path

if len(sys.argv) != 3:
    raise SystemExit("usage: prepare-ocgcore-smoke-data.py <cards.cdb> <output.json>")

database, output = map(Path, sys.argv[1:])
with sqlite3.connect(database) as connection:
    connection.row_factory = sqlite3.Row
    vanilla_rows = connection.execute(
        """
        SELECT id, ot, alias, setcode, type, atk, def, level, race, attribute
        FROM datas
        WHERE id > 0 AND type = 17 AND (ot & 3) != 0
        ORDER BY id
        LIMIT 40
        """
    ).fetchall()
    effect_rows = connection.execute(
        """
        SELECT id, ot, alias, setcode, type, atk, def, level, race, attribute
        FROM datas
        WHERE id IN (5318639, 55144522)
        ORDER BY id
        """
    ).fetchall()

if len(vanilla_rows) != 40:
    raise SystemExit(f"Expected 40 legal-scope normal monsters, found {len(vanilla_rows)}")
if {int(row["id"]) for row in effect_rows} != {5318639, 55144522}:
    raise SystemExit("Pinned CDB is missing Mystical Space Typhoon or Pot of Greed")

def convert(row, role):
    setcode = int(row["setcode"] or 0)
    setcodes = [(setcode >> (16 * index)) & 0xFFFF for index in range(4)]
    setcodes = [value for value in setcodes if value]
    return {
        "code": int(row["id"]),
        "alias": int(row["alias"] or 0),
        "setcodes": setcodes,
        "type": int(row["type"]),
        "level": int(row["level"]) & 0xFF,
        "attribute": int(row["attribute"] or 0),
        "race": str(int(row["race"] or 0)),
        "attack": int(row["atk"] or 0),
        "defense": int(row["def"] or 0),
        "lscale": (int(row["level"]) >> 24) & 0xFF,
        "rscale": (int(row["level"]) >> 16) & 0xFF,
        "link_marker": int(row["def"] or 0) if int(row["type"]) & 0x4000000 else 0,
        "fixtureRole": role,
    }

cards = [convert(row, "deck") for row in vanilla_rows]
for row in effect_rows:
    code = int(row["id"])
    cards.append(convert(row, "mst" if code == 5318639 else "set_target"))

output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(cards, separators=(",", ":")), encoding="utf-8")
print(f"Prepared 40 vanilla monsters and 2 effect fixture cards from {database}")
