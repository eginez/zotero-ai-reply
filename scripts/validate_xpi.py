#!/usr/bin/env python3

from __future__ import annotations

import json
import sys
from pathlib import Path
from zipfile import ZipFile


EXPECTED_FILES = {
    "bootstrap.js",
    "manifest.json",
    "preferences.xhtml",
    "prefs.js",
    "zotero-ai-reply.js",
}


def validate_archive(path: Path) -> None:
    if not path.is_file():
        raise FileNotFoundError(f"XPI not found: {path}")

    with ZipFile(path) as archive:
        bad_member = archive.testzip()
        if bad_member:
            raise ValueError(f"Archive integrity check failed for member: {bad_member}")

        names = {name for name in archive.namelist() if not name.endswith("/")}
        if names != EXPECTED_FILES:
            missing = sorted(EXPECTED_FILES - names)
            extra = sorted(names - EXPECTED_FILES)
            problems = []
            if missing:
                problems.append("missing=" + ", ".join(missing))
            if extra:
                problems.append("extra=" + ", ".join(extra))
            raise ValueError("Unexpected XPI contents: " + "; ".join(problems))

        manifest = json.loads(archive.read("manifest.json").decode("utf-8"))
        version = manifest.get("version")
        expected_name = f"zotero-ai-reply-{version}.xpi"
        if path.name != expected_name:
            raise ValueError(f"XPI filename must match manifest version: expected {expected_name}, got {path.name}")

        if manifest.get("manifest_version") != 2:
            raise ValueError("manifest.json must declare manifest_version 2")

        zotero_app = manifest.get("applications", {}).get("zotero", {})
        if not zotero_app.get("id"):
            raise ValueError("manifest.json must declare applications.zotero.id")
        if not zotero_app.get("update_url"):
            raise ValueError("manifest.json must declare applications.zotero.update_url")


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        raise SystemExit("usage: validate_xpi.py <path-to-xpi>")
    validate_archive(Path(argv[1]).resolve())
    print(argv[1])
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
