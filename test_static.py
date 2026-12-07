"""Dependency-free smoke checks for the distributable plugin files."""

import json
from pathlib import Path


ROOT = Path(__file__).parent
manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
assert manifest["id"] == "notionlike"
assert manifest["name"] == "Notionlike"

source = (ROOT / "main.js").read_text(encoding="utf-8")
for required in ("class NotionlikePlugin extends Plugin", "rangeForLine", "moveRange", "module.exports"):
    assert required in source, required

styles = (ROOT / "styles.css").read_text(encoding="utf-8")
assert ".notionlike-selected" in styles
assert "::before" in styles

print("Notionlike static smoke checks passed")
