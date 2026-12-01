"""
隨筆花園：前後端設定與規則引擎單向同步及 ASSET_VER 版本號管理工具。
以 game-config.json、catalog.json 與 src/engine.js 為唯一事實來源，單向產生並驗證 gas/Code.gs 同步區塊。
"""

import argparse
from datetime import datetime
import json
import os
import re
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_PATH = os.path.join(ROOT_DIR, "config", "game-config.json")
CATALOG_PATH = os.path.join(ROOT_DIR, "config", "catalog.json")
ENGINE_PATH = os.path.join(ROOT_DIR, "src", "engine.js")
GAS_PATH = os.path.join(ROOT_DIR, "gas", "Code.gs")

ASSET_VER_FILES = (
    "index.html",
    "src/app.js",
    "src/bg-manager.js",
    "src/cloud-store.js",
    "src/island-stage.js",
    "src/store.js",
    "tests/test_verification.py",
)

GAME_CONFIG_START = "// <SYNC:GAME_CONFIG:START>"
GAME_CONFIG_END = "// <SYNC:GAME_CONFIG:END>"
CATALOG_START = "// <SYNC:CATALOG:START>"
CATALOG_END = "// <SYNC:CATALOG:END>"
ENGINE_START = "// <SYNC:ENGINE:START>"
ENGINE_END = "// <SYNC:ENGINE:END>"


