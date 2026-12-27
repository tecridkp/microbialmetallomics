#!/usr/bin/env python3
"""Hard CI gate for the Microbial Metallomics course suite (DRAFT ONLY scaffold).

Fails (exit 1) on any of:
  * credentialMode other than "ics_completion" (catalog, lesson sources, generated pages, API libs)
  * prohibited CME/CEU claims: pending CME/CEU, CME/CEU Upgrade Track, eligible for AMA PRA
    Category 1 Credit, 'accredited' outside the locked disclosure, accreditor names or logos
    (ACCME, AMA, CDR, ANCC, ACPE, NANP, BCNS), retroactive or projected credit promises
  * the verbatim Section 4.1 disclosure missing from any public course page
  * answer keys or rationales in client-side JS or public static files
  * em dashes (U+2014) or en dashes (U+2013)
  * bare ORCID digits
  * partner* wording
  * banned certification tags (standing P0 social QA gate pattern)
  * bracket-with-a-dot motifs, decorative arrows, internal QA scaffolding
  * any change to the 9 existing /volume-*/download rewrites in vercel.json
  * generated pages that are stale relative to course-src

Usage: python3 tools/check_courses.py [--root DIR]
"""
from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import sys
from pathlib import Path

EXPECTED_MODE = "ics_completion"
DISCLOSURE_HEADING = "ICS Certificate of Completion"
DISCLOSURE_P1 = "This course is for educational and scientific research purposes only and does not constitute medical advice, diagnosis, or treatment. Complete all required lessons, score at least 80% on the post-test, and submit the learner evaluation to receive an Institute of Contaminant Standards Certificate of Completion."
DISCLOSURE_P2 = "This course offers no CME, CEU, or other accredited continuing education credit. Completion cannot be converted to credit later. Any future accredited offering will require formal provider approval and separate enrollment and completion under the approved provider's terms."
DISCLOSURE_HTML = (
    '<aside class="course-disclosure" id="ics-completion-disclosure" aria-labelledby="ics-disclosure-h">\n'
    '<p class="course-disclosure-title" id="ics-disclosure-h"><strong>' + DISCLOSURE_HEADING + "</strong></p>\n"
    "<p>" + DISCLOSURE_P1 + "</p>\n"
    "<p><strong>This course offers no CME, CEU, or other accredited continuing education credit.</strong>"
    " Completion cannot be converted to credit later. Any future accredited offering will require formal provider approval and separate enrollment and completion under the approved provider's terms.</p>\n"
    "</aside>\n"
)

PUBLIC_PAGES = [
    "courses.html",
    "courses/foundations.html",
    "courses/clinical-translational.html",
    "courses/systems-disease-signatures.html",
    "courses/research-seminar.html",
    "courses/foundations/lesson-1.html",
    "courses/clinical-translational/lesson-1.html",
    "courses/systems-disease-signatures/lesson-1.html",
    "courses/research-seminar/lesson-1.html",
    "courses/portal.html",
    "courses/verify.html",
]

VOLUME_REWRITES = [
    ("/volume-1/download", "/api/volume-1-download"),
    ("/volume-7/download", "/api/volume-7-download"),
    ("/volume-5/download", "/api/volume-5-download"),
    ("/volume-8/download", "/api/volume-8-download"),
    ("/volume-2/download", "/api/volume-2-download"),
    ("/volume-4/download", "/api/volume-4-download"),
    ("/volume-11/download", "/api/volume-11-download"),
    ("/volume-9/download", "/api/volume-9-download"),
    ("/volume-10/download", "/api/volume-10-download"),
]
COURSES_REWRITE = ("/api/courses/:action", "/api/courses?action=:action")

