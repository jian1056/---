# -*- coding: utf-8 -*-
"""把轻账打包成一个可离线打开的 HTML 文件。

用法：python build_single.py
输出：轻账-离线版.html
"""
from pathlib import Path
import html
import re
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
index = (ROOT / "index.html").read_text(encoding="utf-8")
css = (ROOT / "assets/styles.css").read_text(encoding="utf-8")
scripts = [
    (ROOT / "assets/icons.js").read_text(encoding="utf-8"),
    (ROOT / "assets/media.js").read_text(encoding="utf-8"),
    (ROOT / "assets/parser.js").read_text(encoding="utf-8"),
    (ROOT / "assets/data.js").read_text(encoding="utf-8"),
    (ROOT / "assets/app.js").read_text(encoding="utf-8"),
]
icon_svg = (ROOT / "icons/icon.svg").read_text(encoding="utf-8").strip()
icon_data = "data:image/svg+xml;charset=utf-8," + quote(icon_svg, safe="")

# 去掉需要网络/独立文件的资源引用
index = re.sub(r'\s*<link rel="manifest"[^>]*>', "", index)
index = re.sub(r'\s*<link rel="icon"[^>]*>', "", index)
index = re.sub(r'\s*<link rel="apple-touch-icon"[^>]*>', "", index)
index = index.replace(
    "</title>",
    "</title>\n  <link rel=\"icon\" href=\"" + html.escape(icon_data, quote=True) + "\">"
    "\n  <!-- 单文件离线版：所有样式与脚本已内联，不需要服务器。 -->"
)
index = index.replace(
    '<link rel="stylesheet" href="assets/styles.css">',
    "<style>\n" + css + "\n</style>"
)

for path in ["assets/icons.js", "assets/media.js", "assets/parser.js", "assets/data.js", "assets/app.js"]:
    index = index.replace(
        f'<script src="{path}"></script>',
        "<script>\n" + scripts[["assets/icons.js", "assets/media.js", "assets/parser.js", "assets/data.js", "assets/app.js"].index(path)]
        .replace("</script", "<\\/script") + "\n</script>"
    )

# 单文件版本不需要 service worker / manifest
index = index.replace(
    "  <noscript>",
    "  <noscript>"
)

out = ROOT / "轻账-离线版.html"
out.write_text(index, encoding="utf-8")
print(f"built {out.name}: {out.stat().st_size / 1024:.1f} KB")
