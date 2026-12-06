#!/usr/bin/env python3
"""
st-galgame-engine Pre-Publish Asset Quality Gate & FILL_METRICS Generator
-------------------------------------------------------------------------
Audits a local character asset repository before pushing to GitHub / CDN:
  1. Checks all PNGs under sprites/, outfits/, expressions/ for RGBA mode & transparent corners.
  2. Checks all WebMs under dynamic/, dynamic_outfits/, dynamic_expressions/ for VP9,
     alpha_mode=1, transparent corners, and full-body bbox consistency (catches headshot-only WebMs!).
  3. Optionally emits exact FILL_METRICS JSON ([static_vertical_fill, video_vertical_fill])
     ready to paste into adapter.js so height scaling stays exact across static/dynamic/outfits.

Requirements: Python 3.8+, Pillow, numpy; ffprobe & ffmpeg on PATH for WebM checks.

Usage:
  python audit-assets.py /path/to/assets-repo
  python audit-assets.py /path/to/assets-repo --emit-metrics metrics.json
  python audit-assets.py /path/to/assets-repo --skip-webm
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys

try:
    import numpy as np
    from PIL import Image
except ImportError:
    print("ERROR: Please install Pillow and numpy (pip install pillow numpy)", file=sys.stderr)
    sys.exit(2)


def inspect_png(path):
    im = Image.open(path)
    w, h = im.size
    has_alpha = "A" in im.mode
    if not has_alpha:
        return {"ok": False, "reason": f"opaque_mode_{im.mode}", "w": w, "h": h, "fill": 1.0, "bbox": None}
    arr = np.array(im.convert("RGBA"))
    top_corners = [int(arr[0, 0, 3]), int(arr[0, w - 1, 3])]
    transparent_ratio = float((arr[:, :, 3] < 20).mean())
    if min(top_corners) > 25 and transparent_ratio < 0.05:
        return {"ok": False, "reason": f"opaque_rgba_no_cutout(top={top_corners}, transp={transparent_ratio:.3f})", "w": w, "h": h, "fill": 1.0, "bbox": None}
    ys, xs = np.where(arr[:, :, 3] > 20)
    if len(ys) == 0:
        return {"ok": False, "reason": "fully_transparent", "w": w, "h": h, "fill": 0.0, "bbox": None}
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    fill = round((y1 - y0 + 1) / float(h), 4)
    ratio = round(w / float(h), 3)
    if ratio > 0.78 and y1 > h * 0.92 and (y1 - y0) > h * 0.55 and w == h:
        return {"ok": False, "reason": f"square_headshot_suspect({w}x{h})", "w": w, "h": h, "fill": fill, "bbox": (x0, y0, x1, y1)}
    return {"ok": True, "w": w, "h": h, "fill": fill, "bbox": (x0, y0, x1, y1)}


def inspect_webm_f0(path):
    p = subprocess.run(
        [
            "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=codec_name,width,height:stream_tags=alpha_mode",
            "-of", "json", path,
        ],
        capture_output=True, text=True,
    )
    if p.returncode != 0:
        return {"ok": False, "reason": "ffprobe_failed"}
    streams = json.loads(p.stdout).get("streams", [])
    if not streams:
        return {"ok": False, "reason": "no_video_stream"}
    st = streams[0]
    w, h = int(st["width"]), int(st["height"])
    tags = {k.lower(): v for k, v in st.get("tags", {}).items()}
    if tags.get("alpha_mode") != "1":
        return {"ok": False, "reason": f"missing_alpha_mode({tags.get('alpha_mode')})", "w": w, "h": h}
    raw = subprocess.run(
        [
            "ffmpeg", "-v", "error", "-c:v", "libvpx-vp9", "-i", path,
            "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-",
        ],
        capture_output=True,
    ).stdout
    if len(raw) != w * h * 4:
        return {"ok": False, "reason": f"rgba_decode_failed(len={len(raw)})", "w": w, "h": h}
    arr = np.frombuffer(raw, dtype=np.uint8).reshape(h, w, 4)
    corner_a = max(int(arr[0, 0, 3]), int(arr[0, w - 1, 3]))
    if corner_a > 25:
        return {"ok": False, "reason": f"opaque_top_corner(alpha={corner_a})", "w": w, "h": h}
    ys, xs = np.where(arr[:, :, 3] > 20)
    if len(ys) == 0:
        return {"ok": False, "reason": "fully_transparent", "w": w, "h": h}
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    fill = round((y1 - y0 + 1) / float(h), 4)
    # Catch headshot-only WebMs where top 35%+ of canvas is empty
    if y0 > h * 0.35:
        return {"ok": False, "reason": f"empty_top_headshot_suspect(y0={y0}/{h})", "w": w, "h": h, "fill": fill, "bbox": (x0, y0, x1, y1)}
    return {"ok": True, "w": w, "h": h, "fill": fill, "bbox": (x0, y0, x1, y1)}


def main():
    ap = argparse.ArgumentParser(description="Audit PNG/WebM assets for st-galgame-engine")
    ap.add_argument("assets_dir", help="Root folder of your character assets repository")
    ap.add_argument("--skip-webm", action="store_true", help="Skip WebM checks (if ffmpeg/ffprobe unavailable)")
    ap.add_argument("--emit-metrics", metavar="OUT_JSON", help="Write computed FILL_METRICS JSON to file")
    args = ap.parse_args()

    root = os.path.abspath(args.assets_dir)
    if not os.path.isdir(root):
        print(f"ERROR: directory not found: {root}", file=sys.stderr)
        sys.exit(2)

    png_roots = ["sprites", "outfits", "expressions"]
    png_files = []
    for pr in png_roots:
        d = os.path.join(root, pr)
        if os.path.isdir(d):
            png_files.extend(sorted(glob.glob(os.path.join(d, "**", "*.png"), recursive=True)))

    png_issues = []
    static_fills = {}
    for fp in png_files:
        rel = os.path.relpath(fp, root).replace("\\", "/")
        info = inspect_png(fp)
        if not info["ok"]:
            png_issues.append((rel, info["reason"]))
        elif rel.startswith("sprites/"):
            key = "default/" + os.path.splitext(rel[len("sprites/"):])[0]
            static_fills[key] = info["fill"]
        elif rel.startswith("outfits/"):
            key = os.path.splitext(rel[len("outfits/"):])[0]
            static_fills[key] = info["fill"]

    print(f"[PNG] Checked {len(png_files)} files | issues={len(png_issues)}")
    for rel, reason in png_issues[:50]:
        print(f"  FAIL PNG: {rel} -> {reason}")
    if len(png_issues) > 50:
        print(f"  ... and {len(png_issues) - 50} more PNG issues")

    webm_issues = []
    video_fills = {}
    webm_count = 0
    if not args.skip_webm:
        if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
            print("[WebM] WARNING: ffmpeg/ffprobe not found on PATH; skipping WebM checks (pass --skip-webm to silence).")
        else:
            webm_roots = ["dynamic", "dynamic_outfits", "dynamic_expressions"]
            webm_files = []
            for wr in webm_roots:
                d = os.path.join(root, wr)
                if os.path.isdir(d):
                    webm_files.extend(sorted(glob.glob(os.path.join(d, "**", "*.webm"), recursive=True)))
            webm_count = len(webm_files)
            for fp in webm_files:
                rel = os.path.relpath(fp, root).replace("\\", "/")
                info = inspect_webm_f0(fp)
                if not info["ok"]:
                    webm_issues.append((rel, info["reason"]))
                elif rel.startswith("dynamic/") and rel.endswith("_breath_alpha.webm"):
                    key = "default/" + rel[len("dynamic/"):-len("_breath_alpha.webm")]
                    video_fills[key] = info["fill"]
                elif rel.startswith("dynamic_outfits/") and rel.endswith("_breath_alpha.webm"):
                    key = rel[len("dynamic_outfits/"):-len("_breath_alpha.webm")]
                    video_fills[key] = info["fill"]

            print(f"[WebM] Checked {webm_count} files | issues={len(webm_issues)}")
            for rel, reason in webm_issues[:50]:
                print(f"  FAIL WEBM: {rel} -> {reason}")
            if len(webm_issues) > 50:
                print(f"  ... and {len(webm_issues) - 50} more WebM issues")

    if args.emit_metrics:
        keys = sorted(set(static_fills.keys()) | set(video_fills.keys()))
        metrics = {k: [static_fills.get(k, 0.98), video_fills.get(k, 0.94)] for k in keys}
        with open(args.emit_metrics, "w", encoding="utf-8") as f:
            json.dump(metrics, f, ensure_ascii=False, indent=2)
        print(f"[METRICS] Wrote {len(metrics)} entries to {args.emit_metrics}")

    total_issues = len(png_issues) + len(webm_issues)
    if total_issues > 0:
        sys.exit(1)
    print("ALL ASSET QUALITY GATES PASSED!")


if __name__ == "__main__":
    main()