PROHIBITED = [
    ("pending CME", re.compile(r"pending\s+CME", re.I)),
    ("pending CEU", re.compile(r"pending\s+CEU", re.I)),
    ("CME/CEU Upgrade Track", re.compile(r"CME\s*/\s*CEU\s+upgrade", re.I)),
    ("eligible for AMA PRA Category 1 Credit", re.compile(r"eligible\s+for\s+AMA|AMA\s+PRA", re.I)),
    ("accredited (outside locked disclosure)", re.compile(r"accredit", re.I)),
    ("accreditor name or logo", re.compile(r"\b(ACCME|ANCC|ACPE|NANP|BCNS|CBNS)\b|\bAMA\b|\bCDR\b")),
    ("retroactive credit promise", re.compile(r"retroactiv", re.I)),
    ("projected credit hours", re.compile(r"(projected|anticipated|expected)\s+(CME|CEU|CE|credit)", re.I)),
    ("continuing education credit offer", re.compile(r"(earn|receive|award(s|ed)?|offers?)\s+(up\s+to\s+)?[\d.]*\s*(CME|CEU|CNE|CPE|continuing\s+education)\s*(credit|hour)?s?", re.I)),
]
HYGIENE = [
    ("em dash U+2014", re.compile("\u2014")),
    ("en dash U+2013", re.compile("\u2013")),
    ("bare ORCID digits", re.compile(r"\d{4}-\d{4}-\d{4}-\d{3}[\dX]")),
    ("partner* wording", re.compile(r"partner", re.I)),
    ("banned certification tag", re.compile("certif" + "ied.?pa" + "leo|pa" + "leo.?certif" + "ied|ke" + "to.?certif" + "ied", re.I)),
    ("bracket-with-a-dot motif", re.compile(r"\[\s*[.\u00b7\u2022]\s*\]")),
    ("decorative arrow", re.compile("[\u2190-\u21ff\u2794-\u27bf\u2b00-\u2bff]")),
    ("internal QA scaffolding", re.compile(r"Evidence Grade and Scope Guardrails|\bTHIN\b|Crossref verification count")),
]
ANSWER_KEY_PATTERNS = [
    ("answer key field", re.compile(r'"(answer|answers|correct|correctOption|correctAnswer|answerKey|answer_key|rationale|rationales)"\s*:', re.I)),
    ("answer key attribute", re.compile(r"data-(answer|correct|correct-option|answer-key)\b", re.I)),
    ("key.json reference", re.compile(r"key\.json", re.I)),
    ("private key path", re.compile(r"courses/keys/", re.I)),
]
TEXT_SUFFIXES = {".html", ".css", ".js", ".cjs", ".mjs", ".json", ".md", ".txt", ".in", ".xml", ".svg", ".csv"}


def visible_text(source: str) -> str:
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", source, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def course_files(root: Path):
    files = []
    for base in ["courses", "course-src", "api/_course-lib"]:
        d = root / base
        if d.is_dir():
            files.extend(p for p in d.rglob("*") if p.is_file())
    for f in ["courses.html", "assets/courses.css", "assets/courses.js", "api/courses.js", "assets/courses-study.js", "assets/courses-study-1-1.json"]:
        if (root / f).is_file():
            files.append(root / f)
    return sorted(set(files))


def public_files(root: Path):
    files = []
    d = root / "courses"
    if d.is_dir():
        files.extend(p for p in d.rglob("*") if p.is_file())
    for f in ["courses.html", "assets/courses.css", "assets/courses.js", "assets/courses-study.js", "assets/courses-study-1-1.json"]:
        if (root / f).is_file():
            files.append(root / f)
    return sorted(files)


def strip_disclosure(text: str) -> str:
    text = text.replace(DISCLOSURE_HTML, " ")
    # JSON-LD and API strings carry the disclosure as plain text; remove those verbatim copies too.
    for piece in (DISCLOSURE_P1, DISCLOSURE_P2, DISCLOSURE_HEADING + " " + DISCLOSURE_P1 + " " + DISCLOSURE_P2):
        text = text.replace(piece, " ")
        text = text.replace(json.dumps(piece)[1:-1], " ")
    text = text.replace("This course offers no CME, CEU, or other accredited continuing education credit.", " ")
    return text


