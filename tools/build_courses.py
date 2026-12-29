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
import hashlib
import html
import math
import re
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
    redesigned = route != "/courses/verify"
    if redesigned:
        body = '<div class="mm-redesign" data-mm-route="%s">\n' % esc(route) + body + "</div>\n"
    result = """<!DOCTYPE html>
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
    if route in ("/courses/foundations/lesson-1", "/courses/portal"):
        result = result.replace('<script defer src="/assets/courses.js', study_script() + '<script defer src="/assets/courses.js')
    if redesigned:
        for asset in ("css", "js"):
            version = ASSET_VERSIONS.get(asset)
            if version:
                result = result.replace('/assets/courses.%s"' % asset, '/assets/courses.%s?v=%s"' % (asset, version))
    return result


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


# Estimated reading minutes only, calculated at 200 words per minute from the
# existing module text. No private module text is stored here.
PRIVATE_READING_MINUTES = {'1.2': 3, '1.3': 3, '1.4': 3, '1.5': 3, '2.2': 5, '2.3': 5, '2.4': 5, '2.5': 4, '2.6': 4, '2.7': 4, '3.2': 5, '3.3': 5, '3.4': 4, '3.5': 3, '3.6': 4, '3.7': 3, '4.2': 4, '4.3': 3, '4.4': 2, '4.5': 3, '4.6': 4}
LESSONS = {}

REVIEW_SECTIONS = {
    "foundations": [0, 1, 2],
    "clinical-translational": [1, 2, 0],
    "systems-disease-signatures": [0, 1, 2],
    "research-seminar": [0, 1, 2],
}


def reading_minutes(lesson) -> int:
    words = sum(len((sec["h"] + " " + " ".join(sec["p"])).split()) for sec in lesson["sections"])
    return max(1, math.ceil(words / 200))


def module_minutes(t, m):
    lesson = LESSONS.get(t["id"])
    if m.get("freePreview") and lesson:
        return reading_minutes(lesson)
    return PRIVATE_READING_MINUTES.get(m["id"])


def first_sentence(text) -> str:
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z])", text.strip(), maxsplit=1)
    return parts[0]


def segments_html(t) -> str:
    items = "".join(
        '<span class="mm-segment" data-segment="%s"></span>' % esc(m["id"])
        for m in t["modules"]
    )
    return (
        '<div class="mm-progress-top" data-course-progress="%s">'
        '<div class="mm-progress-label"><span>Tier %d progress</span>'
        '<span data-progress-text>0 of %d modules completed</span></div>'
        '<div class="mm-segments" role="progressbar" aria-label="Course progress" '
        'aria-valuemin="0" aria-valuemax="%d" aria-valuenow="0">%s</div></div>\n'
        % (esc(t["id"]), t["tier"], len(t["modules"]), len(t["modules"]), items)
    )


def curriculum_html(t, current=None) -> str:
    items = []
    for m in t["modules"]:
        mid = esc(m["id"])
        is_current = m["id"] == current
        if m.get("freePreview"):
            tag, attrs = "a", ' href="%s"' % esc(t["lesson1"])
        elif t["id"] == "foundations":
            tag, attrs = "a", ' href="/courses/portal#open-module-%s"' % mid.replace(".", "-")
        else:
            tag, attrs = "a", ' href="%s#module-%s"' % (esc(t["slug"]), mid.replace(".", "-"))
        if is_current:
            attrs += ' aria-current="page"'
        state = "Free Preview" if m.get("freePreview") else "Locked"
        items.append(
            '<li data-curriculum="%s" data-state="%s"><%s%s>'
            '<span class="mm-curriculum-mark" aria-hidden="true" data-mark>%s</span>'
            '<span class="mm-curriculum-copy"><span class="mm-curriculum-number">Module %s</span>'
            '<span class="mm-curriculum-title">%s</span>'
            '<span class="mm-curriculum-state" data-state-label>%s</span></span></%s></li>'
            % (mid, "free" if m.get("freePreview") else "locked", tag, attrs,
               mid, mid, esc(m["title"]), state, tag)
        )
    return '<ol class="mm-curriculum">' + "".join(items) + "</ol>"


def classroom_sidebar(t, current=None, extra="") -> str:
    cur = curriculum_html(t, current)
    return (
        '<div class="mm-classroom-nav">'
        '<aside class="mm-sidebar" aria-label="Course curriculum">'
        '<p class="volume-kicker">Tier %d curriculum</p>'
        '<p class="mm-sidebar-title">%s</p>%s%s'
        '<a class="mm-sidebar-back" href="%s">Course overview and syllabus</a></aside>'
        '<details class="mm-drawer"><summary>Contents</summary>'
        '<nav aria-label="Course curriculum">%s%s'
        '<a class="mm-sidebar-back" href="%s">Course overview and syllabus</a></nav></details>'
        '</div>\n'
        % (t["tier"], esc(t["title"]), cur, extra, esc(t["slug"]),
           cur, extra, esc(t["slug"]))
    )


def syllabus_html(t) -> str:
    lesson = LESSONS.get(t["id"])
    groups = []
    for m in t["modules"]:
        mid = esc(m["id"])
        mins = module_minutes(t, m)
        time = "%d min" % mins if mins else "See course"
        srcs = " ".join('<a class="volume-doi" href="https://doi.org/%s">DOI %s</a>' % (esc(d), esc(d)) for d in m.get("sources", []))
        note = '<p class="course-note">%s</p>' % esc(m["note"]) if m.get("note") else ""
        summary = '<p class="course-module-summary">%s</p>' % esc(m["summary"]) if m.get("summary") else ""
        access = ('<a class="mm-tag mm-tag-free" href="%s">Free Preview</a>' % esc(t["lesson1"])
                  if m.get("freePreview") else '<span class="mm-tag mm-tag-locked">Locked</span>')
        title = esc(m["title"])
        if m.get("freePreview"):
            title = '<a href="%s">%s</a>' % (esc(t["lesson1"]), title)
        sections = ""
        if m.get("freePreview") and lesson:
            sections = '<ol class="mm-syllabus-sections">' + "".join(
                '<li><a href="%s#sec-%d">%s</a></li>' % (esc(t["lesson1"]), i + 1, esc(sec["h"]))
                for i, sec in enumerate(lesson["sections"])
            ) + "</ol>"
        groups.append(
            '<tbody id="module-%s" class="mm-syllabus-group">'
            '<tr class="mm-group-heading"><th colspan="3" scope="rowgroup">Module %s</th></tr>'
            '<tr><td><h3 class="course-module-title">%s</h3>%s%s%s%s</td>'
            '<td class="mm-time" data-label="Reading time">%s</td>'
            '<td class="mm-access" data-label="Access">%s</td></tr></tbody>'
            % (mid.replace(".", "-"), mid, title, summary, sections, note,
               '<div class="mm-sources">%s</div>' % srcs if srcs else "", time, access)
        )
    cap = '<p class="course-capstone"><strong>Capstone:</strong> %s</p>\n' % esc(t["capstone"]) if t.get("capstone") else ""
    return (
        '<table class="mm-syllabus"><caption class="mm-caption">Estimated reading times cover the lesson text at 200 words per minute. '
        'The course contact hours also include workbook exercises and assessment.</caption>'
        '<thead><tr><th scope="col">Contents</th><th scope="col">Reading time</th><th scope="col">Access</th></tr></thead>'
        + "\n".join(groups) + "</table>\n" + cap
    )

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
    body = """<div class="volume-intro mm-hub-hero">
