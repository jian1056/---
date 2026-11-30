# -*- coding: utf-8 -*-
"""生成可直接部署到 HTTPS 静态托管的 dist/ 目录。"""
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"

if DIST.exists():
    shutil.rmtree(DIST)
DIST.mkdir()

for name in ["index.html", "manifest.webmanifest", "sw.js"]:
    shutil.copy2(ROOT / name, DIST / name)
for name in ["assets", "icons"]:
    shutil.copytree(ROOT / name, DIST / name)
# 日历版示范使用独立存储键，不含个人账单，可以安全放到 /demo.html
demo = ROOT / "轻账-日历版-示范.html"
if demo.exists():
    shutil.copy2(demo, DIST / "demo.html")
# 示例账单不参与线上包，避免增大体积；应用内可生成示例。
print(f"built dist/: {(sum(p.stat().st_size for p in DIST.rglob('*') if p.is_file()) / 1024):.1f} KB")
