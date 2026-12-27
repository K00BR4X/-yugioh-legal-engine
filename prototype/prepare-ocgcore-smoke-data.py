#!/usr/bin/env python3
"""Extract a deterministic 40-card vanilla-monster fixture from a ProjectIgnis CDB."""
import json
import sqlite3
import sys
from pathlib import Path

if len(sys.argv) != 3:
    raise SystemExit("usage: prepare-ocgcore-smoke-data.py <cards.cdb> <output.json>")

database, output = map(Path, sys.argv[1:])
with sqlite3.connect(database) as connection:
    connection.row_factory = sqlite3.Row
    rows = connection.execute(
        """
        SELECT id, ot, alias, setcode, type, atk, def, level, race, attribute
        FROM datas
        WHERE type = 17 AND (ot & 3) != 0
        ORDER BY id
        LIMIT 40
        """
    ).fetchall()

if len(rows) != 40:
    raise SystemExit(f"Expected 40 legal-scope normal monsters, found {len(rows)}")

cards = []
for row in rows:
    setcode = int(row["setcode"] or 0)
    setcodes = [(setcode >> (16 * index)) & 0xFFFF for index in range(4)]
    setcodes = [value for value in setcodes if value]
    cards.append({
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
        "link_marker": 0,
    })

output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(cards, separators=(",", ":")), encoding="utf-8")
print(f"Prepared {len(cards)} normal-monster records from {database}")
