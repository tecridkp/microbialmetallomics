#!/usr/bin/env python3
"""Build the Microbial Metallomics course pages deterministically from course-src/.

DRAFT ONLY scaffold for Order 2026-12-26-p0-microbial-metallomics-courses-dec30.

Outputs (cleanUrls routes in parentheses):
  courses.html                                     (/courses)
  courses/<tier>.html                              (/courses/<tier>)            x4
  courses/<tier>/lesson-1.html                     (/courses/<tier>/lesson-1)   x4
  courses/portal.html                              (/courses/portal, noindex)
  courses/verify.html                              (/courses/verify, noindex)
  assets/courses.css, assets/courses.js

Usage:
  python3 tools/build_courses.py            # write pages into the repository root
  python3 tools/build_courses.py --check    # exit 1 if any generated file is stale
  python3 tools/build_courses.py --root DIR # build into another checkout
"""
from __future__ import annotations

import argparse
import html
import json
import sys
from pathlib import Path

ORIGIN = "https://microbialmetallomics.com"
EXPECTED_MODE = "ics_completion"
TIER_IDS = ["foundations", "clinical-translational", "systems-disease-signatures", "research-seminar"]


def esc(value) -> str:
    return html.escape(str(value), quote=False).replace(chr(34), "&quot;")


def money(n) -> str:
    return "${:,}".format(int(n))


def load_sources(root: Path):
    src = root / "course-src"
    catalog = json.loads((src / "catalog.json").read_text(encoding="utf-8"))
    if catalog.get("credentialMode") != EXPECTED_MODE:
        raise SystemExit("build_courses: catalog credentialMode must be 'ics_completion'")
    ids = [t["id"] for t in catalog["tiers"]]
    if ids != TIER_IDS:
        raise SystemExit("build_courses: unexpected tier ids " + repr(ids))
    lessons = {tid: json.loads((src / "lessons" / (tid + ".json")).read_text(encoding="utf-8")) for tid in TIER_IDS}
    header = (src / "templates" / "site-header.html.in").read_text(encoding="utf-8")
    footer = (src / "templates" / "site-footer.html.in").read_text(encoding="utf-8")
    identity = (src / "templates" / "site-identity.html.in").read_text(encoding="utf-8").strip()
    return catalog, lessons, header, footer, identity


def disclosure_html(catalog) -> str:
    d = catalog["disclosure"]
    p1, p2 = d["paragraphs"]
    lead = d["boldLead"]
    if not p2.startswith(lead):
        raise SystemExit("build_courses: disclosure boldLead must start paragraph 2")
    rest = p2[len(lead):]
    return (
        '<aside class="course-disclosure" id="ics-completion-disclosure" aria-labelledby="ics-disclosure-h">\n'
        '<p class="course-disclosure-title" id="ics-disclosure-h"><strong>' + esc(d["heading"]) + "</strong></p>\n"
        "<p>" + esc(p1) + "</p>\n"
        "<p><strong>" + esc(lead) + "</strong>" + esc(rest) + "</p>\n"
        "</aside>\n"
    )


def disclosure_text(catalog) -> str:
    d = catalog["disclosure"]
    return d["heading"] + " " + " ".join(d["paragraphs"])


def course_node(catalog, t, provider) -> dict:
    node = {
        "@type": "Course",
        "@id": ORIGIN + t["slug"] + "#course",
        "name": t["title"],
        "url": ORIGIN + t["slug"],
        "description": "Tier %d (%s): %s. %d contact hours. " % (t["tier"], t["level"], t["title"], t["contactHours"]) + disclosure_text(catalog),
        "inLanguage": "en-US",
        "provider": provider,
        "educationalLevel": t["level"],
        "teaches": [m["title"] for m in t["modules"]],
        "educationalCredentialAwarded": {
            "@type": "EducationalOccupationalCredential",
            "name": "Institute of Contaminant Standards Certificate of Completion",
            "credentialCategory": "Certificate of Completion",
            "description": "This course offers no CME, CEU, or other accredited continuing education credit.",
            "recognizedBy": provider,
        },
        "hasCourseInstance": {"@type": "CourseInstance", "courseMode": "online", "courseWorkload": "PT%dH" % t["contactHours"]},
    }
    if t["purchasable"]:
        node["offers"] = [{
            "@type": "Offer", "category": "Founding launch price", "price": "%.2f" % t["priceFoundingUsd"],
            "priceCurrency": "USD", "availability": "https://schema.org/PreOrder", "url": ORIGIN + t["slug"],
        }]
    return node


