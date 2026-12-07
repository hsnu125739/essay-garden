"""
隨筆花園：PNG 轉 WebP / 圖標縮放小工具（內建專案圖片尺寸規範、LANCZOS 縮放與透明溢漏檢查）。

常用方式：
  1. 一鍵同步（自動套用專案尺寸、一對多衍生與 PNG/WebP 格式規範；預設輸出至 tmp/png_to_webp/）：
     python tools/png_to_webp.py --sync --dry-run
     python tools/png_to_webp.py --sync
     python tools/png_to_webp.py --sync --overwrite
  2. 轉換指定檔案或資料夾（未指定 --type / -w / -h 時，assets_png/ 內檔案會自動套用對應規範）：
     python tools/png_to_webp.py assets_png/icons/favicon.png
     python tools/png_to_webp.py assets_png/islands/flowerbed_5x5.png --overwrite
  3. 以 -w / -h 指定精準尺寸或 <= / >= 範圍（含 < > 符號時在終端機請加引號）：
     python tools/png_to_webp.py input.png -w 160
     python tools/png_to_webp.py input.png -w "<160" -h "<100"
     python tools/png_to_webp.py input.png -w ">200" -h "<400"
  4. 強制套用特定 --type 規範或查看規範表：
     python tools/png_to_webp.py --list-types
     python tools/png_to_webp.py input.png --type icon192
"""

import argparse
import math
import os
import re
import sys
from PIL import Image

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PNG_ROOT = os.path.join(ROOT_DIR, "assets_png")
WEBP_ROOT = os.path.join(ROOT_DIR, "assets")
SAFE_OUT_ROOT = os.path.join(ROOT_DIR, "tmp", "png_to_webp")

DEFAULT_QUALITY = 90
DEFAULT_METHOD = 6