def load_text(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def write_text(path, content, orig_raw):
    newline = "\r\n" if "\r\n" in orig_raw else "\n"
    normalized = content.replace("\r\n", "\n").replace("\n", newline)
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(normalized)


def js_str(s):
    return "'" + str(s).replace("\\", "\\\\").replace("'", "\\'") + "'"


def js_val(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, str):
        return js_str(v)
    if isinstance(v, list):
        return "[" + ", ".join(js_val(x) for x in v) + "]"
    if isinstance(v, dict):
        items = ", ".join(f"{js_key(k)}: {js_val(val)}" for k, val in v.items())
        return "{ " + items + " }"
    raise TypeError(f"Unsupported value type in config: {type(v)}")


def js_key(k):
    if re.match(r"^[A-Za-z_$][A-Za-z0-9_$]*$", k):
        return k
    return js_str(k)


def render_game_config_block(cfg):
    lines = [GAME_CONFIG_START, "const GAME_CONFIG = {"]
    items = [(k, v) for k, v in cfg.items() if k != "spriteScale"]
    for idx, (k, v) in enumerate(items):
        comma = "," if idx < len(items) - 1 else ""
        lines.append(f"  {js_key(k)}: {js_val(v)}{comma}")
    lines.append("};")
    lines.append(GAME_CONFIG_END)
    return "\n".join(lines)


def render_catalog_block(cat):
    lines = [CATALOG_START, "const CATALOG = {"]

    # themes
    lines.append("  themes: {")
    th_items = list(cat["themes"].items())
    for idx, (tid, tinfo) in enumerate(th_items):
        comma = "," if idx < len(th_items) - 1 else ""
        lines.append(f"    {js_key(tid)}: {{ id: {js_str(tinfo['id'])}, name: {js_str(tinfo['name'])} }}{comma}")
    lines.append("  },")

    # species
    lines.append("  species: [")
    sp_list = cat["species"]
    for idx, sp in enumerate(sp_list):
        comma = "," if idx < len(sp_list) - 1 else ""
        row = [sp["id"], sp["name"], sp["theme"], sp["rarity"], sp["requiredDays"]]
        if sp.get("milestone") is not None:
            row.append(sp["milestone"])
        lines.append(f"    {js_val(row)}{comma}")
    lines.append("  ].map(function (r) {")
    lines.append("    var obj = { id: r[0], name: r[1], theme: r[2], rarity: r[3], requiredDays: r[4] };")
    lines.append("    if (r[5] !== undefined) obj.milestone = r[5];")
    lines.append("    return obj;")
    lines.append("  }),")

    # decor
    lines.append("  decor: [")
    dc_list = cat["decor"]
    for idx, dc in enumerate(dc_list):
        comma = "," if idx < len(dc_list) - 1 else ""
        lines.append(
            f"    {{ id: {js_str(dc['id'])}, name: {js_str(dc['name'])}, theme: {js_str(dc['theme'])}, minSize: {int(dc['minSize'])}, cost: {int(dc['cost'])} }}{comma}"
        )
    lines.append("  ],")

    # bgThemes
    lines.append("  bgThemes: [")
    bg_list = cat["bgThemes"]
    for idx, bg in enumerate(bg_list):
        comma = "," if idx < len(bg_list) - 1 else ""
        lines.append(f"    {{ id: {js_str(bg['id'])}, name: {js_str(bg['name'])}, cost: {int(bg['cost'])} }}{comma}")
    lines.append("  ],")

    # cardStyles
    lines.append("  cardStyles: [")
    cs_list = cat["cardStyles"]
    for idx, cs in enumerate(cs_list):
        comma = "," if idx < len(cs_list) - 1 else ""
        lines.append(f"    {{ id: {js_str(cs['id'])}, name: {js_str(cs['name'])} }}{comma}")
    lines.append("  ],")

    # reactions
    lines.append("  reactions: [")
    rx_list = cat["reactions"]
    for idx, rx in enumerate(rx_list):
        comma = "," if idx < len(rx_list) - 1 else ""
        lines.append(f"    {{ id: {js_str(rx['id'])}, label: {js_str(rx['label'])} }}{comma}")
    lines.append("  ]")

    lines.append("};")
    lines.append(CATALOG_END)
    return "\n".join(lines)


def render_engine_block(engine_raw):
    norm = engine_raw.replace("\r\n", "\n").strip()
    body = re.sub(r"^export function ", "function ", norm, flags=re.MULTILINE)
    if re.search(r"^\s*(?:import|export)\b", body, flags=re.MULTILINE):
        raise RuntimeError("src/engine.js contains unsupported import/export statement for GAS sync")
    return f"{ENGINE_START}\n{body}\n{ENGINE_END}"


def replace_sync_block(text, start_marker, end_marker, new_block):
    pattern = re.compile(
        re.escape(start_marker) + r"[\s\S]*?" + re.escape(end_marker),
        re.MULTILINE,
    )
    matches = pattern.findall(text)
    if len(matches) != 1:
        raise RuntimeError(f"Expected exactly 1 sync block for {start_marker}, found {len(matches)}")
    current_block = matches[0]
    updated = pattern.sub(lambda _m: new_block, text, count=1)
    return updated, current_block.replace("\r\n", "\n") == new_block.replace("\r\n", "\n")


def read_current_asset_ver():
    app_text = load_text(os.path.join(ROOT_DIR, "src", "app.js"))
    m = re.search(r"const ASSET_VER = '(\d{8}[a-z])';", app_text)
    if not m:
        raise RuntimeError("Cannot find ASSET_VER in src/app.js")
    return m.group(1)


def compute_next_asset_ver(cur_ver, spec):
    if spec == "auto":
        today_str = datetime.now().strftime("%Y%m%d")
        if cur_ver[:8] != today_str:
            return f"{today_str}a"
        suffix = cur_ver[8:]
        if suffix == "z":
            raise RuntimeError(f"ASSET_VER suffix exhausted on {today_str}")
        return f"{today_str}{chr(ord(suffix) + 1)}"
    if not re.match(r"^\d{8}[a-z]$", spec):
        raise ValueError(f"Invalid ASSET_VER format '{spec}', expected YYYYMMDDa")
    return spec


def sync_gas(check_only=False, dry_run=False):
    cfg = json.loads(load_text(CONFIG_PATH))
    cat = json.loads(load_text(CATALOG_PATH))
    engine_raw = load_text(ENGINE_PATH)
    gas_raw = load_text(GAS_PATH)
    gas_norm = gas_raw.replace("\r\n", "\n")

    gc_block = render_game_config_block(cfg)
    cat_block = render_catalog_block(cat)
    eng_block = render_engine_block(engine_raw)

    updated, gc_same = replace_sync_block(gas_norm, GAME_CONFIG_START, GAME_CONFIG_END, gc_block)
    updated, cat_same = replace_sync_block(updated, CATALOG_START, CATALOG_END, cat_block)
    updated, eng_same = replace_sync_block(updated, ENGINE_START, ENGINE_END, eng_block)

    if check_only:
        if gc_same and cat_same and eng_same:
            print("SYNC_OK")
            return 0
        diffs = []
        if not gc_same:
            diffs.append("GAME_CONFIG")
        if not cat_same:
            diffs.append("CATALOG")
        if not eng_same:
            diffs.append("ENGINE")
        print(f"SYNC_MISMATCH: {', '.join(diffs)} in gas/Code.gs differs from SSOT", file=sys.stderr)
        return 1

    if gc_same and cat_same and eng_same:
        print("SYNC_NO_CHANGES")
        return 0

    if dry_run:
        print(
            f"[DRY-RUN] Would update gas/Code.gs "
            f"(GAME_CONFIG_changed={not gc_same}, CATALOG_changed={not cat_same}, ENGINE_changed={not eng_same})"
        )
        return 0

    write_text(GAS_PATH, updated, gas_raw)
    print("SYNC_UPDATED: gas/Code.gs")
    return 0


def bump_asset_ver(spec, dry_run=False):
    cur_ver = read_current_asset_ver()
    next_ver = compute_next_asset_ver(cur_ver, spec)
    if next_ver == cur_ver:
        print(f"ASSET_VER_UNCHANGED: {cur_ver}")
        return 0

    plans = []
    for rel in ASSET_VER_FILES:
        fpath = os.path.join(ROOT_DIR, rel)
        raw = load_text(fpath)
        count = raw.count(cur_ver)
        if count == 0:
            raise RuntimeError(f"Expected {cur_ver} in {rel}, found 0 occurrences")
        plans.append((rel, fpath, raw, count, raw.replace(cur_ver, next_ver)))

    if dry_run:
        print(f"[DRY-RUN] ASSET_VER: {cur_ver} -> {next_ver}")
        for rel, _, _, count, _ in plans:
            print(f"[DRY-RUN]   {rel}: {count} occurrence(s)")
        return 0

    for rel, fpath, raw, count, new_text in plans:
        write_text(fpath, new_text, raw)
        print(f"BUMPED {rel}: {cur_ver} -> {next_ver} ({count} occurrence(s))")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Sync JSON SSOT to gas/Code.gs and manage ASSET_VER")
    parser.add_argument("--check", action="store_true", help="Check whether gas/Code.gs matches JSON SSOT")
    parser.add_argument("--dry-run", action="store_true", help="Preview changes without modifying files")
    parser.add_argument("--bump-ver", metavar="VER", help="Update ASSET_VER across all files ('auto' or YYYYMMDDa)")
    args = parser.parse_args()

    if args.check and args.bump_ver:
        parser.error("--check and --bump-ver cannot be used together")

    if args.bump_ver:
        return bump_asset_ver(args.bump_ver, dry_run=args.dry_run)
    return sync_gas(check_only=args.check, dry_run=args.dry_run)


if __name__ == "__main__":
    sys.exit(main())
