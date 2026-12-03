#!/usr/bin/env python3
"""把四本原著按章切分，生成 App 懒加载数据 www/data/original_<runId>.js 与索引。
章回识别：第X回/第X章 行首标题 + 序号单调递增校验（杀正文里的误报），
序号支持中文数字与阿拉伯数字。原文逐字保留，只做换行规范化。
用法：python3 tools/build_originals.py
"""
import json, re, sys
from pathlib import Path

HOME = Path.home()
SOURCES = {
    "shuihu_full":  (HOME / "workspace/shuihu-work/run/input/水浒传.txt", "utf-8", "水浒传"),
    "honglou_full": (HOME / "workspace/honglou-work/run/input/红楼梦.txt", "gb18030", "红楼梦"),
    "qinganlu":     (HOME / "workspace/novel-distill/runs/qinganlu/novel.txt", "utf-8", "清安录"),
    "jiumeng":      (HOME / "workspace/user/files/_sxsy.org_______1-16______3___________________1__0_xfe6.txt", "utf-8", "旧梦怪诞"),
}
OUT_DIR = Path(__file__).resolve().parent.parent / "www" / "data"

CN = {"零":0,"一":1,"二":2,"两":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9}
def cn2int(s):
    if s.isdigit(): return int(s)
    total, cur = 0, 0
    for ch in s:
        if ch in CN: cur = CN[ch]
        elif ch == "十": total += (cur or 1) * 10; cur = 0
        elif ch == "百": total += (cur or 1) * 100; cur = 0
        elif ch == "千": total += (cur or 1) * 1000; cur = 0
        else: return None
    return total + cur

HEAD = re.compile(r"^第([0-9一二三四五六七八九十百千零两]+)([回章卷节])\s*(.{0,30})$")

def split_chapters(text):
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    marks = []  # (line_idx, num, title)
    expect = 1
    vol_mark = -10  # 最近一行「第X卷」标记的位置（分卷重编的凭据）
    VOLRE = re.compile(r"^【?第[0-9一二三四五六七八九十]+卷")
    for i, ln in enumerate(lines):
        s = ln.strip()
        if len(s) <= 42 and VOLRE.match(s): vol_mark = i
        if len(s) > 42: continue
        m = HEAD.match(s)
        if not m: continue
        if m.group(2) == "卷": continue  # 卷标题本身不算章
        num = cn2int(m.group(1))
        if num is None: continue
        # 序号校验：等于期望值，或跳 1（楔子后从一回起等）也收；回退/重复视为正文误报。
        # 例外：分卷重编（《旧梦怪诞》第二卷章节号从一重起）——小序号（<=3）且
        # 近 6 行内刚出现过「第X卷」标记时，按新卷重启收下。红楼正文里的行首
        # 「第X回」提及没有卷标记，不会误触发。
        if num <= 3 and expect > 5 and i - vol_mark <= 6:
            expect = num + 1
        elif num < expect or num > expect + 1: continue
        else: expect = num + 1
        marks.append((i, num, s))
    chapters = []
    if not marks:
        # 无章回结构：按 12000 字切节兜底
        body = text.strip()
        for k in range(0, len(body), 12000):
            chapters.append({"t": f"第{len(chapters)+1}节", "x": body[k:k+12000]})
        return chapters
    pre = "\n".join(lines[:marks[0][0]]).strip()
    if len(pre) > 200: chapters.append({"t": "楔子", "x": pre})
    for j, (li, num, title) in enumerate(marks):
        end = marks[j+1][0] if j + 1 < len(marks) else len(lines)
        body = "\n".join(lines[li+1:end]).strip()
        chapters.append({"t": title, "x": body})
    return chapters

def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    index = []
    for run_id, (path, enc, title) in SOURCES.items():
        raw = path.read_bytes().decode(enc)
        chapters = split_chapters(raw)
        total = sum(len(c["x"]) for c in chapters)
        data = {"title": title, "chapters": chapters}
        js = ("window.__ORIGINALS__ = window.__ORIGINALS__ || {};\n"
              f"window.__ORIGINALS__[{json.dumps(run_id)}] = "
              + json.dumps(data, ensure_ascii=False).replace("</", "<\\/") + ";\n")
        out = OUT_DIR / f"original_{run_id}.js"
        out.write_text(js, encoding="utf-8")
        index.append({"runId": run_id, "title": title, "chapters": len(chapters), "chars": total})
        print(f"{run_id}: {len(chapters)} 章, 正文 {total} 字, 文件 {out.stat().st_size/1e6:.2f} MB")
    idx_js = "window.__ORIGINALS_INDEX__ = " + json.dumps(index, ensure_ascii=False) + ";\n"
    (OUT_DIR / "originals_index.js").write_text(idx_js, encoding="utf-8")
    print("index:", index)

if __name__ == "__main__":
    sys.exit(main())