<p class="volume-kicker">Course suite</p>
<h1 class="volume-title">Microbial Metallomics Courses</h1>
<p class="volume-subtitle">A four-tier course suite from the Institute of Contaminant Standards</p>
<p>Four tiers take learners from research literacy in microbial metallomics to original research design. Every tier offers a free Lesson 1 preview. Tier 1, Foundations of Microbial Metallomics, is the first tier to open for enrollment. Each course is self-contained, with its own workbook and readings.</p>
<p class="volume-actions"><a class="volume-btn volume-btn-primary" href="/courses/foundations">Explore Tier 1</a><a class="volume-btn volume-btn-secondary" href="/courses/portal">Open the learner portal</a></p>
<p><a href="/courses/verify">Verify an ICS Certificate of Completion</a></p>
</div>
<div class="mm-catalog">%(cards)s</div>
%(disc)s<section class="volume-section" aria-labelledby="bundle-h">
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


def course_lede(lesson) -> str:
    description = lesson["description"]
    if ": " in description and description.startswith("Free Lesson 1 preview of "):
        topic = description.split(": ", 1)[1]
        return topic[0].upper() + topic[1:]
    return description


def build_tier(catalog, header, footer, t) -> str:
    lesson = LESSONS[t["id"]]
    outcomes = "".join(
        '<li><span class="mm-outcome-number" aria-hidden="true">%02d</span><p>%s</p></li>' % (i + 1, esc(o))
        for i, o in enumerate(lesson["objectives"])
    )
    portal = ('<a class="mm-card-link" href="/courses/portal">Open the learner portal</a>'
              if t["id"] == "foundations" else "")
    body = (
        '<nav class="course-breadcrumb" aria-label="Breadcrumb"><a href="/courses">Courses</a> / Tier %d</nav>\n' % t["tier"]
        + '<div class="mm-overview">\n'
        + '<div class="volume-intro mm-hero">'
        + '<p class="volume-kicker">Tier %d · %s · %s</p>' % (t["tier"], esc(t["level"]), esc(enrollment_label(t)))
        + '<h1 class="volume-title">%s</h1>' % esc(t["title"])
        + '<p class="volume-subtitle">Microbial Metallomics course suite</p>'
        + '<p class="mm-lede">%s</p>' % esc(course_lede(lesson))
        + '<dl class="mm-facts"><div><dt>Modules</dt><dd>%d</dd></div>'
          '<div><dt>Contact hours</dt><dd>%d</dd></div>'
          '<div><dt>Level</dt><dd>%s</dd></div></dl>' % (len(t["modules"]), t["contactHours"], esc(t["level"]))
        + '<nav class="mm-jump" aria-label="On this page"><a href="#syllabus">Syllabus</a>'
          '<a href="#outcomes">Learning outcomes</a><a href="#course-details">Course details</a></nav>'
        + '</div>\n'
        + '<aside class="mm-enroll-card" aria-labelledby="enroll-h">'
        + '<p class="volume-kicker">%s</p><h2 id="enroll-h">Your course</h2>' % esc(enrollment_label(t))
        + '<div class="mm-price-main"><span class="mm-price">%s</span><span>Founding launch price</span></div>' % money(t["priceFoundingUsd"])
        + '<p class="mm-standard-price">Standard price from February 1, 2027: <strong>%s</strong></p>' % money(t["priceStandardUsd"])
        + '<dl class="mm-card-facts"><div><dt>Contact hours</dt><dd>%d</dd></div>'
          '<div><dt>Modules</dt><dd>%d</dd></div>'
          '<div><dt>Credential</dt><dd>ICS Certificate of Completion</dd></div></dl>' % (t["contactHours"], len(t["modules"]))
        + '<div class="mm-card-progress" data-course-progress="%s">'
          '<div class="mm-progress-label"><span>Your progress</span><span data-progress-percent>0%%</span></div>'
          '<div class="mm-meter" role="progressbar" aria-label="Your course progress" aria-valuemin="0" aria-valuemax="%d" aria-valuenow="0"><span data-meter></span></div>'
          '<p data-progress-text>0 of %d modules completed</p></div>' % (esc(t["id"]), len(t["modules"]), len(t["modules"]))
        + tier_actions(catalog, t) + portal
        + '</aside>\n'
        + '<div class="mm-overview-main">\n'
        + '<section class="volume-section" id="syllabus" aria-labelledby="syllabus-h">'
          '<div class="mm-section-head"><h2 id="syllabus-h">Syllabus</h2><span>%d modules</span></div>' % len(t["modules"])
        + syllabus_html(t) + '</section>\n'
        + disclosure_html(catalog)
        + '<section class="volume-section" id="outcomes" aria-labelledby="outcomes-h">'
          '<div class="mm-section-head"><h2 id="outcomes-h">Learning outcomes</h2><span>Free Lesson 1</span></div>'
          '<ol class="mm-outcomes">%s</ol></section>\n' % outcomes
        + '<section class="volume-section" id="course-details" aria-labelledby="details-h">'
          '<div class="mm-section-head"><h2 id="details-h">Course details</h2></div>'
        + tier_meta(t) + '</section>\n'
        + '<section class="volume-section mm-completion" aria-labelledby="complete-h">'
          '<h2 id="complete-h">Completion requirements</h2>'
          '<p>Complete all required lessons, score at least 80% on the post-test, and submit the learner evaluation to receive an Institute of Contaminant Standards Certificate of Completion. Post-tests are graded on the server.</p>'
          '</section>\n'
        + ("" if t["purchasable"] else intake_form(t))
        + '</div>\n</div>\n'
    )
    return page(catalog, header, footer, route=t["slug"], title="%s, Tier %d" % (t["title"], t["tier"]),
                description="Tier %d of the Microbial Metallomics course suite: %s. %d contact hours. Syllabus and free Lesson 1 preview." % (t["tier"], t["title"], t["contactHours"]),
                body=body, tier=t, scripts=("/assets/courses.js",), identity=IDENTITY)

