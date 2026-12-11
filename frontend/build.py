"""Builds the single-file app: app.html + core.js + planner.js → server/static/FindBus.html (and dist/FindBus.html).
Run:  python frontend/build.py"""
import pathlib

d = pathlib.Path(__file__).resolve().parent
code = (d / "core.js").read_text(encoding="utf-8") + "\n" + (d / "planner.js").read_text(encoding="utf-8")
html = (d / "app.html").read_text(encoding="utf-8")
assert "/*__CORE__*/" in html and "</script" not in code
out = html.replace("/*__CORE__*/", code)
for target in (d.parent / "server" / "static", d.parent / "dist"):
    target.mkdir(exist_ok=True)
    (target / "FindBus.html").write_text(out, encoding="utf-8")
print(f"built {len(out):,} chars → server/static/FindBus.html and dist/FindBus.html")