def jsonld(catalog, route: str, name: str, description: str, tier=None) -> str:
    provider = {"@type": "EducationalOrganization", "name": catalog["provider"]["name"], "url": catalog["provider"]["url"]}
    nodes = [course_node(catalog, t, provider) for t in catalog["tiers"]] if tier is None else [course_node(catalog, tier, provider)]
    if tier is None:
        nodes.append({
            "@type": "ItemList",
            "@id": ORIGIN + "/courses#tiers",
            "name": "Microbial Metallomics course tiers",
            "numberOfItems": len(catalog["tiers"]),
            "itemListElement": [
                {"@type": "ListItem", "position": t["tier"], "name": t["title"], "url": ORIGIN + t["slug"]}
                for t in catalog["tiers"]
            ],
        })
    data = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebPage", "@id": ORIGIN + route + "#webpage", "url": ORIGIN + route, "name": name,
             "description": description, "inLanguage": "en-US",
             "isPartOf": {"@type": "WebSite", "@id": ORIGIN + "/#website", "name": "Microbial Metallomics", "url": ORIGIN + "/"}},
            *nodes,
        ],
    }
    return '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=True, separators=(", ", ": ")) + "</script>\n"

IDENTITY = ""

def page(catalog, header, footer, *, route, title, description, body, robots="index,follow", tier=None, hub=False, scripts=(), identity=""):
    ld = jsonld(catalog, route, title, description, None if hub else tier) if robots.startswith("index") else ""
    extra = "".join('<script defer src="%s"></script>\n' % s for s in scripts)
    return """<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>%(title)s | Microbial Metallomics</title>
<meta name="description" content="%(desc)s">
<link rel="canonical" href="%(origin)s%(canon)s">
<meta name="robots" content="%(robots)s">
<meta name="author" content="Karen Pendergrass">
<link rel="author" href="https://microbialmetallomics.com/people/karen-pendergrass">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Microbial Metallomics">
<meta property="og:title" content="%(title)s">
<meta property="og:description" content="%(desc)s">
<meta property="og:url" content="%(origin)s%(route)s">
<link rel="icon" href="/assets/favicon.svg?v=5" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,wght@0,400;0,500;0,600;0,650;0,700;1,400;1,600&amp;family=Manrope:wght@400;500;600;650;700&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/styles.css?v=8b12b6de733d">
<link rel="stylesheet" href="/assets/editorial.css?v=27052e07384f">
<link rel="stylesheet" href="/assets/journal.css?v=29ef9462e631">
<link rel="stylesheet" href="/assets/field-tools.css?v=8c6cda1c5848">
<link rel="stylesheet" href="/assets/volume-1.css?v=64c18075c350">
<link rel="stylesheet" href="/assets/footer.css?v=2389ae71cecd">
<link rel="stylesheet" href="/assets/courses.css">
%(ld)s%(identity)s
</head>
<body>
%(header)s<main id="main-content" class="volume-page course-page">
<article class="volume-inner">
%(body)s</article>
</main>
%(footer)s<script defer src="/assets/search.js?v=2fa9d44381fc"></script>
<script defer src="/assets/main.js?v=7bdb44ef6f2f"></script>
<script defer src="/assets/editorial.js?v=fdeda47f7711"></script>
<script defer src="/assets/field-tools.js?v=99e410beed7c"></script>
%(extra)s</body>
</html>
""" % {"title": esc(title), "desc": esc(description), "origin": ORIGIN, "route": route, "canon": route, "robots": robots,
       "ld": ld, "identity": identity, "header": header, "body": body, "footer": footer, "extra": extra}


def price_block(t) -> str:
    return (
        '<dl class="course-price">'
        "<div><dt>Founding launch price</dt><dd>" + money(t["priceFoundingUsd"]) + "</dd></div>"
        "<div><dt>Standard price from February 1, 2027</dt><dd>" + money(t["priceStandardUsd"]) + "</dd></div>"
        "<div><dt>Contact hours</dt><dd>" + str(t["contactHours"]) + "</dd></div>"
        "</dl>\n"
    )


