#!/usr/bin/env python3
"""P1-05a 经典导师卡同步器：唯一源目录 -> www/data/classic_tutors/index.js。

只按 manifest 顺序读 <id>.json；字段白名单投影，禁止原卡透传。
引文入包条件（生成时第一层）：verified/display/eligible_for_retrieval 均为
布尔 true、正文非空、source_id 可解析、locator 非空、来源与地区许可命中
显式清单。--check 只比较确定性输出与源摘要，不写文件。
"""
import argparse, hashlib, json, pathlib, sys

SCHEMA = "fusheng.classic_tutor/1"
# 显式地区许可清单：来源版权状态 + 引文 release_region 前缀，缺一不入包。
REGION_ALLOW = {
    "CN": {"copyright_status": {"primary_text_public_domain"}, "release_prefix": "中国"},
}
LADDER = [1, 3, 7, 16, 35]

def is_displayable_quote(q, sources, region):
    allow = REGION_ALLOW.get(region)
    if not allow:
        return False
    if q.get("verified") is not True or q.get("display") is not True \
            or q.get("eligible_for_retrieval") is not True:
        return False
    text = q.get("text")
    if not isinstance(text, str) or not text.strip():
        return False
    src = sources.get(q.get("source_id"))
    if not src:
        return False
    if not str(q.get("locator") or "").strip():
        return False
    if src.get("copyright_status") not in allow["copyright_status"]:
        return False
    if not str(q.get("release_region") or "").startswith(allow["release_prefix"]):
        return False
    return True

def project_card(card, region):
    sources = {s["id"]: s for s in card.get("sources", []) if isinstance(s, dict) and s.get("id")}
    quotes, seen_q = [], set()
    for q in card.get("quotes", []):
        qid = q.get("id")
        if qid in seen_q:
            raise ValueError(f"{card['id']}: 引文 id 重复 {qid}")
        seen_q.add(qid)
        if not is_displayable_quote(q, sources, region):
            continue
        src = sources[q["source_id"]]
        quotes.append({
            "id": qid, "text": q["text"], "source_id": q["source_id"],
            "locator": q["locator"], "attribution": q.get("attribution") or "",
            "verified": True, "display": True, "eligible_for_retrieval": True,
            "source_title": src.get("title") or "", "edition": src.get("edition") or "",
        })
    usable = {q["id"] for q in quotes}
    ledger, broken = [], 0
    for e in (card.get("knowledge_ledger") or {}).get("entries", []):
        ids = [i for i in (e.get("evidence_quote_ids") or []) if i in usable]
        broken += len(e.get("evidence_quote_ids") or []) - len(ids)
        ledger.append({
            "id": e.get("id"), "concept": e.get("concept") or "",
            "statement": e.get("statement") or "",
            "evidence_quote_ids": ids,
            "evidence_note": "" if ids else "概念索引，不作引文证据",
        })
    rc = card.get("review_cards") or {}
    intervals = rc.get("default_intervals_days") or []
    if intervals and intervals != LADDER:
        raise ValueError(f"{card['id']}: review_cards 间隔 {intervals} 与引擎 {LADDER} 不一致")
    for c in rc.get("cards", []):
        if c.get("interval_days") and c["interval_days"] != LADDER:
            raise ValueError(f"{card['id']}: 复习卡 {c.get('id')} 间隔不一致")
    ident = card.get("identity") or {}
    domain = card.get("domain") or {}
    voice = card.get("voice") or {}
    teaching = card.get("teaching") or {}
    view = {
        "id": card["id"],
        "name": ident.get("name") or "",
        "subject": (domain.get("primary") or [""])[0],
        "sourceLabel": "经典导师 · 教学模拟",
        "era": ident.get("era") or "",
        "one_line": ident.get("one_line") or "",
        "disclaimer": card.get("disclaimer") or "",
        "domain": {
            "primary": domain.get("primary") or [],
            "not_expert_in": domain.get("not_expert_in") or [],
            "lens": card.get("lens") or {},
        },
        "voice": {
            "register": voice.get("register") or "",
            "rhythm": voice.get("rhythm") or "",
            "rhetoric": voice.get("rhetoric") or [],
            "ooc_redline": voice.get("ooc_redline") or [],
        },
        "teaching": {
            "default_mode": teaching.get("default_mode") or "",
            "do_not": teaching.get("do_not") or [],
        },
        "boundary": {
            "knowledge_cutoff": (card.get("boundary") or {}).get("knowledge_cutoff"),
            "cannot_know": (card.get("boundary") or {}).get("cannot_know") or [],
            "unknown_response": (card.get("boundary") or {}).get("unknown_response") or "",
        },
        "knowledge_pack": {
            "quotes": quotes,
            "ledger": ledger,
            "broken_quote_refs": broken,
            "teachable_scope": [
                {"topic": t.get("topic") or "", "depth": t.get("depth") or ""}
                for t in (card.get("teachable_scope") or []) if isinstance(t, dict)
            ],
            "citation_policy": {
                "exact_match_required": True, "require_verified": True,
                "no_result": (card.get("citation_policy") or {}).get("no_result") or "无可核引文时明说，不编造原话。",
            },
        },
        "review_intervals_days": LADDER,
    }
    if not view["name"] or not view["subject"]:
        raise ValueError(f"{card['id']}: 必需字段缺失 name/subject")
    return view

