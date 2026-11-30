# -*- coding: utf-8 -*-
"""生成不含任何个人账单的「日历版」示范 App。"""
from pathlib import Path
import re
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
index = (ROOT / "index.html").read_text(encoding="utf-8")
css = (ROOT / "assets/styles.css").read_text(encoding="utf-8")
scripts = {
    "assets/icons.js": (ROOT / "assets/icons.js").read_text(encoding="utf-8"),
    "assets/media.js": (ROOT / "assets/media.js").read_text(encoding="utf-8"),
    "assets/parser.js": (ROOT / "assets/parser.js").read_text(encoding="utf-8"),
    "assets/data.js": (ROOT / "assets/data.js").read_text(encoding="utf-8").replace(
        'const STORAGE_KEY = "qz_state_v1";',
        'const STORAGE_KEY = "qz_calendar_demo_v1";'
    ),
    "assets/app.js": (ROOT / "assets/app.js").read_text(encoding="utf-8"),
}
icon_svg = (ROOT / "icons/icon.svg").read_text(encoding="utf-8").strip()
icon_data = "data:image/svg+xml;charset=utf-8," + quote(icon_svg, safe="")
index = re.sub(r'\s*<link rel="manifest"[^>]*>', "", index)
index = re.sub(r'\s*<link rel="icon"[^>]*>', "", index)
index = re.sub(r'\s*<link rel="apple-touch-icon"[^>]*>', "", index)
index = index.replace("</title>", "</title>\n  <link rel=\"icon\" href=\"" + icon_data + "\">")
index = index.replace("<title>轻账 · 大学生记账</title>", "<title>轻账 · 日历版示范</title>")
index = index.replace('<link rel="stylesheet" href="assets/styles.css">', "<style>\n" + css + "\n</style>")

seed = """<script>
try {
  var key = 'qz_calendar_demo_v1';
  if (!localStorage.getItem(key)) {
    localStorage.setItem(key, JSON.stringify(QZ.data.seedCalendarDemo()));
  }
} catch (e) { console.warn('日历示范初始化失败', e); }
</script>"""

for path in ["assets/icons.js", "assets/media.js", "assets/parser.js", "assets/data.js", "assets/app.js"]:
    block = "<script>\n" + scripts[path].replace("</script", "<\\/script") + "\n</script>"
    if path == "assets/app.js":
        block = seed + "\n" + block
    index = index.replace(f'<script src="{path}"></script>', block)

out = ROOT / "轻账-日历版-示范.html"
out.write_text(index, encoding="utf-8")
print(f"built {out.name}: {out.stat().st_size / 1024:.1f} KB")