# 專案圖片尺寸與格式規範：
# - exact=True  ：以 Image.Resampling.LANCZOS 縮放至指定 (W, H)
# - exact=False ：以 Image.Resampling.LANCZOS 維持原長寬比縮小至 <= (W, H)
TYPE_SPECS = {
    # Icon / 圖示類
    "icon32":   {"size": (32, 32),   "exact": True,  "fmt": "PNG",  "quality": 92, "note": "瀏覽器分頁小圖示 (favicon-32.png)"},
    "icon48":   {"size": (48, 48),   "exact": True,  "fmt": "PNG",  "quality": 92, "note": "捷徑 / 高 DPI 小圖示 (favicon-48.png)"},
    "leaf":     {"size": (128, 128), "exact": True,  "fmt": "WEBP", "quality": 92, "note": "UI 葉筆裝飾圖示 (leaf-pen.webp)"},
    "apple180": {"size": (180, 180), "exact": True,  "fmt": "PNG",  "quality": 92, "note": "iOS 主畫面圖示，維持 PNG (apple-touch-icon.png)"},
    "icon192":  {"size": (192, 192), "exact": True,  "fmt": "WEBP", "quality": 92, "note": "PWA 192px / Favicon (favicon.webp, icon-192.webp)"},
    "icon512":  {"size": (512, 512), "exact": True,  "fmt": "WEBP", "quality": 92, "note": "PWA 512px 啟動圖示 (icon-512.webp)"},
    "nav":      {"size": (160, 160), "exact": True,  "fmt": "WEBP", "quality": 92, "note": "島嶼下方選單圖示 (assets/nav/*/*.webp)"},
    # 島嶼底圖與前景類（對應 assets/islands 實圖尺寸）
    "island5":  {"size": (430, 420), "exact": True,  "fmt": "WEBP", "quality": 90, "note": "5x5 島嶼底圖（舞台顯示 420x410）"},
    "island6":  {"size": (516, 473), "exact": True,  "fmt": "WEBP", "quality": 90, "note": "6x6 島嶼底圖（舞台顯示 504x462）"},
    "island7":  {"size": (602, 536), "exact": True,  "fmt": "WEBP", "quality": 90, "note": "7x7 島嶼底圖（舞台顯示 588x524）"},
    "island8":  {"size": (688, 598), "exact": True,  "fmt": "WEBP", "quality": 90, "note": "8x8 島嶼底圖（舞台顯示 672x584）"},
    "island9":  {"size": (774, 660), "exact": True,  "fmt": "WEBP", "quality": 90, "note": "9x9 島嶼底圖（舞台顯示 756x645；高解析 2x 為 1548x1320）"},
    "overlay":  {"size": None,       "exact": False, "fmt": "WEBP", "quality": 90, "note": "島嶼前景遮罩（依實際裁切框維持原尺寸）"},
    # 卡片 / 裝飾品 / 植物建議規範
    "card":          {"size": (455, 575), "exact": False, "fmt": "WEBP", "quality": 90, "note": "隨筆手帳便條紙卡（實圖 454x573 / 455x575，不超過此上限）"},
    "decor":         {"size": (500, 600), "exact": False, "fmt": "WEBP", "quality": 90, "note": "裝飾品素材（維持原比例等比上限縮放）"},
    "plant1":        {"size": (225, 210), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物 Lv1 / Lv1_wilt / Lv1_dead（等比上限縮放）"},
    "plant2":        {"size": (255, 235), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物 Lv2 / Lv2_wilt / Lv2_dead（等比上限縮放）"},
    "plant3":        {"size": (265, 250), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物 Lv3 / Lv3_wilt / Lv3_dead（等比上限縮放）"},
    "plant4":        {"size": (265, 265), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物 Lv4 / Lv4_wilt / Lv4_dead（等比上限縮放）"},
    "plant5":        {"size": (240, 300), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物 Lv5 成株（等比上限縮放）"},
    "plant_perfect": {"size": (280, 380), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物 perfect 完美型態（等比上限縮放）"},
    "plant":         {"size": (280, 380), "exact": False, "fmt": "WEBP", "quality": 90, "note": "植物通用上限（未分階段時使用，等同 plant_perfect）"},
}

# icons/ 檔名對照衍生規則：(相對路徑檔名 -> [(目標檔名, spec_name), ...])
ICON_FILE_RULES = {
    "favicon.png": [
        ("favicon.webp", "icon192"),
        ("favicon-48.png", "icon48"),
        ("favicon-32.png", "icon32"),
    ],
    "apple-touch-icon.png": [("apple-touch-icon.png", "apple180")],
    "icon-192.png": [("icon-192.webp", "icon192")],
    "icon-512.png": [("icon-512.webp", "icon512")],
    "leaf-pen.png": [("leaf-pen.webp", "leaf")],
}


def display_path(path):
    try:
        rel = os.path.relpath(path, ROOT_DIR)
        return path if rel.startswith("..") else rel
    except ValueError:
        return path


def under_dir(path, base_dir):
    try:
        rel = os.path.relpath(os.path.abspath(path), os.path.abspath(base_dir))
        return not rel.startswith("..") and not os.path.isabs(rel)
    except ValueError:
        return False


def is_project_asset_path(path):
    return under_dir(path, WEBP_ROOT) or under_dir(path, PNG_ROOT)


def parse_dim_constraint(spec):
    """解析寬或高條件字串為 (op, value)，支援 '160' (eq)、'<160'/'<=160' (le)、'>160'/'>=160' (ge)。"""
    if spec is None:
        return None
    s = str(spec).strip()
    m = re.match(r"^(<=|>=|<|>)?\s*(\d+)$", s)
    if not m:
        raise ValueError(f"無效的尺寸條件 '{spec}'，請使用正整數或加上 < / >，例如 160、\"<160\"、\">100\"")
    raw_op, val_str = m.group(1), m.group(2)
    val = int(val_str)
    if val <= 0:
        raise ValueError(f"尺寸數值必須大於 0：{spec}")
    op = "le" if raw_op in ("<", "<=") else ("ge" if raw_op in (">", ">=") else "eq")
    return (op, val)


def format_dim_rule(rule):
    if not rule:
        return "-"
    op, val = rule
    prefix = "<=" if op == "le" else (">=" if op == "ge" else "")
    return f"{prefix}{val}"


def spec_to_dim_rules(spec):
    if not spec or spec["size"] is None:
        return (None, None)
    w, h = spec["size"]
    op = "eq" if spec["exact"] else "le"
    return ((op, w), (op, h))


def check_constraint(val, rule):
    if not rule:
        return True
    op, target = rule
    if op == "eq":
        return val == target
    if op == "le":
        return val <= target
    return val >= target


def compute_target_size(iw, ih, w_rule, h_rule):
    """依寬度與高度條件計算輸出尺寸 (nw, nh)；若含有不等式或單邊指定則以原長寬比計算。"""
    if not w_rule and not h_rule:
        return (iw, ih)
    if w_rule and h_rule and w_rule[0] == "eq" and h_rule[0] == "eq":
        return (w_rule[1], h_rule[1])

    if w_rule and w_rule[0] == "eq":
        nw = w_rule[1]
        nh = max(1, int(round(ih * (nw / iw))))
        if not check_constraint(nh, h_rule):
            raise ValueError(f"原圖 {iw}x{ih} 固定寬度 {nw} 後高度為 {nh}，無法滿足高度條件 {format_dim_rule(h_rule)}")
        return (nw, nh)
    if h_rule and h_rule[0] == "eq":
        nh = h_rule[1]
        nw = max(1, int(round(iw * (nh / ih))))
        if not check_constraint(nw, w_rule):
            raise ValueError(f"原圖 {iw}x{ih} 固定高度 {nh} 後寬度為 {nw}，無法滿足寬度條件 {format_dim_rule(w_rule)}")
        return (nw, nh)

    min_scale = 0.0
    max_scale = float("inf")
    for orig, rule in ((iw, w_rule), (ih, h_rule)):
        if not rule:
            continue
        op, target = rule
        if op == "le":
            max_scale = min(max_scale, target / orig)
        elif op == "ge":
            min_scale = max(min_scale, target / orig)

    if min_scale > max_scale + 1e-9:
        raise ValueError(
            f"原圖 {iw}x{ih} 依比例無法同時滿足寬 {format_dim_rule(w_rule)} 與高 {format_dim_rule(h_rule)}"
        )

    scale = min(max(1.0, min_scale), max_scale)
    if abs(scale - 1.0) < 1e-12:
        return (iw, ih)

    nw = max(1, int(round(iw * scale)))
    nh = max(1, int(round(ih * scale)))
    if w_rule and w_rule[0] == "le" and nw > w_rule[1]:
        nw = w_rule[1]
        nh = max(1, int(math.floor(ih * (nw / iw))))
    if h_rule and h_rule[0] == "le" and nh > h_rule[1]:
        nh = h_rule[1]
        nw = max(1, int(math.floor(iw * (nh / ih))))
    if w_rule and w_rule[0] == "ge" and nw < w_rule[1]:
        nw = w_rule[1]
        nh = max(1, int(math.ceil(ih * (nw / iw))))
    if h_rule and h_rule[0] == "ge" and nh < h_rule[1]:
        nh = h_rule[1]
        nw = max(1, int(math.ceil(iw * (nh / ih))))

    if not (check_constraint(nw, w_rule) and check_constraint(nh, h_rule)):
        raise ValueError(
            f"原圖 {iw}x{ih} 等比縮放後 {nw}x{nh} 無法同時滿足寬 {format_dim_rule(w_rule)} 與高 {format_dim_rule(h_rule)}"
        )
    return (nw, nh)


def print_type_specs():
    print("專案圖片尺寸與格式規範（縮放皆採用 Image.Resampling.LANCZOS）：")
    for name, spec in TYPE_SPECS.items():
        if spec["size"] is None:
            dim_str = "原尺寸"
        else:
            w, h = spec["size"]
            mode = "固定" if spec["exact"] else "上限"
            dim_str = f"{w}x{h}({mode})"
        print(f"  {name:<14} {dim_str:<16} {spec['fmt']:<4} q={spec['quality']}  {spec['note']}")
    print("  [icons/ 自動一對多規則] favicon.png -> favicon.webp(192) + favicon-48.png(48) + favicon-32.png(32); apple-touch-icon.png 維持 PNG")
    print("  [非現有 type 預設規則] assets/ 無同名檔 -> 原尺寸 WEBP q=90；有同名檔 -> 依同名檔寬度等比縮放 WEBP q=90")


def infer_jobs_for_asset(src_path):
    """依 assets_png/ 下的相對路徑，推斷其專案規範與所有目標輸出檔。回傳 [(rel_dst, spec_name), ...] 或 None。"""
    abs_src = os.path.abspath(src_path)
    if not under_dir(abs_src, PNG_ROOT):
        return None
    rel = os.path.relpath(abs_src, PNG_ROOT).replace("\\", "/")
    parts = rel.split("/")
    top = parts[0]
    fname = parts[-1]
    stem = os.path.splitext(rel)[0]

    if top == "icons":
        if fname in ICON_FILE_RULES:
            return [(f"icons/{out_name}", spec_name) for out_name, spec_name in ICON_FILE_RULES[fname]]
        return None
    if top == "islands":
        if len(parts) >= 2 and parts[1] == "overlays":
            return [(f"{stem}.webp", "overlay")]
        m = re.search(r"_([5-9])x\1\.png$", fname, re.IGNORECASE)
        if m:
            return [(f"{stem}.webp", f"island{m.group(1)}")]
        return None
    if top in ("plant", "plants"):
        stage = parts[1] if len(parts) >= 2 else ""
        m = re.match(r"^Lv([1-5])(?:_(?:wilt|dead))?$", stage, re.IGNORECASE)
        if m:
            spec_name = f"plant{m.group(1)}"
        elif stage.lower() == "perfect":
            spec_name = "plant_perfect"
        else:
            spec_name = "plant"
        return [(f"{stem}.webp", spec_name)]
    if top in ("card", "decor", "nav"):
        return [(f"{stem}.webp", top)]
    return None


def find_matching_asset(src_path):
    """在 assets/ 內尋找對應相對路徑或同名主幹的既有圖片檔，回傳路徑或 None。"""
    if not os.path.isdir(WEBP_ROOT):
        return None
    abs_src = os.path.abspath(src_path)
    stem = os.path.splitext(os.path.basename(abs_src))[0].lower()
    if under_dir(abs_src, PNG_ROOT):
        rel_stem = os.path.splitext(os.path.relpath(abs_src, PNG_ROOT))[0]
        for ext in (".webp", ".png"):
            cand = os.path.join(WEBP_ROOT, rel_stem + ext)
            if os.path.isfile(cand):
                return cand
    for root, _, names in os.walk(WEBP_ROOT):
        for name in sorted(names):
            base, ext = os.path.splitext(name)
            if base.lower() == stem and ext.lower() in (".webp", ".png", ".jpg", ".jpeg"):
                return os.path.join(root, name)
    return None


def resolve_custom_output(src_path, out_arg=None, multi=False, fmt="WEBP", overwrite=False, matched_asset=None):
    abs_src = os.path.abspath(src_path)
    stem = os.path.splitext(os.path.basename(abs_src))[0]
    ext = ".png" if fmt == "PNG" else ".webp"
    if out_arg:
        abs_out = os.path.abspath(out_arg)
        dst = os.path.join(abs_out, f"{stem}{ext}") if (multi or os.path.isdir(abs_out) or out_arg.endswith(("/", "\\"))) else abs_out
        if not overwrite and is_project_asset_path(dst):
            raise PermissionError(f"未開啟 --overwrite，禁止寫入專案素材目錄：{display_path(dst)}")
        return dst

    out_base = WEBP_ROOT if overwrite else SAFE_OUT_ROOT
    for base in (PNG_ROOT, WEBP_ROOT):
        if under_dir(abs_src, base):
            rel = os.path.relpath(abs_src, base)
            return os.path.join(out_base, os.path.splitext(rel)[0] + ext)
    if overwrite and matched_asset:
        return os.path.splitext(matched_asset)[0] + ext
    return os.path.join(os.path.dirname(abs_src), f"{stem}{ext}")


def build_jobs_for_file(src, *, out_arg, multi, type_arg, w_rule, h_rule, quality_arg, overwrite):
    """建立單一輸入 PNG 的轉換任務清單：[(src, dst, spec_label, w_rule, h_rule, quality, fmt), ...]。"""
    has_dim_override = bool(w_rule or h_rule)
    inferred = None if (type_arg or has_dim_override) else infer_jobs_for_asset(src)
    if inferred:
        out_base = WEBP_ROOT if overwrite else SAFE_OUT_ROOT
        jobs = []
        if out_arg:
            abs_out = os.path.abspath(out_arg)
            is_dir_target = multi or len(inferred) > 1 or os.path.isdir(abs_out) or out_arg.endswith(("/", "\\"))
            if len(inferred) > 1 and not os.path.isdir(abs_out) and not out_arg.endswith(("/", "\\")) and os.path.splitext(out_arg)[1]:
                raise ValueError(f"此檔案會一對多輸出（{len(inferred)} 個檔），-o 請指定資料夾路徑：{out_arg}")
        for rel_dst, spec_name in inferred:
            spec = TYPE_SPECS[spec_name]
            q = quality_arg if quality_arg is not None else spec["quality"]
            sw, sh = spec_to_dim_rules(spec)
            label = spec_name
            if spec_name == "island9":
                with Image.open(src) as hdr_im:
                    if hdr_im.size == (1548, 1320):
                        sw, sh = (None, None)
                        label = "island9-2x"
            if out_arg:
                dst = os.path.join(abs_out, os.path.basename(rel_dst)) if is_dir_target else abs_out
                if not overwrite and is_project_asset_path(dst):
                    raise PermissionError(f"未開啟 --overwrite，禁止寫入專案素材目錄：{display_path(dst)}")
            else:
                dst = os.path.join(out_base, rel_dst.replace("/", os.sep))
            jobs.append((src, dst, label, sw, sh, q, spec["fmt"]))
        return jobs

    spec = TYPE_SPECS.get(type_arg) if type_arg else None
    matched = None
    if spec or has_dim_override:
        sw, sh = spec_to_dim_rules(spec) if spec else (None, None)
        final_w = w_rule if w_rule is not None else sw
        final_h = h_rule if h_rule is not None else sh
        quality = quality_arg if quality_arg is not None else (spec["quality"] if spec else DEFAULT_QUALITY)
        fmt = spec["fmt"] if spec else "WEBP"
        spec_label = type_arg or "custom"
    else:
        matched = find_matching_asset(src)
        quality = quality_arg if quality_arg is not None else DEFAULT_QUALITY
        fmt = "WEBP"
        if matched:
            with Image.open(matched) as ref_im:
                ref_w = ref_im.width
            final_w, final_h = (("eq", ref_w), None)
            spec_label = f"match-w{ref_w}"
        else:
            final_w, final_h = (None, None)
            spec_label = "orig"

    dst = resolve_custom_output(src, out_arg=out_arg, multi=multi, fmt=fmt, overwrite=overwrite, matched_asset=matched)
    return [(src, dst, spec_label, final_w, final_h, quality, fmt)]


def collect_inputs(paths):
    files = []
    for p in paths:
        if os.path.isdir(p):
            for root, _, names in os.walk(p):
                for name in sorted(names):
                    if name.lower().endswith(".png"):
                        files.append(os.path.join(root, name))
        elif os.path.isfile(p):
            files.append(p)
        else:
            raise FileNotFoundError(f"找不到輸入路徑：{p}")
    return files


def collect_sync_jobs(*, type_arg, w_rule, h_rule, quality_arg, overwrite):
    if not os.path.isdir(PNG_ROOT):
        return []
    jobs = []
    for root, _, names in os.walk(PNG_ROOT):
        for name in sorted(names):
            if not name.lower().endswith(".png"):
                continue
            src = os.path.join(root, name)
            file_jobs = build_jobs_for_file(
                src,
                out_arg=None,
                multi=True,
                type_arg=type_arg,
                w_rule=w_rule,
                h_rule=h_rule,
                quality_arg=quality_arg,
                overwrite=overwrite,
            )
            for job in file_jobs:
                _, dst, *_ = job
                # 比對「專案正式位置 assets/」是否缺少或需要更新
                rel_from_base = os.path.relpath(dst, WEBP_ROOT if overwrite else SAFE_OUT_ROOT)
                asset_dst = os.path.join(WEBP_ROOT, rel_from_base)
                if not os.path.exists(asset_dst) or os.path.getmtime(src) > os.path.getmtime(asset_dst):
                    jobs.append(job)
    return jobs


def convert_one(job, *, method, lossless, verify, dry_run):
    src, dst, spec_name, w_rule, h_rule, quality, fmt = job
    if dry_run:
        tag = "新增" if not os.path.exists(dst) else "更新"
        dim_info = "orig" if (not w_rule and not h_rule) else f"w:{format_dim_rule(w_rule)} h:{format_dim_rule(h_rule)}"
        print(f"[DRY-RUN][{tag}][{spec_name} {dim_info} {fmt}] {display_path(src)} -> {display_path(dst)}")
        return

    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im = Image.open(src).convert("RGBA")

    target_size = compute_target_size(im.width, im.height, w_rule, h_rule)
    if im.size != target_size:
        im = im.resize(target_size, Image.Resampling.LANCZOS)

    out_fmt = "PNG" if dst.lower().endswith(".png") or (fmt == "PNG" and not dst.lower().endswith(".webp")) else "WEBP"

    old_bytes = os.path.getsize(dst) if os.path.exists(dst) else None
    if out_fmt == "PNG":
        im.save(dst, "PNG", optimize=True)
    else:
        save_kwargs = {"method": method}
        if lossless:
            save_kwargs["lossless"] = True
        else:
            save_kwargs["quality"] = quality
        im.save(dst, "WEBP", **save_kwargs)
    new_bytes = os.path.getsize(dst)

    if verify:
        chk = Image.open(dst).convert("RGBA")
        if chk.size != im.size:
            raise RuntimeError(f"尺寸驗證失敗 {dst}: {chk.size} != {im.size}")
        ap = im.getchannel("A").tobytes()
        aw = chk.getchannel("A").tobytes()
        leak = sum(1 for a, b in zip(ap, aw) if a == 0 and b > 0)
        if leak:
            raise RuntimeError(f"透明背景溢漏 {dst}: {leak} px")

    diff_str = f"{old_bytes}B -> {new_bytes}B" if old_bytes is not None else f"{new_bytes}B"
    print(f"OK [{spec_name}] {display_path(dst)} ({im.width}x{im.height} {out_fmt}, {diff_str})")


def main():
    parser = argparse.ArgumentParser(
        add_help=False,
        description="隨筆花園 PNG 轉 WebP / 圖標縮放小工具（內建專案尺寸規範、LANCZOS 縮放）",
    )
    parser.add_argument("--help", action="help", help="顯示說明訊息並結束")
    parser.add_argument("inputs", nargs="*", help="輸入 PNG 檔案或資料夾")
    parser.add_argument("-t", "--type", choices=list(TYPE_SPECS.keys()), help="強制指定尺寸與格式規範（見 --list-types）")
    parser.add_argument("--list-types", action="store_true", help="列出所有 --type 專案尺寸與格式規範")
    parser.add_argument("-o", "--out", help="自訂輸出檔案或資料夾（未加 --overwrite 時禁止指向 assets/ 或 assets_png/）")
    parser.add_argument("--overwrite", action="store_true", help="允許覆蓋存入專案位置（assets/、assets_png/），預設為否")
    parser.add_argument("-q", "--quality", type=int, default=None, help=f"覆寫 WebP 畫質 0-100（預設 {DEFAULT_QUALITY}，或依規範）")
    parser.add_argument("-m", "--method", type=int, default=DEFAULT_METHOD, help=f"壓縮等級 0-6（預設 {DEFAULT_METHOD}）")
    parser.add_argument("--lossless", action="store_true", help="改用無損 WebP 編碼")
    parser.add_argument("-w", "--width", help="寬度條件，支援精準/<=/>=，如 160、\"<160\"、\">100\"")
    parser.add_argument("-h", "--height", help="高度條件，支援精準/<=/>=，如 100、\"<100\"、\">80\"")
    parser.add_argument("--sync", action="store_true", help="依專案規範一鍵轉換 assets_png/ 中較新或缺少的檔案")
    parser.add_argument("--dry-run", action="store_true", help="僅預覽將轉換的檔案，不實際寫入")
    parser.add_argument("--no-verify", action="store_true", help="跳過輸出尺寸與透明溢漏檢查")
    args = parser.parse_args()

    if args.list_types:
        print_type_specs()
        return 0

    try:
        w_rule = parse_dim_constraint(args.width)
        h_rule = parse_dim_constraint(args.height)
    except ValueError as err:
        print(f"錯誤：{err}", file=sys.stderr)
        return 1

    if args.sync and (args.inputs or args.type or w_rule or h_rule or args.out):
        print("錯誤：--sync 依各目錄規範自動同步，請勿與輸入路徑、-t、-w、-h 或 -o 混用（批次自訂縮放請直接指定資料夾路徑）", file=sys.stderr)
        return 1

    if not args.inputs and not args.sync:
        pending = collect_sync_jobs(
            type_arg=args.type,
            w_rule=w_rule,
            h_rule=h_rule,
            quality_arg=args.quality,
            overwrite=args.overwrite,
        )
        parser.print_help()
        print()
        print_type_specs()
        print(f"\n[提示] 目前 assets_png/ 中共有 {len(pending)} 項待同步輸出（可用 --sync --overwrite 寫入 assets/）。")
        for src, dst, spec_name, *_ in pending[:10]:
            print(f"  - [{spec_name}] {display_path(src)} -> {display_path(dst)}")
        if len(pending) > 10:
            print(f"  ... 其餘 {len(pending) - 10} 項省略")
        return 0

    if args.sync:
        jobs = collect_sync_jobs(
            type_arg=args.type,
            w_rule=w_rule,
            h_rule=h_rule,
            quality_arg=args.quality,
            overwrite=args.overwrite,
        )
    else:
        files = collect_inputs(args.inputs)
        multi = len(files) > 1 or any(os.path.isdir(p) for p in args.inputs)
        jobs = []
        try:
            for f in files:
                jobs.extend(
                    build_jobs_for_file(
                        f,
                        out_arg=args.out,
                        multi=multi,
                        type_arg=args.type,
                        w_rule=w_rule,
                        h_rule=h_rule,
                        quality_arg=args.quality,
                        overwrite=args.overwrite,
                    )
                )
        except (PermissionError, ValueError) as err:
            print(f"錯誤：{err}", file=sys.stderr)
            return 1

    if not jobs:
        print("沒有需要轉換的 PNG 檔案。")
        return 0

    try:
        for job in jobs:
            convert_one(
                job,
                method=args.method,
                lossless=args.lossless,
                verify=not args.no_verify,
                dry_run=args.dry_run,
            )
    except ValueError as err:
        print(f"錯誤：{err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