def enrollment_label(t) -> str:
    if t["purchasable"]:
        return "Open for enrollment"
    return "Cohort application" if t["enrollment"] == "application" else "Waitlist open"


def tier_meta(t) -> str:
    rows = [
        ("Level", "Tier %d, %s" % (t["tier"], t["level"])),
        ("Audience", t["audience"]),
        ("Prerequisite", t["prerequisite"]),
        ("Mapped volumes", ", ".join(t["mappedVolumes"])),
        ("Availability", t["dec30State"]),
    ]
    return '<dl class="course-meta">' + "".join("<div><dt>%s</dt><dd>%s</dd></div>" % (esc(k), esc(v)) for k, v in rows) + "</dl>\n"


def syllabus_html(t) -> str:
    items = []
    for m in t["modules"]:
        srcs = " ".join('<a class="volume-doi" href="https://doi.org/%s">%s</a>' % (esc(d), esc(d)) for d in m.get("sources", []))
        preview = ' <a href="%s">Free Lesson 1 preview</a>' % t["lesson1"] if m.get("freePreview") else ""
        note = ' <span class="course-note">%s</span>' % esc(m["note"]) if m.get("note") else ""
        summary = '<p class="course-module-summary">%s</p>' % esc(m["summary"]) if m.get("summary") else ""
        items.append(
            '<li class="volume-toc-chapter" id="module-%s"><span class="n">%s</span> <div class="course-module-body"><span class="course-module-title">%s</span>%s%s%s%s</div></li>'
            % (esc(m["id"].replace(".", "-")), esc(m["id"]), esc(m["title"]), preview, note, summary,
               '<div class="volume-toc-links">%s</div>' % srcs if srcs else "")
        )
    cap = '<p class="course-capstone"><strong>Capstone:</strong> %s</p>\n' % esc(t["capstone"]) if t.get("capstone") else ""
    return '<ol class="volume-toc course-syllabus">\n' + "\n".join(items) + "\n</ol>\n" + cap


def intake_form(t) -> str:
    application = t["enrollment"] == "application"
    kind = "application" if application else "waitlist"
    heading = "Apply for the research cohort" if application else "Join the waitlist"
    intro = ("Submit a cohort application. Applications are reviewed before any enrollment opens; submitting an application does not enroll you or charge you."
             if application else
             "Ask to be notified when enrollment opens for this tier. Joining the waitlist does not enroll you or charge you.")
    background = ""
    if application:
        background = '<label for="%s-background">Research background and proposed focus</label>\n<textarea id="%s-background" name="background" rows="5" maxlength="2000"></textarea>\n' % (kind, kind)
    return """<section class="volume-section course-intake" aria-labelledby="intake-h" id="intake">
<h2 id="intake-h">%(heading)s</h2>
<p>%(intro)s</p>
<form class="course-form" data-course-form="%(kind)s" data-tier="%(tier)s" action="/api/courses" method="post">
<input type="hidden" name="action" value="%(kind)s">
<label for="%(kind)s-name">Full name</label>
<input id="%(kind)s-name" name="name" type="text" autocomplete="name" maxlength="120" required>
<label for="%(kind)s-email">Email address</label>
<input id="%(kind)s-email" name="email" type="email" autocomplete="email" maxlength="254" required>
<label for="%(kind)s-role">Professional or academic role (optional)</label>
<input id="%(kind)s-role" name="role" type="text" maxlength="160">
%(background)s<div class="course-hp" aria-hidden="true"><label for="%(kind)s-company">Company</label><input id="%(kind)s-company" name="company" type="text" tabindex="-1" autocomplete="off"></div>
<label class="course-check"><input id="%(kind)s-consent" name="consent" type="checkbox" required> I agree to be contacted about this course tier.</label>
<button class="volume-btn volume-btn-primary" type="submit">%(button)s</button>
<p class="course-form-status" role="status" aria-live="polite"></p>
</form>
</section>
""" % {"heading": heading, "intro": intro, "kind": kind, "tier": t["id"], "background": background,
       "button": "Submit application" if application else "Join the waitlist"}


