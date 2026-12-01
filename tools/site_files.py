"""Recognize static verification files that are served without page markup."""

from pathlib import Path
import re


def is_google_verification(path: Path, root: Path) -> bool:
    return (
        path.parent == root
        and re.fullmatch(r"google[0-9a-f]{16}\.html", path.name) is not None
        and path.read_text(encoding="utf-8").strip() == f"google-site-verification: {path.name}"
    )