STUDY_ASSETS = {}


def study_assets(root: Path) -> dict:
    names = {
        "free": "courses-study-1-1.json",
        "study": "courses-study.js",
        "fsrs": "courses-fsrs.js",
        "mermaid": "courses-mermaid.js",
    }
    result = {}
    for key, name in names.items():
        if key == "free":
            src = root / "course-src" / "study" / "1.1.json"
        elif key == "study":
            src = root / "course-src" / "templates" / name
        else:
            src = root / "assets" / name
        version = hashlib.sha256(src.read_bytes()).hexdigest()[:12]
        result[key] = "/assets/%s?v=%s" % (name, version)
    return result


def study_script() -> str:
    data = {k: STUDY_ASSETS[k] for k in ("free", "fsrs", "mermaid")}
    return ('<script defer src="%s" data-assets="%s"></script>\n'
            % (esc(STUDY_ASSETS["study"]), esc(json.dumps(data, separators=(",", ":")))))


def free_study(root=None) -> dict:
    root = root or Path(__file__).resolve().parents[1]
    data = json.loads((root / "course-src" / "study" / "1.1.json").read_text(encoding="utf-8"))
    if data.get("tierId") != "foundations" or data.get("moduleId") != "1.1":
        raise SystemExit("build_courses: only Module 1.1 study content may be public")
    return data


