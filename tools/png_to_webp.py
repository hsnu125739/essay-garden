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
import re
import sys
from pathlib import Path
from typing import NamedTuple
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PNG_ROOT = ROOT / "assets_png"
WEBP_ROOT = ROOT / "assets"
SAFE_OUT_ROOT = ROOT / "tmp" / "png_to_webp"

DEFAULT_QUALITY = 90
DEFAULT_METHOD = 6


class Spec(NamedTuple):
    size: tuple[int, int] | None
    exact: bool
    fmt: str
    quality: int
    note: str


class Job(NamedTuple):
    src: Path
    dst: Path
    label: str
    w_rule: tuple[str, int] | None
    h_rule: tuple[str, int] | None
    quality: int
    fmt: str


# 專案圖片尺寸與格式規範（縮放皆採 Image.Resampling.LANCZOS）
TYPE_SPECS = {
    "icon32":        Spec((32, 32),   True,  "PNG",  92, "瀏覽器分頁小圖示 (favicon-32.png)"),
    "icon48":        Spec((48, 48),   True,  "PNG",  92, "捷徑 / 高 DPI 小圖示 (favicon-48.png)"),
    "leaf":          Spec((128, 128), True,  "WEBP", 92, "UI 葉筆裝飾圖示 (leaf-pen.webp)"),
    "apple180":      Spec((180, 180), True,  "PNG",  92, "iOS 主畫面圖示，維持 PNG (apple-touch-icon.png)"),
    "icon192":       Spec((192, 192), True,  "WEBP", 92, "PWA 192px / Favicon (favicon.webp, icon-192.webp)"),
    "icon512":       Spec((512, 512), True,  "WEBP", 92, "PWA 512px 啟動圖示 (icon-512.webp)"),
    "nav":           Spec((160, 160), True,  "WEBP", 92, "島嶼下方選單圖示 (assets/nav/*/*.webp)"),
    "island5":       Spec((430, 420), True,  "WEBP", 90, "5x5 島嶼底圖（舞台顯示 420x410）"),
    "island6":       Spec((516, 473), True,  "WEBP", 90, "6x6 島嶼底圖（舞台顯示 504x462）"),
    "island7":       Spec((602, 536), True,  "WEBP", 90, "7x7 島嶼底圖（舞台顯示 588x524）"),
    "island8":       Spec((688, 598), True,  "WEBP", 90, "8x8 島嶼底圖（舞台顯示 672x584）"),
    "island9":       Spec((774, 660), True,  "WEBP", 90, "9x9 島嶼底圖（舞台顯示 756x645；高解析 2x 為 1548x1320）"),
    "overlay":       Spec(None,       False, "WEBP", 90, "島嶼前景遮罩（依實際裁切框維持原尺寸）"),
    "card":          Spec((455, 575), False, "WEBP", 90, "隨筆手帳便條紙卡（實圖 454x573 / 455x575，不超過此上限）"),
    "decor":         Spec((500, 600), False, "WEBP", 90, "裝飾品素材（維持原比例等比上限縮放）"),
    "plant1":        Spec((225, 210), False, "WEBP", 90, "植物 Lv1 / Lv1_wilt / Lv1_dead（等比上限縮放）"),
    "plant2":        Spec((255, 235), False, "WEBP", 90, "植物 Lv2 / Lv2_wilt / Lv2_dead（等比上限縮放）"),
    "plant3":        Spec((265, 250), False, "WEBP", 90, "植物 Lv3 / Lv3_wilt / Lv3_dead（等比上限縮放）"),
    "plant4":        Spec((265, 265), False, "WEBP", 90, "植物 Lv4 / Lv4_wilt / Lv4_dead（等比上限縮放）"),
    "plant5":        Spec((240, 300), False, "WEBP", 90, "植物 Lv5 成株（等比上限縮放）"),
    "plant_perfect": Spec((280, 380), False, "WEBP", 90, "植物 perfect 完美型態（等比上限縮放）"),
    "plant":         Spec((280, 380), False, "WEBP", 90, "植物通用上限（未分階段時使用，等同 plant_perfect）"),
}