def tier_actions(catalog, t) -> str:
    if t["purchasable"]:
        addon = catalog["pricing"]["companionTextbookAddOnUsd"]
        return """<div class="course-enroll" data-course-checkout data-tier="%(id)s">
<p class="volume-actions">
<button class="volume-btn volume-btn-primary" type="button" data-checkout-start>Enroll in Tier 1</button>
<a class="volume-btn volume-btn-secondary" href="%(l1)s">Read free Lesson 1</a>
<a class="volume-btn volume-btn-secondary" href="/courses/portal" data-preview-link hidden>Try the course without payment</a>
</p>
<label class="course-check"><input type="checkbox" data-checkout-addon> Add the companion digital Volume 1 textbook for %(addon)s (optional)</label>
<p class="course-form-status" role="status" aria-live="polite"></p>
<p class="volume-note">Checkout opens only after launch approval. The course is self-contained; the companion textbook is never required to complete it.</p>
</div>
""" % {"id": t["id"], "l1": t["lesson1"], "addon": money(addon)}
    label = "Apply for the cohort" if t["enrollment"] == "application" else "Join the waitlist"
    return """<p class="volume-actions">
<a class="volume-btn volume-btn-primary" href="#intake">%(label)s</a>
<a class="volume-btn volume-btn-secondary" href="%(lesson)s">Read free Lesson 1</a>
</p>
<p class="volume-note">Paid enrollment for this tier is not open yet.</p>
<p class="volume-note">Optional companion textbook add-on: add the companion digital volume ($%(retail)s retail) for $%(addon)s at checkout when enrollment opens. Standalone textbooks stay $%(retail)s. The course never requires buying a textbook.</p>
""" % {"label": label, "lesson": t["lesson1"], "retail": catalog["pricing"]["companionTextbookRetailUsd"], "addon": catalog["pricing"]["companionTextbookAddOnUsd"]}

def build_hub(catalog, header, footer) -> str:
    cards = []
    for t in catalog["tiers"]:
        cards.append("""<section class="volume-section volume-catalog-entry course-card" aria-labelledby="%(id)s-h">
<div class="volume-heading">
<p class="volume-kicker">Tier %(n)d · %(level)s · %(state)s</p>
<h2 id="%(id)s-h" class="volume-title"><a href="%(slug)s">%(title)s</a></h2>
<p class="volume-subtitle">%(hours)d contact hours</p>
</div>
%(meta)s%(price)s<p class="volume-actions">
<a class="volume-btn volume-btn-primary" href="%(slug)s">View Tier %(n)d</a>
<a class="volume-btn volume-btn-secondary" href="%(l1)s">Free Lesson 1 preview</a>
</p>
</section>
""" % {"id": t["id"], "n": t["tier"], "level": esc(t["level"]), "state": esc(enrollment_label(t)), "slug": t["slug"],
       "title": esc(t["title"]), "hours": t["contactHours"], "meta": tier_meta(t), "price": price_block(t), "l1": t["lesson1"]})
    b = catalog["bundle"]
    p = catalog["pricing"]
    seats = ", ".join("%s seats (%d%% off)" % (s["seats"], s["discountPercent"]) for s in p["multiSeatPacks"])
    body = """<div class="volume-intro">
<p class="volume-kicker">Course suite</p>
<h1 class="volume-title">Microbial Metallomics Courses</h1>
<p class="volume-subtitle">A four-tier course suite from the Institute of Contaminant Standards</p>
<p>Four tiers take learners from research literacy in microbial metallomics to original research design. Every tier offers a free Lesson 1 preview. Tier 1, Foundations of Microbial Metallomics, is the first tier to open for enrollment. Each course is self-contained, with its own workbook and readings.</p>
<p><a href="/courses/verify">Verify an ICS Certificate of Completion</a></p>
</div>
%(disc)s%(cards)s<section class="volume-section" aria-labelledby="bundle-h">
<h2 id="bundle-h">%(btitle)s</h2>
<p>%(bhours)d contact hours across all four tiers. Founding launch price %(bf)s; standard price %(bs)s from February 1, 2027. %(bnote)s.</p>
</section>
<section class="volume-section" aria-labelledby="options-h">
<h2 id="options-h">Textbook add-on and group enrollment</h2>
<p>Optional companion textbook add-on: add the companion digital volume (%(retail)s retail) for %(addon)s at checkout. Courses never require buying a textbook.</p>
<p>Institutional, clinic, and laboratory multi-seat packs are available by inquiry: %(seats)s.</p>
</section>
<section class="volume-section" aria-labelledby="how-h">
<h2 id="how-h">How completion works</h2>
<ol>
<li>Complete all required lessons.</li>
<li>Score at least 80%% on the server-graded post-test.</li>
<li>Submit the learner evaluation.</li>
<li>Receive a verifiable Institute of Contaminant Standards Certificate of Completion.</li>
</ol>
</section>
""" % {"disc": disclosure_html(catalog), "cards": "".join(cards), "btitle": esc(b["title"]), "bhours": b["contactHours"],
       "bf": money(b["priceFoundingUsd"]), "bs": money(b["priceStandardUsd"]), "bnote": esc(b["note"]),
       "retail": money(p["companionTextbookRetailUsd"]), "addon": money(p["companionTextbookAddOnUsd"]), "seats": esc(seats)}
    return page(catalog, header, footer, route="/courses", title="Microbial Metallomics Courses",
                description="Four-tier Microbial Metallomics course suite from the Institute of Contaminant Standards, with free Lesson 1 previews and ICS Certificates of Completion.",
                body=body, hub=True, identity=IDENTITY)


