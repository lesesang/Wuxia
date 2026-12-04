#!/usr/bin/env python3
"""
적 수치를 성장 곡선에 맞춰 다시 계산하는 도구.
곡선과 목표는 www/data/balance.json 에 있다. tools/probe.js 로 잰 값을 곡선에 넣고 돌린다.
보스, 외전의 적, 손으로 맞춘 적(HAND_TUNED)은 건드리지 않는다. 지금 자료에서 돌리면 바뀌는 것이 없어야 한다.
    python3 tools/fit_enemies.py
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "www" / "data"
balance = json.loads((DATA / "balance.json").read_text(encoding="utf-8"))
enemies = json.loads((DATA / "enemies.json").read_text(encoding="utf-8"))


def curve_at(curve, turn):
    position = max(0, min(len(curve) - 1, turn / 12))
    low = int(position)
    high = min(len(curve) - 1, low + 1)
    return curve[low] + (curve[high] - curve[low]) * (position - low)


# 외전의 적(외전_)은 tools/content/build.py가 side.py의 FINAL_TUNE으로 수치를 정한다.
# 아래 적은 곡선으로 잡은 뒤 싸움을 보고 손으로 다시 맞췄으므로 덮어쓰지 않는다.
# 잠화원로는 천붕에서만 나와 초절정의 깊은 강호 배수(체력 1.5배)와 천붕의 배수(1.4배)가 다시 붙으므로 곡선보다 낮게 둔다
HAND_TUNED = {"북해고수", "해치", "백년천마잔영", "십이마장소면", "잠화원로"}

for key, enemy in enemies.items():
    if enemy["tier"] == "보스" or key.startswith("외전_") or key in HAND_TUNED:
        continue
    target = balance["targets"][enemy["tier"]]
    level = enemy["level"]
    enemy["hp"] = max(10, round(target["rounds"] * curve_at(balance["hp_curve"], level) * enemy.get("hp_style", 1) / 5) * 5)
    enemy["attack"] = max(1, round(target["threat"] * curve_at(balance["attack_curve"], level) * enemy.get("attack_style", 1)))

(DATA / "enemies.json").write_text(json.dumps(enemies, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(len(enemies), "enemies fitted")