ICON_FILE_RULES = {
    "favicon.png":          [("favicon.webp", "icon192"), ("favicon-48.png", "icon48"), ("favicon-32.png", "icon32")],
    "apple-touch-icon.png": [("apple-touch-icon.png", "apple180")],
    "icon-192.png":         [("icon-192.webp", "icon192")],
    "icon-512.png":         [("icon-512.webp", "icon512")],
    "leaf-pen.png":         [("leaf-pen.webp", "leaf")],
}


def display_path(path: Path) -> str:
    resolved = path.resolve()
    return str(resolved.relative_to(ROOT)) if resolved.is_relative_to(ROOT) else str(path)


def is_project_asset_path(path: Path) -> bool:
    resolved = path.resolve()
    return resolved.is_relative_to(WEBP_ROOT) or resolved.is_relative_to(PNG_ROOT)


def parse_dim_constraint(spec: str | None) -> tuple[str, int] | None:
    """解析寬或高條件字串為 (op, value)，支援 '160' (eq)、'<160'/'<=160' (le)、'>160'/'>=160' (ge)。"""
    if spec is None:
        return None
    m = re.match(r"^(<=|>=|<|>)?\s*(\d+)$", spec.strip())
    if not m:
        raise ValueError(f"無效的尺寸條件 '{spec}'，請使用正整數或加上 < / >，例如 160、\"<160\"、\">100\"")
    raw_op, val = m.group(1), int(m.group(2))
    if val <= 0:
        raise ValueError(f"尺寸數值必須大於 0：{spec}")
    op = "le" if raw_op in ("<", "<=") else ("ge" if raw_op in (">", ">=") else "eq")
    return (op, val)


def format_dim_rule(rule: tuple[str, int] | None) -> str:
    if not rule:
        return "-"
    op, val = rule
    return f"{'<=' if op == 'le' else ('>=' if op == 'ge' else '')}{val}"


def spec_to_dim_rules(spec: Spec | None):
    if not spec or spec.size is None:
        return (None, None)
    op = "eq" if spec.exact else "le"
    return ((op, spec.size[0]), (op, spec.size[1]))


def check_constraint(val: int, rule: tuple[str, int] | None) -> bool:
    if not rule:
        return True
    op, target = rule
    return val == target if op == "eq" else (val <= target if op == "le" else val >= target)


def compute_target_size(iw: int, ih: int, w_rule, h_rule) -> tuple[int, int]:
    """依寬度與高度條件計算輸出尺寸 (nw, nh)；不等式或單邊指定皆依原長寬比計算。"""
    if not w_rule and not h_rule:
        return (iw, ih)
    if w_rule and h_rule and w_rule[0] == "eq" and h_rule[0] == "eq":
        return (w_rule[1], h_rule[1])

    if w_rule and w_rule[0] == "eq":
        nw = w_rule[1]
        nh = max(1, round(ih * (nw / iw)))
        if not check_constraint(nh, h_rule):
            raise ValueError(f"原圖 {iw}x{ih} 固定寬度 {nw} 後高度為 {nh}，無法滿足高度條件 {format_dim_rule(h_rule)}")
        return (nw, nh)
    if h_rule and h_rule[0] == "eq":
        nh = h_rule[1]
        nw = max(1, round(iw * (nh / ih)))
        if not check_constraint(nw, w_rule):
            raise ValueError(f"原圖 {iw}x{ih} 固定高度 {nh} 後寬度為 {nw}，無法滿足寬度條件 {format_dim_rule(w_rule)}")
        return (nw, nh)

    min_scale, max_scale = 0.0, float("inf")
    for orig, rule in ((iw, w_rule), (ih, h_rule)):
        if rule and rule[0] == "le":
            max_scale = min(max_scale, rule[1] / orig)
        elif rule and rule[0] == "ge":
            min_scale = max(min_scale, rule[1] / orig)

    if min_scale > max_scale + 1e-9:
        raise ValueError(f"原圖 {iw}x{ih} 依比例無法同時滿足寬 {format_dim_rule(w_rule)} 與高 {format_dim_rule(h_rule)}")

    scale = min(max(1.0, min_scale), max_scale)
    if abs(scale - 1.0) < 1e-12:
        return (iw, ih)

    nw, nh = max(1, round(iw * scale)), max(1, round(ih * scale))
    if w_rule and w_rule[0] == "le" and nw > w_rule[1]:
        nw, nh = w_rule[1], max(1, math.floor(ih * (w_rule[1] / iw)))
    if h_rule and h_rule[0] == "le" and nh > h_rule[1]:
        nh, nw = h_rule[1], max(1, math.floor(iw * (h_rule[1] / ih)))
    if w_rule and w_rule[0] == "ge" and nw < w_rule[1]:
        nw, nh = w_rule[1], max(1, math.ceil(ih * (w_rule[1] / iw)))
    if h_rule and h_rule[0] == "ge" and nh < h_rule[1]:
        nh, nw = h_rule[1], max(1, math.ceil(iw * (h_rule[1] / ih)))

    if not (check_constraint(nw, w_rule) and check_constraint(nh, h_rule)):
        raise ValueError(f"原圖 {iw}x{ih} 等比縮放後 {nw}x{nh} 無法同時滿足寬 {format_dim_rule(w_rule)} 與高 {format_dim_rule(h_rule)}")
    return (nw, nh)