def build_tier(catalog, header, footer, t) -> str:
    body = """<nav class="course-breadcrumb" aria-label="Breadcrumb"><a href="/courses">Courses</a> / Tier %(n)d</nav>
<div class="volume-intro">
<p class="volume-kicker">Tier %(n)d · %(level)s · %(state)s</p>
<h1 class="volume-title">%(title)s</h1>
<p class="volume-subtitle">Microbial Metallomics course suite</p>
</div>
%(meta)s%(price)s%(actions)s%(disc)s<section class="volume-section" aria-labelledby="syllabus-h">
<h2 id="syllabus-h">Syllabus</h2>
%(syllabus)s</section>
<section class="volume-section" aria-labelledby="complete-h">
<h2 id="complete-h">Completion requirements</h2>
<p>Complete all required lessons, score at least 80%% on the post-test, and submit the learner evaluation to receive an Institute of Contaminant Standards Certificate of Completion. Post-tests are graded on the server.</p>
</section>
%(intake)s""" % {"n": t["tier"], "level": esc(t["level"]), "state": esc(enrollment_label(t)), "title": esc(t["title"]),
                 "meta": tier_meta(t), "price": price_block(t), "actions": tier_actions(catalog, t), "disc": disclosure_html(catalog),
                 "syllabus": syllabus_html(t), "intake": "" if t["purchasable"] else intake_form(t)}
    return page(catalog, header, footer, route=t["slug"], title="%s, Tier %d" % (t["title"], t["tier"]),
                description="Tier %d of the Microbial Metallomics course suite: %s. %d contact hours. Syllabus and free Lesson 1 preview." % (t["tier"], t["title"], t["contactHours"]),
                body=body, tier=t, scripts=("/assets/courses.js",), identity=IDENTITY)


