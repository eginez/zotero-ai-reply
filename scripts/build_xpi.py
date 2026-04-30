#!/usr/bin/env python3

from __future__ import annotations

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
MANIFEST = ROOT / "manifest.json"
PACKAGE_FILES = [
    "bootstrap.js",
    "manifest.json",
    "preferences.xhtml",
    "prefs.js",
    "zotero-ai-reply.js",
]


def main() -> int:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    version = manifest["version"]
    package_name = f"zotero-ai-reply-{version}.xpi"

    DIST.mkdir(exist_ok=True)
    output_path = DIST / package_name
    if output_path.exists():
        output_path.unlink()

    missing = [name for name in PACKAGE_FILES if not (ROOT / name).is_file()]
    if missing:
        raise FileNotFoundError(f"Missing package files: {', '.join(missing)}")

    with ZipFile(output_path, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name in PACKAGE_FILES:
            archive.write(ROOT / name, arcname=name)

    print(output_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