def print_type_specs():
    print("專案圖片尺寸與格式規範（縮放皆採用 Image.Resampling.LANCZOS）：")
    for name, s in TYPE_SPECS.items():
        dim = "原尺寸" if s.size is None else f"{s.size[0]}x{s.size[1]}({'固定' if s.exact else '上限'})"
        print(f"  {name:<14} {dim:<16} {s.fmt:<4} q={s.quality}  {s.note}")
    print("  [icons/ 自動一對多規則] favicon.png -> favicon.webp(192) + favicon-48.png(48) + favicon-32.png(32); apple-touch-icon.png 維持 PNG")
    print("  [非現有 type 預設規則] assets/ 無同名檔 -> 原尺寸 WEBP q=90；有同名檔 -> 依同名檔寬度等比縮放 WEBP q=90")


def infer_jobs_for_asset(src: Path) -> list[tuple[str, str]] | None:
    """依 assets_png/ 下的相對路徑，推斷目標相對路徑與規範名。"""
    abs_src = src.resolve()
    if not abs_src.is_relative_to(PNG_ROOT):
        return None
    rel = abs_src.relative_to(PNG_ROOT)
    parts = rel.parts
    top, fname = parts[0], parts[-1]
    stem = rel.with_suffix("").as_posix()

    if top == "icons":
        return [(f"icons/{out}", spec) for out, spec in ICON_FILE_RULES[fname]] if fname in ICON_FILE_RULES else None
    if top == "islands":
        if len(parts) >= 2 and parts[1] == "overlays":
            return [(f"{stem}.webp", "overlay")]
        m = re.search(r"_([5-9])x\1\.png$", fname, re.IGNORECASE)
        return [(f"{stem}.webp", f"island{m.group(1)}")] if m else None
    if top in ("plant", "plants"):
        stage = parts[1] if len(parts) >= 2 else ""
        m = re.match(r"^Lv([1-5])(?:_(?:wilt|dead))?$", stage, re.IGNORECASE)
        spec_name = f"plant{m.group(1)}" if m else ("plant_perfect" if stage.lower() == "perfect" else "plant")
        return [(f"{stem}.webp", spec_name)]
    if top in ("card", "decor", "nav"):
        return [(f"{stem}.webp", top)]
    return None


def find_matching_asset(src: Path) -> Path | None:
    """在 assets/ 內尋找對應相對路徑或同名主幹的既有圖片檔。"""
    if not WEBP_ROOT.is_dir():
        return None
    abs_src = src.resolve()
    if abs_src.is_relative_to(PNG_ROOT):
        rel_stem = abs_src.relative_to(PNG_ROOT).with_suffix("")
        for ext in (".webp", ".png"):
            cand = WEBP_ROOT / f"{rel_stem}{ext}"
            if cand.is_file():
                return cand
    stem = abs_src.stem.lower()
    for p in sorted(WEBP_ROOT.rglob("*")):
        if p.is_file() and p.stem.lower() == stem and p.suffix.lower() in (".webp", ".png", ".jpg", ".jpeg"):
            return p
    return None


