#!/usr/bin/env python3
"""从 novel-distill 各书 plot 产物生成 App 用的角色原著剧情大纲（多 run 合并版）.

输入: ~/workspace/novel-distill/runs/<run_id>/plot/sections.json
      角色名单: App 侧 www/data/rp_cards_<run_id>.json 的卡名全量（不再手写名单）
      书名: App 侧 www/data/<run_id>.json 的 novel 字段
输出: ~/workspace/github/fusheng-novel-reader/www/data/char_plots.js
      (window.CHAR_PLOTS = {runId: {人物名: 大纲文本, ...}, ...})
按 runId 分层是必须的: 不同书里有同名角色时, App 只按名字取会串味泄露别的书的剧情。
sections.json 更新后重新跑本脚本即可刷新（四本一起再生）.
旧版只生成红楼一本（名单手写、OUT 指老仓库）, 导致其余三本魂穿页无预设锚点、
单聊缺剧情脉络注入, 本版改为四本合并生成。
零命中回落: sections.json 是粗粒度分段(如旧梦全书仅 3 段), 客串角色(如昆子)
可能在分段摘要里被略写; 此时回落到 plot/chunk_summaries.json, 取 characters
含该名的逐块事件做锚点。别名不是万能药——昆子在原著与管线记录里只有"昆子"
一个写法(characters.json aliases 为空), 加别名对不上, 只能靠粒度回落。
"""
import json, os

REPO = os.path.expanduser("~/workspace/github/fusheng-novel-reader")
RUNS_DIR = os.path.expanduser("~/workspace/novel-distill/runs")
DATA = os.path.join(REPO, "www", "data")
OUT = os.path.join(DATA, "char_plots.js")

RUN_IDS = ["honglou_full", "shuihu_full", "qinganlu", "jiumeng"]

# 摘要里常用简称, 补全匹配(全名优先, 简称只补漏)。沿用旧口径只作用于红楼;
# 其他书只用全名匹配, 全名零命中的角色会在生成输出里点名列出。
ALIASES = {
    "honglou_full": {"贾宝玉": ["宝玉"], "林黛玉": ["黛玉"], "薛宝钗": ["宝钗"],
                     "王熙凤": ["凤姐"], "刘姥姥": ["姥姥"]},
}

def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)

def char_names(run_id):
    cards = load_json(os.path.join(DATA, "rp_cards_%s.json" % run_id))
    return [c["name"] for c in cards]

def book_title(run_id):
    meta = load_json(os.path.join(DATA, "%s.json" % run_id))
    return meta.get("novel") or run_id

def chunk_events(run_id, name):
    """零命中回落: 从逐块事件摘要里找 characters 含该名的事件.

    形状容错: 各书 chunk_summaries.json 结构不完全一致(水浒有字符串条目),
    只认 dict 条目 + list 型 characters, 其余跳过。
    返回 [(chunk_title, event_text), ...], 按 chunk 顺序去重。
    """
    path = os.path.join(RUNS_DIR, run_id, "plot", "chunk_summaries.json")
    try:
        cs = load_json(path)
    except (OSError, ValueError):
        return []
    items = cs if isinstance(cs, list) else cs.get("chunks", [])
    out, seen = [], set()
    for it in items:
        if not isinstance(it, dict):
            continue
        for e in it.get("events") or []:
            if not isinstance(e, dict):
                continue
            if name in (e.get("characters") or []):
                ev = e.get("event") or ""
                key = (it.get("chunk_id") or "", ev)
                if ev and key not in seen:
                    seen.add(key)
                    out.append((it.get("title") or it.get("chunk_id") or "", ev))
    return out

def build_run(run_id):
    secs = load_json(os.path.join(RUNS_DIR, run_id, "plot", "sections.json"))
    title = book_title(run_id)
    aliases = ALIASES.get(run_id, {})
    plots, zero = {}, []
    for name in char_names(run_id):
        keys = [name] + aliases.get(name, [])
        hits = [s for s in secs if any(k in s["title"] or k in s["summary"] for k in keys)]
        lines = []
        for s in hits:
            ev = "；".join(s.get("key_events") or [])
            if not ev:
                ev = s["summary"][:80]
            lines.append(f"· {s['title']}：{ev}")
        if not hits:
            # 粗分段略写了客串角色: 回落到逐块事件摘要, 仍无才算真零命中。
            for ctitle, ev in chunk_events(run_id, name):
                lines.append(f"· {ctitle}：{ev}")
        body = "\n".join(lines) if lines else "（暂无该角色的原著剧情记录）"
        if len(body) > 1400:  # prompt 注入预算: 截断并标注, 统一截断, 等 arcs.json 后换单人物弧光
            body = body[:1400] + "\n……（后略，全文见蒸馏产物）"
        if not lines:
            zero.append(name)
        plots[name] = (
            f"【{name} · 原著剧情脉络】\n"
            f"以下为《{title}》原著中与{name}相关的剧情脉络，由蒸馏管线从全书抽取，读者可自行编辑。\n"
            + body
        )
    return plots, zero

def main():
    all_plots, report = {}, {}
    for run_id in RUN_IDS:
        plots, zero = build_run(run_id)
        all_plots[run_id] = plots
        report[run_id] = (len(plots), zero)
    srcs = ", ".join("runs/%s/plot/sections.json" % r for r in RUN_IDS)
    js = "// 自动生成: tools/gen_char_plots.py, 数据源 %s\n" % srcs
    js += "window.CHAR_PLOTS = " + json.dumps(all_plots, ensure_ascii=False, indent=1).replace("</", "<\\/") + ";\n"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(js)
    for run_id in RUN_IDS:
        n, zero = report[run_id]
        print(f"[{run_id}] 角色 {n} 个; 全名零命中: {zero if zero else '无'}")
        for name in all_plots[run_id]:
            print(f"  {name}: {len(all_plots[run_id][name])}字")
    print("total bytes:", os.path.getsize(OUT))
    print("wrote", OUT)

if __name__ == "__main__":
    main()