def check(root: Path) -> list[str]:
    errors: list[str] = []

    def err(path, msg):
        rel = path.relative_to(root).as_posix() if isinstance(path, Path) else str(path)
        errors.append(rel + ": " + msg)

    # 1. credentialMode lock
    cat_path = root / "course-src" / "catalog.json"
    catalog = None
    if not cat_path.is_file():
        err(cat_path, "missing course-src/catalog.json")
    else:
        try:
            catalog = json.loads(cat_path.read_text(encoding="utf-8"))
        except ValueError as exc:
            err(cat_path, "invalid JSON: " + str(exc))
    if catalog is not None:
        if catalog.get("credentialMode") != EXPECTED_MODE:
            err(cat_path, "credentialMode must be 'ics_completion', found " + repr(catalog.get("credentialMode")))
        d = catalog.get("disclosure") or {}
        if d.get("heading") != DISCLOSURE_HEADING or d.get("paragraphs") != [DISCLOSURE_P1, DISCLOSURE_P2]:
            err(cat_path, "catalog disclosure differs from the locked Section 4.1 text")
        tiers = {t.get("id"): t for t in catalog.get("tiers", [])}
        want = {
            "foundations": ("/courses/foundations", 249, 349, True),
            "clinical-translational": ("/courses/clinical-translational", 495, 695, False),
            "systems-disease-signatures": ("/courses/systems-disease-signatures", 795, 1095, False),
            "research-seminar": ("/courses/research-seminar", 1295, 1695, False),
        }
        if list(tiers) != list(want):
            err(cat_path, "catalog must list the 4 tiers in order: " + ", ".join(want))
        for tid, (slug, f, s, purch) in want.items():
            t = tiers.get(tid)
            if not t:
                continue
            if t.get("slug") != slug:
                err(cat_path, tid + " slug must be " + slug)
            if (t.get("priceFoundingUsd"), t.get("priceStandardUsd")) != (f, s):
                err(cat_path, tid + " prices must be $%d / $%d" % (f, s))
            if bool(t.get("purchasable")) != purch:
                err(cat_path, tid + " purchasable must be " + str(purch).lower())
        b = catalog.get("bundle") or {}
        if (b.get("priceFoundingUsd"), b.get("priceStandardUsd")) != (2195, 2995):
            err(cat_path, "bundle prices must be $2,195 / $2,995")

    mode_re = re.compile(r"credentialMode[\"']?\s*[:=]\s*[\"']([^\"']+)[\"']")
    for p in course_files(root):
        if p.suffix not in TEXT_SUFFIXES:
            continue
        text = p.read_text(encoding="utf-8", errors="replace")
        for m in mode_re.finditer(text):
            if m.group(1) != EXPECTED_MODE:
                err(p, "credentialMode " + repr(m.group(1)) + " is not 'ics_completion'")

    # 2. prohibited claims and hygiene across every course file
    for p in course_files(root):
        if p.suffix not in TEXT_SUFFIXES:
            rel = p.relative_to(root).as_posix()
            if rel.startswith("api/_course-lib/assets/") and p.suffix in {".ttf", ".z", ".png"} or rel == "api/_course-lib/assets/ics-logo.dim":
                continue
            errors.append(p.relative_to(root).as_posix() + ": unexpected binary file in course tree (manual review required)")
            continue
        text = p.read_text(encoding="utf-8", errors="replace")
        scan = strip_disclosure(text)
        for label, rx in PROHIBITED:
            for m in rx.finditer(scan):
                line = scan.count("\n", 0, m.start()) + 1
                err(p, "prohibited claim (%s): %r near line %d" % (label, m.group(0), line))
        for label, rx in HYGIENE:
            scanned = text
            if label == "bare ORCID digits":
                # Machine-readable site-identity JSON-LD may carry the ORCID identifier.
                # Visible rendered text must still contain zero bare ORCID digits.
                scanned = re.sub(r"<script\b[^>]*application/ld[+]json[^>]*>.*?</script>", " ", text, flags=re.S | re.I)
                if p.suffix == ".in" and "site-identity" in p.name:
                    scanned = ""
            hits = rx.findall(scanned)
            if hits:
                err(p, "%s: %d occurrence(s)" % (label, len(hits)))

    # 3. verbatim disclosure on every public course page
    for rel in PUBLIC_PAGES:
        p = root / rel
        if not p.is_file():
            err(p, "missing public course page")
            continue
        text = p.read_text(encoding="utf-8")
        if text.count(DISCLOSURE_HTML) != 1:
            err(p, "verbatim Section 4.1 disclosure block must appear exactly once (found %d)" % text.count(DISCLOSURE_HTML))
        vt = visible_text(text)
        if DISCLOSURE_P1 not in vt or DISCLOSURE_P2 not in vt:
            err(p, "visible disclosure text does not match Section 4.1 verbatim")

    # 4. answer keys never in client-side JS or public static files
    for p in public_files(root):
        text = p.read_text(encoding="utf-8", errors="replace")
        for label, rx in ANSWER_KEY_PATTERNS:
            if rx.search(text):
                err(p, label + " found in public file")
        if p.suffix == ".json" and "key" in p.name.lower():
            err(p, "key file must not be public")
    for p in (root / "course-src").rglob("*") if (root / "course-src").is_dir() else []:
        if p.is_file() and (p.name == "key.json" or "answer" in p.name.lower()):
            err(p, "answer keys belong in private Blob, not in course-src")

    # 5. vercel.json route preservation
    vpath = root / "vercel.json"
    try:
        v = json.loads(vpath.read_text(encoding="utf-8"))
        rewrites = [(r.get("source"), r.get("destination")) for r in v.get("rewrites", [])]
        vol = [r for r in rewrites if r[0] and r[0].startswith("/volume-")]
        if vol != VOLUME_REWRITES:
            err(vpath, "the 9 existing /volume-*/download rewrites changed: " + repr(vol))
        if COURSES_REWRITE not in rewrites:
            err(vpath, "missing rewrite /api/courses/:action -> /api/courses?action=:action")
        if not v.get("cleanUrls"):
            err(vpath, "cleanUrls must stay enabled")
    except (OSError, ValueError) as exc:
        err(vpath, "cannot read vercel.json: " + str(exc))

    # 6. generated pages are current
    build = root / "tools" / "build_courses.py"
    if build.is_file():
        res = subprocess.run([sys.executable, str(build), "--root", str(root), "--check"], capture_output=True, text=True)
        if res.returncode:
            err(build, "generated course files are stale: " + (res.stdout + res.stderr).strip())
    else:
        err(build, "missing tools/build_courses.py")
    return errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = ap.parse_args()
    root = args.root.resolve()
    errors = check(root)
    print("Course suite gate: checked %d public pages and %d course files." % (len(PUBLIC_PAGES), len(course_files(root))))
    print("Errors: %d." % len(errors))
    for e in errors:
        print("ERROR " + e)
    print("PASS" if not errors else "FAIL")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
