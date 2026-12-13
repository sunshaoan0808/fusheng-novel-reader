#!/usr/bin/env python3
"""PF-3 立绘/头像重压（2026-12-13）

口径（保守，只降冗余不降观感）：
- 立绘 www/data/charimg/**: 最长边 ≤1280（手机 360~430 宽 ×DPR3 也够 retina 2x 的 1280），
  JPEG quality 86、optimize、progressive。PNG（RGB 无 alpha）转 JPEG q86 并改引用
  （RGBA 有透明的一律保持 PNG 原样，避免透明区变黑）。
- 头像 www/data/avatars/**: 最长边 ≤320（展示位 22–32px，320 足够 4x），JPEG q84。

用法：
  python3 tools/recompress_images.py --dry     # 只报体积，不写
  python3 tools/recompress_images.py           # 执行重压（幂等：已达标且体积更小的跳过）
  python3 tools/recompress_images.py --report out.json
输出：每类 张数/前后体积；PNG→JPG 时打印需要改引用的旧路径。
"""
import argparse
import glob
import json
import os
import re
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("需要 Pillow: pip3 install --break-system-packages pillow")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, "www")

LIMITS = {
    "charimg": {"max_edge": 1280, "quality": 86, "dirs": ["data/charimg"]},
    "avatars": {"max_edge": 320, "quality": 84, "dirs": ["data/avatars"]},
}
RASTER = (".jpg", ".jpeg", ".png", ".webp")


def files_under(rel):
    out = []
    for d in LIMITS[rel]["dirs"]:
        base = os.path.join(WWW, d)
        for f in glob.glob(os.path.join(base, "**", "*"), recursive=True):
            if f.lower().endswith(RASTER):
                out.append(f)
    return sorted(out)


def target_size(w, h, max_edge):
    m = max(w, h)
    if m <= max_edge:
        return w, h
    k = max_edge / float(m)
    return max(1, round(w * k)), max(1, round(h * k))


def encode_jpeg(im, quality, progressive=True):
    from io import BytesIO
    buf = BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=quality, optimize=True, progressive=progressive)
    return buf.getvalue()


def has_alpha(im):
    return im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)


def run(dry=False, report=None):
    stat = {}
    renames = []
    for kind, cfg in LIMITS.items():
        rows = []
        for f in files_under(kind):
            before = os.path.getsize(f)
            im = Image.open(f)
            if has_alpha(im):
                rows.append({"path": os.path.relpath(f, WWW), "before": before, "after": before, "skip": "alpha"})
                continue
            w, h = im.size
            nw, nh = target_size(w, h, cfg["max_edge"])
            rs = im if (nw, nh) == (w, h) else im.resize((nw, nh), Image.LANCZOS)
            data = encode_jpeg(rs, cfg["quality"])
            ext = os.path.splitext(f)[1].lower()
            if ext == ".png":
                # PNG(RGB) -> JPEG 内容，文件名改 .jpg（引用由本脚本打印，施工方同步）
                newf = os.path.splitext(f)[0] + ".jpg"
                if not dry:
                    with open(newf, "wb") as fh:
                        fh.write(data)
                    os.remove(f)
                renames.append((os.path.relpath(f, WWW), os.path.relpath(newf, WWW)))
                rows.append({"path": os.path.relpath(newf, WWW), "before": before, "after": len(data),
                             "from": os.path.relpath(f, WWW), "size": [nw, nh]})
            else:
                if len(data) < before:
                    if not dry:
                        with open(f, "wb") as fh:
                            fh.write(data)
                    rows.append({"path": os.path.relpath(f, WWW), "before": before, "after": len(data), "size": [nw, nh]})
                else:
                    rows.append({"path": os.path.relpath(f, WWW), "before": before, "after": before, "skip": "bigger"})
        tot_b = sum(r["before"] for r in rows)
        tot_a = sum(r["after"] for r in rows)
        stat[kind] = {"files": len(rows), "bytesBefore": tot_b, "bytesAfter": tot_a,
                      "mbBefore": round(tot_b / 1048576.0, 2), "mbAfter": round(tot_a / 1048576.0, 2),
                      "rows": rows}
        print(f"{kind}: {len(rows)} 张 {tot_b/1048576.0:.2f}MB -> {tot_a/1048576.0:.2f}MB" + (" (dry)" if dry else ""))
    if renames:
        print("PNG->JPG 需同步引用：")
        for a, b in renames:
            print(f"  {a} -> {b}")
    if report:
        with open(report, "w", encoding="utf-8") as fh:
            json.dump(stat, fh, ensure_ascii=False, indent=1)
        print("written: " + report)
    return stat


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--report")
    a = ap.parse_args()
    run(a.dry, a.report)