def resolve_dst(src: Path, *, out_arg: str | None, multi: bool, fmt: str, overwrite: bool, rel_dst: str | None = None, matched: Path | None = None) -> Path:
    """統一計算目標輸出路徑並執行 --overwrite 防呆檢查。"""
    ext = ".png" if fmt == "PNG" else ".webp"
    if out_arg:
        abs_out = Path(out_arg).resolve()
        is_dir = multi or abs_out.is_dir() or out_arg.endswith(("/", "\\"))
        fname = Path(rel_dst).name if rel_dst else f"{src.stem}{ext}"
        dst = abs_out / fname if is_dir else abs_out
    else:
        out_base = WEBP_ROOT if overwrite else SAFE_OUT_ROOT
        abs_src = src.resolve()
        if rel_dst:
            dst = out_base / rel_dst
        elif abs_src.is_relative_to(PNG_ROOT):
            dst = out_base / abs_src.relative_to(PNG_ROOT).with_suffix(ext)
        elif abs_src.is_relative_to(WEBP_ROOT):
            dst = out_base / abs_src.relative_to(WEBP_ROOT).with_suffix(ext)
        elif overwrite and matched:
            dst = matched.with_suffix(ext)
        else:
            dst = src.parent / f"{src.stem}{ext}"

    if not overwrite and is_project_asset_path(dst):
        raise PermissionError(f"未開啟 --overwrite，禁止寫入專案素材目錄：{display_path(dst)}")
    return dst


def build_jobs_for_file(src: Path, *, out_arg=None, multi=False, type_arg=None, w_rule=None, h_rule=None, quality_arg=None, overwrite=False) -> list[Job]:
    has_dim = bool(w_rule or h_rule)
    inferred = None if (type_arg or has_dim) else infer_jobs_for_asset(src)
    if inferred:
        if out_arg and len(inferred) > 1:
            p_out = Path(out_arg)
            if not p_out.is_dir() and not out_arg.endswith(("/", "\\")) and p_out.suffix:
                raise ValueError(f"此檔案會一對多輸出（{len(inferred)} 個檔），-o 請指定資料夾路徑：{out_arg}")
        jobs = []
        for rel_dst, spec_name in inferred:
            spec = TYPE_SPECS[spec_name]
            q = quality_arg if quality_arg is not None else spec.quality
            sw, sh = spec_to_dim_rules(spec)
            label = spec_name
            if spec_name == "island9":
                with Image.open(src) as hdr:
                    if hdr.size == (1548, 1320):
                        sw, sh, label = None, None, "island9-2x"
            dst = resolve_dst(src, out_arg=out_arg, multi=multi or len(inferred) > 1, fmt=spec.fmt, overwrite=overwrite, rel_dst=rel_dst)
            jobs.append(Job(src, dst, label, sw, sh, q, spec.fmt))
        return jobs

    spec = TYPE_SPECS.get(type_arg) if type_arg else None
    matched = None
    if spec or has_dim:
        sw, sh = spec_to_dim_rules(spec)
        final_w = w_rule if w_rule is not None else sw
        final_h = h_rule if h_rule is not None else sh
        quality = quality_arg if quality_arg is not None else (spec.quality if spec else DEFAULT_QUALITY)
        fmt = spec.fmt if spec else "WEBP"
        label = type_arg or "custom"
    else:
        matched = find_matching_asset(src)
        quality = quality_arg if quality_arg is not None else DEFAULT_QUALITY
        fmt = "WEBP"
        if matched:
            with Image.open(matched) as ref:
                ref_w = ref.width
            final_w, final_h, label = ("eq", ref_w), None, f"match-w{ref_w}"
        else:
            final_w, final_h, label = None, None, "orig"

    dst = resolve_dst(src, out_arg=out_arg, multi=multi, fmt=fmt, overwrite=overwrite, matched=matched)
    return [Job(src, dst, label, final_w, final_h, quality, fmt)]


def collect_inputs(paths: list[str]) -> list[Path]:
    files = []
    for raw in paths:
        p = Path(raw)
        if p.is_dir():
            files.extend(sorted(f for f in p.rglob("*") if f.is_file() and f.suffix.lower() == ".png"))
        elif p.is_file():
            files.append(p)
        else:
            raise FileNotFoundError(f"找不到輸入路徑：{raw}")
    return files