FREE_STUDY = {}


def portal_deck_html() -> str:
    return ('<section id="review-deck" class="volume-section mm-panel mm-deck" aria-labelledby="review-deck-h" data-review-deck>'
            '<div class="mm-deck-head"><div><p class="mm-study-kicker">Spaced repetition</p>'
            '<h2 id="review-deck-h">Review Deck</h2>'
            '<p>Recall each answer, then rate how well you remembered it. Your ratings set the timing of the next review.</p></div></div>'
            '<div class="mm-deck-tabs" data-deck-tabs role="group" aria-label="Choose a flashcard deck"></div>'
            '<div data-deck-body><p>Loading your Review Deck...</p></div>'
            '<noscript><p>Enable JavaScript to use the Review Deck.</p></noscript>'
            '</section>\n')
def lesson_audio_html() -> str:
    root = Path(__file__).resolve().parents[1]
    data = json.loads((root / "course-src" / "free-lesson-narration.json").read_text(encoding="utf-8"))
    lines = []
    for i, item in enumerate(data["paragraphs"]):
        lines.append('<p data-cue="%d"%s>%s</p>' % (i, " data-heading" if item.get("heading") else "", esc(item["text"])))
    return ('<section class="mm-audio" data-lesson-audio="1.1" aria-label="Listen to this lesson">'
            '<template>' + "".join(lines) + '</template></section>' + "\n")


def asset_version(root: Path, rel: str) -> str:
    return hashlib.sha256((root / rel).read_bytes()).hexdigest()[:12]