def build(src_dir, region):
    src = pathlib.Path(src_dir)
    manifest = json.loads((src / "manifest.json").read_text(encoding="utf-8"))
    cards_meta = manifest.get("cards") or []
    ids = [c.get("id") for c in cards_meta]
    if len(ids) != len(set(ids)):
        raise ValueError("manifest id 重复")
    meta, payloads, digest = [], {}, hashlib.sha256()
    total_quotes = 0
    for cid in ids:
        if not cid or "/" in cid or "\\" in cid or ".." in cid:
            raise ValueError(f"非法卡 id: {cid!r}")
        raw = (src / f"{cid}.json").read_bytes()
        digest.update(raw)
        card = json.loads(raw.decode("utf-8"))
        if card.get("schema") != SCHEMA:
            raise ValueError(f"{cid}: 未知 schema {card.get('schema')!r}")
        if card.get("id") != cid:
            raise ValueError(f"{cid}: 卡内外 id 不同")
        view = project_card(card, region)
        total_quotes += len(view["knowledge_pack"]["quotes"])
        meta.append({
            "id": cid, "name": view["name"], "subject": view["subject"],
            "sourceLabel": view["sourceLabel"], "era": view["era"],
            "quoteCount": len(view["knowledge_pack"]["quotes"]),
            "citationAvailable": len(view["knowledge_pack"]["quotes"]) > 0,
        })
        payloads[cid] = json.dumps(view, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    header = ("/* P1-05 经典导师卡随包数据（tools/sync_classic_tutors.py 生成，勿手改）。\n"
              f" * region={region} cards={len(meta)} quotes={total_quotes} "
              f"src_sha256={digest.hexdigest()[:16]} */\n")
    body = "window.__CLASSIC_TUTORS__=" + json.dumps(
        {"region": region, "meta": meta, "cards": payloads},
        ensure_ascii=False, separators=(",", ":"), sort_keys=True) + ";\n"
    return header + body, {"cards": len(meta), "quotes": total_quotes}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--region", default="CN")
    ap.add_argument("--out", default="www/data/classic_tutors/index.js")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    text, summary = build(args.src, args.region)
    out = pathlib.Path(args.out)
    if args.check:
        cur = out.read_text(encoding="utf-8") if out.exists() else ""
        if cur != text:
            print("check FAIL: 产物与源不一致，请重跑同步器", file=sys.stderr)
            return 1
        print(f"check ok: {summary}")
        return 0
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    print(f"wrote {out} {len(text.encode('utf-8'))} bytes {summary}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