def collect_sync_jobs(*, quality_arg=None, overwrite=False) -> list[Job]:
    if not PNG_ROOT.is_dir():
        return []
    jobs = []
    out_base = WEBP_ROOT if overwrite else SAFE_OUT_ROOT
    for src in sorted(f for f in PNG_ROOT.rglob("*") if f.is_file() and f.suffix.lower() == ".png"):
        for job in build_jobs_for_file(src, multi=True, quality_arg=quality_arg, overwrite=overwrite):
            asset_dst = WEBP_ROOT / job.dst.relative_to(out_base)
            if not asset_dst.exists() or src.stat().st_mtime > asset_dst.stat().st_mtime:
                jobs.append(job)
    return jobs


def convert_one(job: Job, *, method: int, lossless: bool, verify: bool, dry_run: bool):
    if dry_run:
        tag = "新增" if not job.dst.exists() else "更新"
        dim = "orig" if (not job.w_rule and not job.h_rule) else f"w:{format_dim_rule(job.w_rule)} h:{format_dim_rule(job.h_rule)}"
        print(f"[DRY-RUN][{tag}][{job.label} {dim} {job.fmt}] {display_path(job.src)} -> {display_path(job.dst)}")
        return

    job.dst.parent.mkdir(parents=True, exist_ok=True)
    im = Image.open(job.src).convert("RGBA")
    target_size = compute_target_size(im.width, im.height, job.w_rule, job.h_rule)
    if im.size != target_size:
        im = im.resize(target_size, Image.Resampling.LANCZOS)

    out_fmt = "PNG" if job.dst.suffix.lower() == ".png" or (job.fmt == "PNG" and job.dst.suffix.lower() != ".webp") else "WEBP"
    old_bytes = job.dst.stat().st_size if job.dst.exists() else None
    if out_fmt == "PNG":
        im.save(job.dst, "PNG", optimize=True)
    else:
        save_kwargs = {"method": method, **({"lossless": True} if lossless else {"quality": job.quality})}
        im.save(job.dst, "WEBP", **save_kwargs)
    new_bytes = job.dst.stat().st_size

    if verify:
        chk = Image.open(job.dst).convert("RGBA")
        if chk.size != im.size:
            raise RuntimeError(f"尺寸驗證失敗 {job.dst}: {chk.size} != {im.size}")
        leak = sum(1 for a, b in zip(im.getchannel("A").tobytes(), chk.getchannel("A").tobytes()) if a == 0 and b > 0)
        if leak:
            raise RuntimeError(f"透明背景溢漏 {job.dst}: {leak} px")

    diff_str = f"{old_bytes}B -> {new_bytes}B" if old_bytes is not None else f"{new_bytes}B"
    print(f"OK [{job.label}] {display_path(job.dst)} ({im.width}x{im.height} {out_fmt}, {diff_str})")


def main() -> int:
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

        if args.sync and (args.inputs or args.type or w_rule or h_rule or args.out):
            raise ValueError("--sync 依各目錄規範自動同步，請勿與輸入路徑、-t、-w、-h 或 -o 混用（批次自訂縮放請直接指定資料夾路徑）")

        if not args.inputs and not args.sync:
            pending = collect_sync_jobs(quality_arg=args.quality, overwrite=args.overwrite)
            parser.print_help()
            print()
            print_type_specs()
            print(f"\n[提示] 目前 assets_png/ 中共有 {len(pending)} 項待同步輸出（可用 --sync --overwrite 寫入 assets/）。")
            for job in pending[:10]:
                print(f"  - [{job.label}] {display_path(job.src)} -> {display_path(job.dst)}")
            if len(pending) > 10:
                print(f"  ... 其餘 {len(pending) - 10} 項省略")
            return 0

        if args.sync:
            jobs = collect_sync_jobs(quality_arg=args.quality, overwrite=args.overwrite)
        else:
            files = collect_inputs(args.inputs)
            multi = len(files) > 1 or any(Path(p).is_dir() for p in args.inputs)
            jobs = [
                job
                for f in files
                for job in build_jobs_for_file(
                    f, out_arg=args.out, multi=multi, type_arg=args.type,
                    w_rule=w_rule, h_rule=h_rule, quality_arg=args.quality, overwrite=args.overwrite,
                )
            ]

        if not jobs:
            print("沒有需要轉換的 PNG 檔案。")
            return 0

        for job in jobs:
            convert_one(job, method=args.method, lossless=args.lossless, verify=not args.no_verify, dry_run=args.dry_run)
    except (FileNotFoundError, PermissionError, ValueError) as err:
        print(f"錯誤：{err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