def lesson_video_html() -> str:
    root = Path(__file__).resolve().parents[1]
    parts = [
        ("1", "How Proteins Get the Right Metal", "3:14"),
        ("2", "How Cells Sense and Withhold Metals", "3:19"),
    ]
    items = []
    for num, title, length in parts:
        vid = "mm-video-1-1-part-" + num
        base = "assets/courses-video/module-1-1-manim-part-" + num
        poster = "/" + base + "-poster.jpg?v=" + asset_version(root, base + "-poster.jpg")
        video = "/" + base + ".mp4?v=" + asset_version(root, base + ".mp4")
        captions = "/" + base + ".en.vtt?v=" + asset_version(root, base + ".en.vtt")
        items.append(
            '<figure class="mm-video-item">'
            '<figcaption class="mm-video-caption"><p class="mm-video-part">Part ' + num + ' of 2</p>'
            '<h3 class="mm-video-title" id="' + vid + '-title">' + esc(title) + '</h3>'
            '<p class="mm-video-meta">' + length + ' · Narrated explainer with captions</p></figcaption>'
            '<video class="mm-video-player" controls playsinline webkit-playsinline preload="metadata" width="1920" height="1080"'
            ' poster="' + poster + '"'
            ' aria-labelledby="' + vid + '-title">'
            '<source src="' + video + '" type="video/mp4">'
            '<track kind="captions" srclang="en" label="English" src="' + captions + '" default>'
            '<p>Your browser cannot play this video. <a href="' + video + '">Open the Part ' + num + ' video file</a>.</p>'
            '</video></figure>'
        )
    return ('<section class="mm-video" id="module-1-1-video-explainers" aria-labelledby="mm-video-h">'
            '<div class="mm-video-head"><p class="mm-video-kicker">Video explainers</p>'
            '<h2 class="mm-video-heading" id="mm-video-h">Watch Module 1.1 in two parts</h2></div>'
            + "".join(items) + '</section>' + "\n")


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
        if t["id"] == "foundations" and si < len(lesson["sections"]) - 1:
            for pi2, prompt in enumerate(FREE_STUDY.get("prompts", [])):
                if prompt["after"] == si:
                    sections.append(
                        '<aside class="mm-recall" data-recall-index="%d" aria-label="Recall prompt %d of %d">'
                        '<p class="mm-study-kicker">Pause and recall</p><p class="mm-recall-question">%s</p>'
                        '<details class="mm-reveal"><summary>Reveal answer</summary><div><p>%s</p></div></details></aside>\n'
                        % (pi2, pi2 + 1, len(FREE_STUDY["prompts"]), esc(prompt["question"]), esc(prompt["back"]))
                    )
    refs = []
    for i, r in enumerate(lesson["references"]):
        n = i + 1
        backs = " ".join('<a href="#%s" role="doc-backlink" aria-label="Return to citation %d, occurrence %s">Back</a>' % (cid, n, cid.rsplit("-", 1)[1]) for cid in backlinks[n])
        refs.append('<li id="ref-%d" value="%d">%s <a href="https://doi.org/%s">https://doi.org/%s</a> %s</li>'
                    % (n, n, esc(r["text"]), esc(r["doi"]), esc(r["doi"]), backs))
    objectives = "\n".join("<li>%s</li>" % esc(o) for o in lesson["objectives"])
    checks = []
    mapping = REVIEW_SECTIONS.get(t["id"], [])
    for qi, q in enumerate(lesson["check"]):
        si = mapping[qi] if qi < len(mapping) else min(qi, len(lesson["sections"]) - 1)
        sec = lesson["sections"][si]
        opts = "".join(
            '<li><button type="button" class="mm-self-option" aria-pressed="false">'
            '<span class="mm-option-letter" aria-hidden="true">%s</span><span>%s</span></button></li>'
            % (chr(65 + oi), esc(o)) for oi, o in enumerate(q["options"])
        )
        checks.append(
            '<li class="mm-selfcheck-card"><p class="mm-selfcheck-number">Question %d of %d</p>'
            '<p class="mm-selfcheck-question">%s</p><ol class="course-options">%s</ol>'
            '<details class="mm-reveal"><summary>Reveal review passage</summary>'
            '<div><p class="mm-review-heading">%s</p>%s<a href="#sec-%d">Return to this section</a></div>'
            '</details></li>'
            % (qi + 1, len(lesson["check"]), esc(q["q"]), opts, esc(sec["h"]),
               "".join("<p>%s</p>" % esc(para) for para in sec["p"]), si + 1)
        )
    workbook = "\n".join("<li>%s</li>" % esc(w) for w in lesson["workbook"])
    takeaways = "".join(
        '<li><strong>%s.</strong> %s</li>' % (esc(sec["h"].rstrip(".")), esc(first_sentence(sec["p"][0])))
        for sec in lesson["sections"] if sec["p"]
    )
    in_page = (
        '<div class="mm-inpage"><p class="volume-kicker">In this lesson</p><ol>'
        + ('<li><a href="#module-1-1-video-explainers">Video explainers</a></li>' if t["id"] == "foundations" else "")
        + '<li><a href="#obj-h">Learning objectives</a></li>'
        + "".join('<li><a href="#sec-%d">%s</a></li>' % (i + 1, esc(sec["h"])) for i, sec in enumerate(lesson["sections"]))
        + '<li><a href="#takeaways-h">Key takeaways</a></li>'
          '<li><a href="#check-h">Self-check questions</a></li>'
          '<li><a href="#refs-h">References</a></li></ol></div>'
    )
    mods = t["modules"]
    idx = next((i for i, m in enumerate(mods) if m["id"] == lesson["moduleId"]), 0)
    if idx + 1 < len(mods):
        nm = mods[idx + 1]
        if t["id"] == "foundations":
            nxt = '<a class="volume-btn volume-btn-secondary" href="/courses/portal#open-module-%s">Next</a>' % nm["id"].replace(".", "-")
        else:
            nxt = '<a class="volume-btn volume-btn-secondary" href="%s#module-%s">Next</a>' % (esc(t["slug"]), nm["id"].replace(".", "-"))
    else:
        nxt = '<a class="volume-btn volume-btn-secondary" href="%s">Next</a>' % esc(t["slug"])
    if t["id"] == "foundations":
        complete = '<button class="volume-btn volume-btn-primary" type="button" data-complete-module="%s">Mark module complete</button>' % esc(lesson["moduleId"])
    else:
        complete = '<button class="volume-btn volume-btn-primary" type="button" data-complete-module="%s" disabled title="Progress tracking opens with enrollment">Mark module complete</button>' % esc(lesson["moduleId"])

    body = (
        '<div class="mm-lesson" data-classroom="%s"%s>\n' % (esc(t["id"]), ' data-free-study' if t["id"] == "foundations" else "")
        + '<nav class="course-breadcrumb" aria-label="Breadcrumb"><a href="/courses">Courses</a> / <a href="%s">Tier %d</a> / Lesson 1</nav>\n' % (esc(t["slug"]), t["tier"])
        + segments_html(t)
        + '<div class="mm-classroom">\n'
        + classroom_sidebar(t, lesson["moduleId"], in_page)
        + '<div class="mm-reading">\n'
        + '<div class="volume-intro mm-lesson-intro"><p class="volume-kicker">Tier %d · Module %s · Free Lesson 1 preview</p>' % (t["tier"], esc(lesson["moduleId"]))
        + '<h1 class="volume-title">%s</h1><p class="volume-subtitle">%s</p>' % (esc(lesson["title"]), esc(t["title"]))
        + '<p class="mm-reading-meta">%d min read · %d sections</p></div>\n' % (reading_minutes(lesson), len(lesson["sections"]))
        + (lesson_audio_html() if t["id"] == "foundations" else "")
        + (lesson_video_html() if t["id"] == "foundations" else "")
        + '<section class="volume-section mm-objectives" aria-labelledby="obj-h"><h2 id="obj-h">Learning objectives</h2><ol>%s</ol></section>\n' % objectives
        + "".join(sections)
        + (('<figure class="mm-mechanism" id="mechanism-1-1" data-free-diagram><div class="mm-mechanism-head">'
            '<p class="mm-study-kicker">Module 1.1, mechanism diagram</p><h2 class="mm-mechanism-title">%s</h2></div>'
            '<p class="mm-mechanism-caption">%s</p></figure>\n'
            '<p class="mm-study-link"><a href="/courses/portal#review-deck-1-1">Review Module 1.1 flashcards</a></p>\n')
           % (esc(FREE_STUDY["diagram"]["title"]), esc(FREE_STUDY["diagram"]["caption"])) if t["id"] == "foundations" else "")
        + '<section class="volume-section mm-takeaways" aria-labelledby="takeaways-h"><h2 id="takeaways-h">Key takeaways</h2><ul>%s</ul></section>\n' % takeaways
        + '<section class="volume-section" aria-labelledby="check-h"><h2 id="check-h">Self-check questions</h2>'
          '<p>Use these ungraded questions to review the lesson. Choose an option, then reveal the related passage and compare your reasoning.</p>'
          '<ol class="course-selfcheck">%s</ol></section>\n' % "\n".join(checks)
        + '<section class="volume-section course-workbook" aria-labelledby="wb-h"><h2 id="wb-h">Sample workbook exercises</h2><ol>%s</ol></section>\n' % workbook
        + '<section class="volume-section" aria-labelledby="refs-h"><h2 id="refs-h">References</h2><ol class="reference-list course-refs">%s</ol></section>\n' % "\n".join(refs)
        + disclosure_html(catalog)
        + '<div class="mm-lesson-bar"><nav aria-label="Lesson navigation">'
          '<a class="volume-btn volume-btn-secondary" href="%s">Previous</a>%s%s</nav>'
          '<p class="mm-completion-status" data-completion-status role="status" aria-live="polite"></p></div>\n' % (esc(t["slug"]), complete, nxt)
        + '</div>\n</div>\n</div>\n'
    )
    if t["id"] == "foundations":
        body = re.sub(r'<section class="volume-section" aria-labelledby="(sec-[0-9]+)">',
                      r'<section class="volume-section" data-audio-section aria-labelledby="\1">', body)
    return page(catalog, header, footer, route=t["lesson1"], title="%s: Free Lesson 1" % lesson["title"],
                description=lesson["description"], body=body, tier=t, scripts=("/assets/courses.js",), identity=IDENTITY)


