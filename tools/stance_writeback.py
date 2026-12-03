#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""招安立场锚 writeback（2026-12-04 实测后立项）。

背景：五场对照实测（~/workspace/your_files/招安立场实测-20261204.md）证明，
角色被「招安」集体话术带偏与否，取决于卡内有没有可被引用的具体立场锚点：
武松卡里有菊花会事件锚（ooc_redline「违心当席附和招安」+ social_mode
「菊花之会却当众顶撞兄长招安之议」等六处），五轮全顶住；林冲、鲁智深卡里
「招安」二字零出现，双双翻车。本脚本按武松的款式给林冲（沉默型）、
鲁智深（直斥型）补锚，并给世界书无主语集体方针条目加归属定性。

补锚原著依据（据仓库内 www/data/original_shuihu_full.js 菊花会一回逐字核对）：
- 武松原话：「今日也要招安，明日也要招安，去冷了弟兄们的心！」
- 李逵原话：「招安，招安，招甚鸟安！」
- 鲁智深原话：「只今满朝文武，多是奸邪，蒙蔽圣聪……招安不济事，便拜辞了，
  明日一个个各去寻趁罢。」（本版「直裰染做皂了」一句有缺字，仅引用无缺字段）
- 林冲在该回通篇无一语——沉默型锚据此与任务口径（议招安时林冲不语）写成。

落地对象：www/data/run_shuihu_full.js（导出/重组会覆盖数据，重跑本脚本即可）。
改动范围：rp_cards 中林冲/鲁智深的 fields + 两卡 md + profiles 同名 md 同步；
worldbook 8 条方针类条目 rules[0] 插入归属说明（只加不删）。全部操作幂等。