def build_lesson(catalog, header, footer, t, lesson) -> str:
    refs_index = {r["doi"]: i + 1 for i, r in enumerate(lesson["references"])}
    backlinks = {i + 1: [] for i in range(len(lesson["references"]))}
    occ = {i + 1: 0 for i in range(len(lesson["references"]))}
    sections = []
    for si, s in enumerate(lesson["sections"]):
        cites = ""
        for d in s["cites"]:
            n = refs_index[d]
            occ[n] += 1
            cid = "cite-%d-%d" % (n, occ[n])
            backlinks[n].append(cid)
            cites += '<sup class="citation"><a href="#ref-%d" id="%s" role="doc-noteref">[%d]</a></sup>' % (n, cid, n)
        paras = list(s["p"])
        out = []
        for pi, p in enumerate(paras):
            out.append("<p>" + esc(p) + (cites if pi == len(paras) - 1 else "") + "</p>")
        sections.append('<section class="volume-section" aria-labelledby="sec-%d">\n<h2 id="sec-%d">%s</h2>\n%s\n</section>\n'
                        % (si + 1, si + 1, esc(s["h"]), "\n".join(out)))
    refs = []
    for i, r in enumerate(lesson["references"]):
        n = i + 1
        backs = " ".join('<a href="#%s" role="doc-backlink" aria-label="Return to citation %d, occurrence %s">Back</a>' % (cid, n, cid.rsplit("-", 1)[1]) for cid in backlinks[n])
        refs.append('<li id="ref-%d" value="%d">%s <a href="https://doi.org/%s">https://doi.org/%s</a> %s</li>'
                    % (n, n, esc(r["text"]), esc(r["doi"]), esc(r["doi"]), backs))
    objectives = "\n".join("<li>%s</li>" % esc(o) for o in lesson["objectives"])
    checks = []
    for q in lesson["check"]:
        opts = "\n".join("<li>%s</li>" % esc(o) for o in q["options"])
        checks.append('<li><p>%s</p><ol class="course-options" type="A">\n%s\n</ol></li>' % (esc(q["q"]), opts))
    workbook = "\n".join("<li>%s</li>" % esc(w) for w in lesson["workbook"])
    body = """<nav class="course-breadcrumb" aria-label="Breadcrumb"><a href="/courses">Courses</a> / <a href="%(slug)s">Tier %(n)d</a> / Lesson 1</nav>
<div class="volume-intro">
<p class="volume-kicker">Tier %(n)d · Module %(mid)s · Free Lesson 1 preview</p>
<h1 class="volume-title">%(title)s</h1>
<p class="volume-subtitle">%(tier)s</p>
</div>
%(disc)s<section class="volume-section" aria-labelledby="obj-h">
<h2 id="obj-h">Learning objectives</h2>
<ol>
%(obj)s
</ol>
</section>
%(sections)s<section class="volume-section" aria-labelledby="check-h">
<h2 id="check-h">Self-check questions</h2>
<p>Use these ungraded questions to review the lesson. Compare your reasoning with the sections above.</p>
<ol class="course-selfcheck">
%(checks)s
</ol>
</section>
<section class="volume-section course-workbook" aria-labelledby="wb-h">
<h2 id="wb-h">Sample workbook exercises</h2>
<ol>
%(wb)s
</ol>
</section>
<section class="volume-section" aria-labelledby="refs-h">
<h2 id="refs-h">References</h2>
<ol class="reference-list course-refs">
%(refs)s
</ol>
</section>
<p class="volume-actions"><a class="volume-btn volume-btn-secondary" href="%(slug)s">Back to the Tier %(n)d syllabus</a></p>
""" % {"slug": t["slug"], "n": t["tier"], "mid": esc(lesson["moduleId"]), "title": esc(lesson["title"]), "tier": esc(t["title"]),
       "disc": disclosure_html(catalog), "obj": objectives, "sections": "".join(sections), "checks": "\n".join(checks),
       "wb": workbook, "refs": "\n".join(refs)}
    return page(catalog, header, footer, route=t["lesson1"], title="%s: Free Lesson 1" % lesson["title"],
                description=lesson["description"], body=body, tier=t, identity=IDENTITY)