def build_portal(catalog, header, footer) -> str:
    t = catalog["tiers"][0]
    scale = [("5", "Strongly agree"), ("4", "Agree"), ("3", "Neutral"), ("2", "Disagree"), ("1", "Strongly disagree")]

    def radios(name):
        return "\n".join('<label class="course-check"><input type="radio" name="%s" value="%s"%s> %s</label>'
                         % (name, v, " required" if v == "5" else "", lab) for v, lab in scale)

    guest_modules = []
    for mod in t["modules"]:
        free = mod.get("freePreview")
        action = ('<a class="volume-btn volume-btn-primary" href="%s">Read free Lesson 1</a>' % esc(t["lesson1"])
                  if free else '<a class="volume-btn volume-btn-secondary" href="#access">Access this module</a>')
        guest_modules.append(
            '<li class="mm-module-card" data-state="%s"><div class="mm-module-card-top"><span>Module %s</span>'
            '<span class="mm-tag %s">%s</span></div><h3>%s</h3><p>%s</p><div class="mm-module-card-actions">%s</div></li>'
            % ("free" if free else "locked", esc(mod["id"]), "mm-tag-free" if free else "mm-tag-locked",
               "Free Preview" if free else "Locked", esc(mod["title"]), esc(mod.get("summary", "")), action)
        )
    body = """<div class="mm-portal" data-portal-layout>
<nav class="course-breadcrumb" aria-label="Breadcrumb"><a href="/courses">Courses</a> / <a href="/courses/foundations">Tier 1</a> / Portal</nav>
<div class="volume-intro mm-portal-hero">
<p class="volume-kicker">Learner portal</p>
<h1 class="volume-title">Course Portal</h1>
<p class="volume-subtitle">%(tier)s</p>
<p class="mm-lede">Your modules, progress, and path to the ICS Certificate of Completion.</p>
<nav class="mm-jump" aria-label="Portal navigation"><a href="#access">Course access</a><a href="#portal-modules">Modules</a><a href="#review-deck">Review Deck</a><a href="#completion-path">Completion path</a></nav>
</div>
<div id="portal-modules" class="mm-portal-anchor"></div>
<section id="progress" class="volume-section mm-panel mm-progress-panel" aria-labelledby="progress-h" data-portal-progress hidden>
<div class="mm-dashboard-progress">
<div class="mm-ring" data-ring role="progressbar" aria-label="Completed modules" aria-valuemin="0" aria-valuemax="5" aria-valuenow="0"><span data-ring-text>0%%</span></div>
<div><p class="volume-kicker">Tier 1</p><h2 id="progress-h">Your progress</h2>
<p data-portal-progress-text>0 of 5 modules completed</p></div>
</div>
<h3 class="mm-subhead">Path to your certificate</h3>
<ol class="course-steps">
<li data-step="lessons">Complete all required lessons</li>
<li data-step="posttest">Score at least 80%% on the post-test</li>
<li data-step="evaluation">Submit the learner evaluation</li>
<li data-step="certificate">Receive your ICS Certificate of Completion</li>
</ol>
</section>
<section id="modules" class="volume-section mm-modules-panel" aria-labelledby="modules-h" data-portal-modules hidden>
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
<div data-portal-guest>
<section class="volume-section mm-panel mm-progress-panel" aria-labelledby="guest-progress-h">
<div class="mm-dashboard-progress">
<div class="mm-ring" role="img" aria-label="No course progress recorded in this session"><span>0%%</span></div>
<div><p class="volume-kicker">Tier 1</p><h2 id="guest-progress-h">Your progress</h2>
<p>Open your course access to see your saved progress. The first lesson is free to read.</p></div>
<dl class="mm-portal-stats"><div><dt>Modules</dt><dd>5</dd></div><div><dt>Contact hours</dt><dd>4</dd></div></dl>
</div>
</section>
<section class="volume-section mm-modules-panel" aria-labelledby="guest-modules-h">
<div class="mm-section-head"><h2 id="guest-modules-h">Course modules</h2><span>Foundations</span></div>
<ol class="course-module-list">%(guest_modules)s</ol>
</section>
</div>
%(deck)s<section id="completion-path" class="volume-section mm-panel" aria-labelledby="path-h" data-portal-path>
<div class="mm-section-head"><h2 id="path-h">From lessons to certificate</h2></div>
<ol class="mm-path">
<li data-path="lessons"><span class="mm-path-number">01</span><h3>Complete the lessons</h3><p>Read all five modules and mark each one complete.</p><span class="mm-path-state" data-path-state>Start with the free preview</span></li>
<li data-path="posttest"><span class="mm-path-number">02</span><h3>Take the post-test</h3><p>Score at least 80%%. The post-test is graded on the server.</p><span class="mm-path-state" data-path-state>After all lessons</span></li>
<li data-path="evaluation"><span class="mm-path-number">03</span><h3>Submit the evaluation</h3><p>Share your feedback after passing the post-test.</p><span class="mm-path-state" data-path-state>After passing the post-test</span></li>
<li data-path="certificate"><span class="mm-path-number">04</span><h3>Receive your certificate</h3><p>Get your verifiable ICS Certificate of Completion. No CME or CEU credit is offered.</p><span class="mm-path-state" data-path-state>After the evaluation</span></li>
</ol>
</section>
<section id="posttest" class="volume-section mm-panel" aria-labelledby="test-h" data-portal-posttest hidden>
<h2 id="test-h">Post-test</h2>
<p>The post-test is graded on the server. A score of at least 80%% is required.</p>
<form class="course-form" data-course-form="assessment" action="/api/courses" method="post">
<input type="hidden" name="action" value="assessment-submit"></form>
</section>
<section id="evaluation" class="volume-section mm-panel" aria-labelledby="eval-h" data-portal-evaluation hidden>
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
<section id="certificate" class="volume-section mm-panel" aria-labelledby="cert-h" data-portal-certificate hidden>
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
<section id="access" class="volume-section mm-panel mm-access-panel" aria-labelledby="access-h" data-portal>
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
<p class="mm-verify-link"><a href="/courses/verify">Verify an ICS Certificate of Completion</a></p>
%(disc)s
</div>
""" % {"deck": portal_deck_html(), "guest_modules": "".join(guest_modules), "tier": esc(t["title"]), "disc": disclosure_html(catalog), "r1": radios("objectivesMet"), "r2": radios("commercialBiasFree")}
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
    global LESSONS, ASSET_VERSIONS, STUDY_ASSETS, FREE_STUDY
    STUDY_ASSETS = study_assets(root)
    FREE_STUDY = free_study(root)
    catalog, lessons, header, footer, identity = load_sources(root)
    LESSONS = lessons
    ASSET_VERSIONS = {
        asset: hashlib.sha256((root / "course-src" / "templates" / ("courses." + asset)).read_bytes()).hexdigest()[:12]
        for asset in ("css", "js")
    }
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
    study_json = (root / "course-src" / "study" / "1.1.json").read_text(encoding="utf-8")
    out[root / "assets" / "courses-study-1-1.json"] = study_json
    out[root / "api" / "_course-lib" / "study-free.json"] = study_json
    out[root / "assets" / "courses-study.js"] = (tpl / "courses-study.js").read_text(encoding="utf-8")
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
