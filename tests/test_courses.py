#!/usr/bin/env python3
"""Tests for tools/build_courses.py and tools/check_courses.py, including negative CI cases. DRAFT ONLY."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = [
    "courses.html", "courses/foundations.html", "courses/clinical-translational.html",
    "courses/systems-disease-signatures.html", "courses/research-seminar.html",
    "courses/foundations/lesson-1.html", "courses/clinical-translational/lesson-1.html",
    "courses/systems-disease-signatures/lesson-1.html", "courses/research-seminar/lesson-1.html",
    "courses/portal.html", "courses/verify.html",
]


def run(script, root, *args):
    return subprocess.run([sys.executable, str(ROOT / "tools" / script), "--root", str(root), *args], capture_output=True, text=True)


class CourseBuildTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="mm-courses-"))
        self.repo = self.tmp / "repo"
        shutil.copytree(ROOT, self.repo, ignore=shutil.ignore_patterns(".git", "node_modules", "__pycache__"))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def check(self):
        return run("check_courses.py", self.repo)

    def edit(self, rel, old, new, count=1):
        p = self.repo / rel
        s = p.read_text(encoding="utf-8")
        self.assertIn(old, s, rel + " lacks " + repr(old))
        p.write_text(s.replace(old, new, count), encoding="utf-8")

    def assertFails(self, needle):
        r = self.check()
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn(needle, r.stdout)

    # ---- positive ----
    def test_build_generates_all_pages_deterministically(self):
        for rel in PAGES + ["assets/courses.css", "assets/courses.js"]:
            (self.repo / rel).unlink()
        r = run("build_courses.py", self.repo)
        self.assertEqual(r.returncode, 0, r.stderr)
        for rel in PAGES:
            self.assertTrue((self.repo / rel).is_file(), rel)
            self.assertEqual((self.repo / rel).read_text(encoding="utf-8"), (ROOT / rel).read_text(encoding="utf-8"), rel + " not deterministic")
        self.assertEqual(run("build_courses.py", self.repo, "--check").returncode, 0)

    def test_clean_tree_passes_gate(self):
        r = self.check()
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("PASS", r.stdout)

    def test_build_refuses_wrong_credential_mode(self):
        p = self.repo / "course-src/catalog.json"
        c = json.loads(p.read_text())
        c["credentialMode"] = "cme_pending"
        p.write_text(json.dumps(c))
        r = run("build_courses.py", self.repo)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("ics_completion", r.stderr + r.stdout)

    def test_public_pages_have_design_language_and_noindex_portal_verify(self):
        for rel in PAGES:
            s = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn('<html lang="en-US">', s)
            self.assertIn('class="site-header"', s)
            self.assertIn('class="site-footer"', s)
        for rel in ("courses/portal.html", "courses/verify.html"):
            self.assertIn('<meta name="robots" content="noindex,nofollow">', (ROOT / rel).read_text(encoding="utf-8"))

    def test_tier_states_and_prices_render(self):
        hub = (ROOT / "courses.html").read_text(encoding="utf-8")
        for price in ("$249", "$349", "$495", "$695", "$795", "$1,095", "$1,295", "$1,695", "$2,195", "$2,995"):
            self.assertIn(price, hub)
        self.assertIn("data-course-checkout", (ROOT / "courses/foundations.html").read_text(encoding="utf-8"))
        for rel in ("courses/clinical-translational.html", "courses/systems-disease-signatures.html"):
            s = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn('data-course-form="waitlist"', s)
            self.assertNotIn("data-course-checkout", s)
        s = (ROOT / "courses/research-seminar.html").read_text(encoding="utf-8")
        self.assertIn('data-course-form="application"', s)
        self.assertNotIn("data-course-checkout", s)

    def test_lesson_citations_use_verified_volume_dois(self):
        verified = {"10.83376/mm.v1", "10.83376/mm.v1.ch1", "10.83376/mm.v1.ch5", "10.83376/mm.v1.ch6", "10.83376/mm.v1.ch8",
                    "10.83376/mm.v1.ch9", "10.83376/mm.v2", "10.83376/mm.v2.ch1", "10.83376/mm.v11", "10.83376/mm.v11.ch1"}
        import re
        for tid in ("foundations", "clinical-translational", "systems-disease-signatures", "research-seminar"):
            lesson = json.loads((ROOT / "course-src/lessons" / (tid + ".json")).read_text())
            for ref in lesson["references"]:
                self.assertIn(ref["doi"], verified)
            page = (ROOT / "courses" / tid / "lesson-1.html").read_text()
            for doi in re.findall(r"doi\.org/(10\.83376/[^\"<]+)", page):
                self.assertIn(doi, verified)

    # ---- negative CI cases ----
    def test_negative_wrong_credential_mode_in_catalog(self):
        self.edit("course-src/catalog.json", '"credentialMode": "ics_completion"', '"credentialMode": "cme_ready"')
        self.assertFails("credentialMode must be 'ics_completion'")

    def test_negative_wrong_credential_mode_in_api_lib(self):
        p = self.repo / "api/_course-lib/stripe.cjs"
        p.write_text(p.read_text() + "\nconst x = { credentialMode: 'accredited_track' };\n")
        self.assertFails("is not 'ics_completion'")

    def test_negative_pending_cme(self):
        self.edit("courses/foundations.html", "</h1>", "</h1><p>Pending CME approval.</p>")
        self.assertFails("pending CME")

    def test_negative_pending_ceu(self):
        self.edit("courses.html", "</h1>", "</h1><p>pending CEU</p>")
        self.assertFails("pending CEU")

    def test_negative_upgrade_track(self):
        self.edit("courses.html", "</h1>", "</h1><p>CME/CEU Upgrade Track</p>")
        self.assertFails("CME/CEU Upgrade Track")

    def test_negative_ama_pra(self):
        self.edit("courses.html", "</h1>", "</h1><p>Eligible for AMA PRA Category 1 Credit</p>")
        self.assertFails("AMA PRA")

    def test_negative_accredited_outside_disclosure(self):
        self.edit("courses/clinical-translational.html", "</h1>", "</h1><p>An accredited course.</p>")
        self.assertFails("accredited (outside locked disclosure)")

    def test_negative_accreditor_logo(self):
        self.edit("courses.html", "</h1>", "</h1><img src=\"/assets/favicon.svg\" alt=\"ACCME logo\">")
        self.assertFails("accreditor name or logo")

    def test_negative_retroactive_credit(self):
        self.edit("courses.html", "</h1>", "</h1><p>Credit may be granted retroactively.</p>")
        self.assertFails("retroactive credit promise")

    def test_negative_missing_disclosure(self):
        self.edit("courses/verify.html", "This course offers no CME, CEU,", "This course offers no CME,")
        self.assertFails("verbatim Section 4.1 disclosure")

    def test_negative_altered_disclosure_wording(self):
        self.edit("courses/portal.html", "Completion cannot be converted to credit later.", "Completion cannot be converted later.")
        self.assertFails("verbatim Section 4.1 disclosure")

    def test_negative_answer_key_in_client_js(self):
        p = self.repo / "assets/courses.js"
        p.write_text(p.read_text() + "\nvar KEY = {\"fx1\": {\"answer\": \"b\"}};\n")
        self.assertFails("answer key field")

    def test_negative_answer_key_in_public_page(self):
        self.edit("courses/portal.html", "</article>", "<script type=\"application/json\">{\"rationale\": \"x\"}</script></article>")
        self.assertFails("answer key field")

    def test_negative_em_dash(self):
        self.edit("courses.html", "</h1>", "</h1><p>a \u2014 b</p>")
        self.assertFails("em dash")

    def test_negative_en_dash(self):
        self.edit("courses.html", "</h1>", "</h1><p>a \u2013 b</p>")
        self.assertFails("en dash")

    def test_negative_bare_orcid(self):
        self.edit("courses.html", "</h1>", "</h1><p>0000-0002-2348-7259</p>")
        self.assertFails("bare ORCID digits")

    def test_negative_partner_wording(self):
        self.edit("courses.html", "</h1>", "</h1><p>Our partners</p>")
        self.assertFails("partner* wording")

    def test_negative_paleo_keto_tag(self):
        self.edit("courses.html", "</h1>", "</h1><p>#" + "Paleo" + "Certified</p>")
        self.assertFails("banned certification tag")

    def test_negative_volume_rewrite_removed(self):
        p = self.repo / "vercel.json"
        v = json.loads(p.read_text())
        v["rewrites"] = [r for r in v["rewrites"] if r["source"] != "/volume-4/download"]
        p.write_text(json.dumps(v, indent=2))
        self.assertFails("/volume-*/download rewrites changed")

    def test_negative_volume_rewrite_retargeted(self):
        self.edit("vercel.json", '"/api/volume-9-download"', '"/api/volume-9-download-v2"')
        self.assertFails("/volume-*/download rewrites changed")

    def test_negative_stale_generated_page(self):
        self.edit("courses.html", "Course suite", "Course suite ")
        self.assertFails("stale")

    def test_negative_price_change(self):
        self.edit("course-src/catalog.json", '"priceFoundingUsd": 249', '"priceFoundingUsd": 199')
        self.assertFails("prices must be")


if __name__ == "__main__":
    unittest.main()