def build_portal(catalog, header, footer) -> str:
    t = catalog["tiers"][0]
    scale = [("5", "Strongly agree"), ("4", "Agree"), ("3", "Neutral"), ("2", "Disagree"), ("1", "Strongly disagree")]

    def radios(name):
        return "\n".join('<label class="course-check"><input type="radio" name="%s" value="%s"%s> %s</label>'
                         % (name, v, " required" if v == "5" else "", lab) for v, lab in scale)

    body = """<div class="volume-intro">
<p class="volume-kicker">Learner portal</p>
<h1 class="volume-title">Course Portal</h1>
<p class="volume-subtitle">%(tier)s</p>
</div>
%(disc)s<section class="volume-section" aria-labelledby="access-h" data-portal>
<h2 id="access-h">Access your course</h2>
<p>Open the portal from your checkout confirmation, or request a secure access link by email.</p>
<form class="course-form" data-course-form="preview-enroll" action="/api/courses" method="post" hidden>
<h3>Try the course without payment</h3>
<p>This test enrollment is available only in the review preview. Use a fictional name and an example email address. No payment is taken.</p>
<label for="preview-name">Name for the sample certificate</label>
<input id="preview-name" name="name" type="text" maxlength="120" required>
<label for="preview-email">Test email address</label>
<input id="preview-email" name="email" type="email" maxlength="254" required>
<label class="course-check"><input type="checkbox" name="companionTextbook"> Include the optional companion textbook in the test total</label>
<button class="volume-btn volume-btn-primary" type="submit">Start test enrollment</button>
<p class="course-form-status" role="status" aria-live="polite"></p>
</form>
<form class="course-form" data-course-form="review-enroll" action="/api/courses" method="post" hidden>
<h3>Review access</h3>
<p>Enter the review access code to open all Tier 1 modules, the post-test, and the certificate. No payment is taken.</p>
<label for="review-name">Name for the certificate</label>
<input id="review-name" name="name" type="text" maxlength="120" autocomplete="name" required>
<label for="review-email">Email address</label>
<input id="review-email" name="email" type="email" maxlength="254" autocomplete="email" required>
<label for="review-code">Review access code</label>
<input id="review-code" name="accessCode" type="password" maxlength="200" autocomplete="off" required>
<button class="volume-btn volume-btn-primary" type="submit">Open Tier 1 review access</button>
<p class="course-form-status" role="status" aria-live="polite"></p>
</form>
<form class="course-form" data-course-form="recover" action="/api/courses" method="post">
<input type="hidden" name="action" value="recover">
<label for="recover-email">Email address used at enrollment</label>
<input id="recover-email" name="email" type="email" autocomplete="email" maxlength="254" required>
<button class="volume-btn volume-btn-secondary" type="submit">Email me an access link</button>
<p class="course-form-status" role="status" aria-live="polite"></p>
</form>
</section>
<section class="volume-section" aria-labelledby="progress-h" data-portal-progress hidden>
<h2 id="progress-h">Your progress</h2>
<ol class="course-steps">
<li data-step="lessons">Complete all required lessons</li>
<li data-step="posttest">Score at least 80%% on the post-test</li>
<li data-step="evaluation">Submit the learner evaluation</li>
<li data-step="certificate">Receive your ICS Certificate of Completion</li>
</ol>
</section>
<section class="volume-section" aria-labelledby="modules-h" data-portal-modules hidden>
<h2 id="modules-h">Course modules</h2>
<p>Module 1.1 is the free Lesson 1 preview. Modules 1.2 to 1.5 open here after enrollment.</p>
<ol class="course-module-list" data-module-list></ol>
<div data-module-view></div>
<form class="course-form" action="/api/courses" method="get">
<input type="hidden" name="action" value="workbook">
<input type="hidden" name="tier" value="foundations">
<button class="volume-btn volume-btn-secondary" type="submit">Download the Tier 1 workbook (PDF)</button>
</form>
</section>
<section class="volume-section" aria-labelledby="test-h" data-portal-posttest hidden>
<h2 id="test-h">Post-test</h2>
<p>The post-test is graded on the server. A score of at least 80%% is required.</p>
<form class="course-form" data-course-form="assessment" action="/api/courses" method="post">
<input type="hidden" name="action" value="assessment-submit"></form>
</section>
<section class="volume-section" aria-labelledby="eval-h" data-portal-evaluation hidden>
<h2 id="eval-h">Learner evaluation</h2>
<form class="course-form" data-course-form="evaluation" action="/api/courses" method="post">
<input type="hidden" name="action" value="evaluation">
<fieldset><legend>The course met its stated learning objectives</legend>
%(r1)s
</fieldset>
<fieldset><legend>The course content was free of commercial bias</legend>
%(r2)s
</fieldset>
<label for="eval-application">How do you intend to apply what you learned in your practice, teaching, or research?</label>
<textarea id="eval-application" name="intendedApplication" rows="4" maxlength="2000" required></textarea>
<button class="volume-btn volume-btn-primary" type="submit">Submit evaluation</button>
<p class="course-form-status" role="status" aria-live="polite"></p>
</form>
</section>
<section class="volume-section" aria-labelledby="cert-h" data-portal-certificate hidden>
<h2 id="cert-h">Certificate</h2>
<p><button class="volume-btn volume-btn-primary" type="button" data-certificate-issue>Get my certificate</button></p>
<div data-certificate-output></div>
<form class="course-form" action="/api/courses" method="get">
<input type="hidden" name="action" value="certificate-file">
<button class="volume-btn volume-btn-secondary" type="submit">Open the certificate</button>
</form>
<form class="course-form" action="/api/courses" method="get">
<input type="hidden" name="action" value="certificate-pdf">
<button class="volume-btn volume-btn-secondary" type="submit">Download the certificate (PDF)</button>
</form>
</section>
""" % {"tier": esc(t["title"]), "disc": disclosure_html(catalog), "r1": radios("objectivesMet"), "r2": radios("commercialBiasFree")}
    return page(catalog, header, footer, route="/courses/portal", title="Course Portal",
                description="Learner portal for Microbial Metallomics courses.", body=body,
                robots="noindex,nofollow", scripts=("/assets/courses.js",), identity=IDENTITY)