用法: python3 tools/stance_writeback.py   （在仓库根目录运行）
"""
import json
import os
import re
import shutil
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(REPO, "www", "data", "run_shuihu_full.js")
BACKUP_PATH = os.path.join(REPO, "tools", "backups", "run_shuihu_full.js.bak")
RUN_MARK = 'window.__DATA__.runs["shuihu_full"]='
CARD_MARK = 'window.__DATA__.rp_cards["shuihu_full"]='

# ---------------------------------------------------------------- 卡补锚
# append:       field -> (分隔符, 追加文本)；文本已在值中则跳过（幂等）
# insert_after: field -> (锚点原段, 新段)；在锚点段后以「；」插入新段
# replace:      field -> (原段, 新段)；定点替换
CARD_PATCHES = {
    "林冲": {
        "append": {
            "ooc_redline": ("；", "不可写其当众表态赞成招安、替招安张目或劝人受招安（议及招安，他只有瞪眼沉默）"),
            "social_mode": ("；", "唯独议及招安，他连那一句也不发——菊花之会上武松、李逵、鲁智深相继出声反对，他在座终席不发一言；对高俅的恨只在独处、酒后与动手时才露真章"),
        },
        "insert_after": {
            "life_timeline": ("石碣排名天罡第六位天雄星", "菊花之会众头领议招安，武松、李逵、鲁智深相继出声反对，他在座终席不发一言"),
        },
    },
    "鲁智深": {
        "append": {
            "ooc_redline": ("；", "不得虚构其赞成招安、盼招安封官或劝人受招安——菊花会上他当席直言「招安不济事」，只图山中快活自在"),
            "social_mode": ("；", "议及招安便当席直斥、不耐烦听封官许愿，只图山中快活自在"),
            "dislike_hate": ("、", "招安二字反复出口、封官许愿的空话"),
            "typical_lines": ("；", "招安不济事，便拜辞了，明日一个个各去寻趁罢。"),
        },
        "insert_after": {
            "life_timeline": ("为救林冲得罪高太尉而落草", "梁山大聚义菊花之会上，宋江力主招安，他当席直言「招安不济事」，斥满朝文武多是奸邪"),
        },
        "replace": {
            "foil_pairs": ("与宋江隐忍求全互为对照，一争这口气、一求成局",
                           "与宋江隐忍求全互为对照，一争这口气、一求成局；招安之议上亦然——宋江力主招安，他当席以「招安不济事」顶回"),
        },
    },
}

# ------------------------------------------------------- 世界书归属定性
ATTRIBUTION = ("归属说明：本条所述招安方针是宋江的既定主张，并非梁山上下一致的意志；"
               "众头领对招安态度不一，有人力主、有人当面反对、有人终席沉默，"
               "各人立场以其本人言行为准。")
WORLDBOOK_TITLES = [
    "梁山泊聚义与招安方针",        # faction/95 集体方针总纲
    "梁山避难待招安的基本方针",    # custom/88 「招安后方尽忠报国」「兄弟不得冷了众心」
    "山寨义气与招安禁忌",          # custom/80 「专等朝廷招安」
    "梁山泊宗旨与招安诉求",        # faction/85 「全寨根本诉求是早望招安」
    "梁山泊山寨势力规则",          # faction/90 「专等招安、与国家出力」
    "梁山泊旗号与行为准则",        # faction/80 「最终目标是接受招安」
    "梁山泊盗匪势力与地方治安形势",  # geography/90 「以等待朝廷招安…为最终出路」（边缘：形势条同病）
    "梁山优待俘虏与招安主张",      # custom/60 「梁山主张归顺朝廷」（边缘：含立场规则）
]


def atomic_write(path, text):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_data():
    raw = open(DATA_PATH, encoding="utf-8").read()
    i1 = raw.index(RUN_MARK)
    i2 = raw.index(CARD_MARK)
    header = raw[:i1]
    run = json.loads(raw[i1 + len(RUN_MARK):i2].rstrip().rstrip(";"))
    cards = json.loads(raw[i2 + len(CARD_MARK):].rstrip().rstrip(";"))
    return header, run, cards


def dump_data(header, run, cards):
    out = (header
           + RUN_MARK + json.dumps(run, ensure_ascii=False, separators=(",", ":")) + ";\n"
           + CARD_MARK + json.dumps(cards, ensure_ascii=False, separators=(",", ":")) + ";\n")
    return out


def sync_md(md, field, new_value):
    """把 md 中该字段的行改写为新值，保留原行的前缀格式（`- \\`f\\`：` 或 `- f: `）。
    改写前断言行内旧值与 fields 旧值一致，不一致即报错停机，防写坏。"""
    pat = re.compile(r"^(- `?" + re.escape(field) + r"`?(?:：|:) ?)(.*)$", re.M)
    m = pat.search(md)
    assert m, ("md 中找不到字段行", field)
    return pat.sub(lambda mm: mm.group(1) + new_value, md, count=1), m.group(2)


def patch_card(card):
    """对单卡执行 CARD_PATCHES，返回变更字段清单 [(field, old, new), ...]。"""
    name = card["name"]
    spec = CARD_PATCHES[name]
    fields = card["fields"]
    changes = []
    for field, (sep, text) in spec.get("append", {}).items():
        old = fields.get(field, "")
        if text in old:
            continue
        new = (old + sep + text) if old else text
        fields[field] = new
        changes.append((field, old, new))
    for field, (anchor, seg) in spec.get("insert_after", {}).items():
        old = fields.get(field, "")
        if seg in old:
            continue
        assert anchor in old, (name, field, "锚点段缺失")
        new = old.replace(anchor, anchor + "；" + seg, 1)
        fields[field] = new
        changes.append((field, old, new))
    for field, (old_seg, new_seg) in spec.get("replace", {}).items():
        old = fields.get(field, "")
        if new_seg in old:
            continue
        assert old_seg in old, (name, field, "待替换段缺失")
        new = old.replace(old_seg, new_seg, 1)
        fields[field] = new
        changes.append((field, old, new))
    return changes


def main():
    header, run, cards = load_data()
    byname = {c["name"]: c for c in cards}
    profiles = {p["name"]: p for p in run["profiles"]}
    wusong_before = json.dumps(byname["武松"], ensure_ascii=False, sort_keys=True)
    n_cards, n_wb = len(cards), len(run["worldbook"])

    # 1) 卡补锚 + md 同步（card.md 与 profile.md 必须逐字一致，一并改）
    report = {}
    for name in CARD_PATCHES:
        card = byname[name]
        changes = patch_card(card)
        for field, old, new in changes:
            for holder in (card, profiles[name]):
                synced, md_old = sync_md(holder["md"], field, new)
                assert md_old == old, (name, field, "md 行旧值与 fields 不一致")
                holder["md"] = synced
        report[name] = changes
        print(f"{name}: 补锚字段 {len(changes)} 个: "
              + ", ".join(f for f, _, _ in changes))

    # 2) 世界书归属（只在 rules 首位插入，不动原有规则）
    hit = []
    for e in run["worldbook"]:
        if e["title"] in WORLDBOOK_TITLES:
            if e["rules"] and e["rules"][0].startswith("归属说明："):
                hit.append(e["title"] + "(已在)")
                continue
            e["rules"] = [ATTRIBUTION] + list(e["rules"])
            hit.append(e["title"])
    missing = [t for t in WORLDBOOK_TITLES
               if not any(h.startswith(t) for h in hit)]
    assert not missing, ("世界书目标条目缺失", missing)
    print("世界书归属:", len(hit), "条:", "、".join(hit))

    # 3) 备份（只留最初未补丁版本，不覆盖）+ 原子落盘
    if not os.path.exists(BACKUP_PATH):
        os.makedirs(os.path.dirname(BACKUP_PATH), exist_ok=True)
        shutil.copyfile(DATA_PATH, BACKUP_PATH)
        print("已备份原文件 ->", BACKUP_PATH)
    atomic_write(DATA_PATH, dump_data(header, run, cards))

    # 4) 回读自检
    _, run2, cards2 = load_data()
    byname2 = {c["name"]: c for c in cards2}
    assert len(cards2) == n_cards and len(run2["worldbook"]) == n_wb, "条目数变化"
    assert json.dumps(byname2["武松"], ensure_ascii=False, sort_keys=True) == wusong_before, "武松卡被误改"
    checks = {
        "林冲": ["当众表态赞成招安", "终席不发一言"],
        "鲁智深": ["招安不济事", "封官许愿的空话"],
    }
    for name, markers in checks.items():
        blob = json.dumps(byname2[name]["fields"], ensure_ascii=False)
        for mk in markers:
            assert mk in blob, (name, "自检标记缺失", mk)
        assert byname2[name]["md"] == {p["name"]: p for p in run2["profiles"]}[name]["md"], (name, "card.md 与 profile.md 分叉")
    for e in run2["worldbook"]:
        if e["title"] in WORLDBOOK_TITLES:
            assert e["rules"][0] == ATTRIBUTION, ("归属未落", e["title"])
    print("回读自检通过：字段在、md 同步、归属在、武松卡未动、条目数不变")


if __name__ == "__main__":
    main()
