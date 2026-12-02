"""Assemble the single-file offline trainer from the pinned upstream resources and src."""
import argparse
import gzip
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
UPSTREAM = ROOT / "vendor" / "upstream-e5dbb6a.html.gz"
# Script order in the pinned upstream release supplies dependencies for the editable modules.
UPSTREAM_MODULES = (
    "sim", "materials", "render", "depth", "pako", "regions", "retail-world",
    "retail-props", "map-art", "atlas", "hands", "viewmodel", "cover-faces",
    "terrain", "courses", "maps", "world", "audio", "controls", "ping", "aim", "round", "app",
)
SOURCES = {"sim", "controls", "round", "gamepad", "history", "app"}


def render():
    upstream = gzip.decompress(UPSTREAM.read_bytes()).decode("utf-8")
    bodies = re.findall(r"<script>(.*?)</script>", upstream, re.DOTALL)
    if len(bodies) != len(UPSTREAM_MODULES):
        raise ValueError("Unexpected script layout in the pinned upstream bundle")
    modules = dict(zip(UPSTREAM_MODULES, bodies))
    order = (*UPSTREAM_MODULES[:-1], "gamepad", "history", "app")
    scripts = []
    for name in order:
        body = (SRC / (name + ".js")).read_text(encoding="utf-8") if name in SOURCES else modules[name]
        scripts.append(f'<script data-module="{name}">\n{body}</script>')
    page = (SRC / "page.html").read_text(encoding="utf-8")
    css = (SRC / "history.css").read_text(encoding="utf-8")
    return page.replace("<!-- SKYNADE_HISTORY_STYLE -->", f"<style>\n{css}</style>").replace(
        "<!-- SKYNADE_SCRIPTS -->", "\n".join(scripts)
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "index.html")
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(render().encode("utf-8"))
    print(args.output)


if __name__ == "__main__":
    main()