def build_verify(catalog, header, footer) -> str:
    body = """<div class="volume-intro">
<p class="volume-kicker">Certificate verification</p>
<h1 class="volume-title">Verify an ICS Certificate of Completion</h1>
<p class="volume-subtitle">Institute of Contaminant Standards</p>
<p>Enter the certificate ID printed on the certificate. Verification shows whether the certificate is valid, the course tier, and the completion date.</p>
</div>
%(disc)s<section class="volume-section" aria-labelledby="verify-h">
<h2 id="verify-h">Certificate lookup</h2>
<form class="course-form" data-course-form="verify" action="/api/courses" method="get">
<input type="hidden" name="action" value="verify">
<label for="verify-id">Certificate ID</label>
<input id="verify-id" name="id" type="text" maxlength="40" autocomplete="off" spellcheck="false" required placeholder="ICS-MM-XXXX-XXXX-XXXX">
<button class="volume-btn volume-btn-primary" type="submit">Verify</button>
<p class="course-form-status" role="status" aria-live="polite"></p>
</form>
<div data-verify-result></div>
</section>
""" % {"disc": disclosure_html(catalog)}
    return page(catalog, header, footer, route="/courses/verify", title="Verify an ICS Certificate of Completion",
                description="Verify an Institute of Contaminant Standards Certificate of Completion for Microbial Metallomics courses.",
                body=body, robots="noindex,nofollow", scripts=("/assets/courses.js",), identity=IDENTITY)


def outputs(root: Path) -> dict:
    catalog, lessons, header, footer, identity = load_sources(root)
    global IDENTITY
    IDENTITY = identity
    tiers = {t["id"]: t for t in catalog["tiers"]}
    tpl = root / "course-src" / "templates"
    out = {
        root / "courses.html": build_hub(catalog, header, footer),
        root / "courses" / "portal.html": build_portal(catalog, header, footer),
        root / "courses" / "verify.html": build_verify(catalog, header, footer),
        root / "api" / "_course-lib" / "catalog.json": (root / "course-src" / "catalog.json").read_text(encoding="utf-8"),
        root / "assets" / "courses.css": (tpl / "courses.css").read_text(encoding="utf-8"),
        root / "assets" / "courses.js": (tpl / "courses.js").read_text(encoding="utf-8"),
    }
    for tid in TIER_IDS:
        out[root / "courses" / (tid + ".html")] = build_tier(catalog, header, footer, tiers[tid])
        out[root / "courses" / tid / "lesson-1.html"] = build_lesson(catalog, header, footer, tiers[tid], lessons[tid])
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    ap.add_argument("--check", action="store_true", help="fail if generated files differ from course-src")
    args = ap.parse_args()
    root = args.root.resolve()
    stale = []
    for path, text in outputs(root).items():
        if args.check:
            if not path.is_file() or path.read_text(encoding="utf-8") != text:
                stale.append(path.relative_to(root).as_posix())
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        print("wrote", path.relative_to(root).as_posix())
    if args.check:
        if stale:
            print("Stale or missing generated files: " + ", ".join(stale))
            return 1
        print("Generated course files are up to date.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
