# Site maintenance

The production website serves static pages and a newsletter API through Vercel from this repository. `main` deploys to microbialmetallomics.com.

Run `npm run check` before publishing. This performs whole-site local integrity checks, the numbered-citation checks, and mocked newsletter API tests without sending email. `npm run lint` checks all published HTML for metadata, duplicate IDs and attributes, local links, fragments, assets, accessibility ID references, embedded JSON, JSON files, XML/SVG, and JavaScript syntax. It makes no network requests. It does not replace a browser accessibility review, scientific source review, or checking external links; those need separate verification.

After editing article metadata or adding pages, run:

```sh
python3 tools/build_catalog.py
python3 tools/refresh_site.py
```

The first command updates the 57-page reading catalog, CSV export, RSS feeds, and JSON Feed from published article metadata. Design labels are explicitly maintained in `DESIGNS`; do not infer evidence strength from a topic or publication format. The catalog describes this site’s coverage, not a systematic review dataset.

The second command refreshes shared navigation, asset content hashes, search records, RSS discovery, and the sitemap. Vercel caches `/assets` immutably, so rerun this command after changing CSS, JavaScript, or catalog files.

New article pages also need the existing author, sharing, source-status, reading-list, and citation markup. Keep static catalog fallback cards in evidence.html, library.html, and topics.html in step with newly added articles. Citation downloads refer to the website page; the primary-source DOI is a separate link.

ORCID links use the official linked iD icon without visible identifier numbers. Use `author_identity.orcid_link` in generators and the same markup for static bylines, with an accessible label naming the researcher. Preserve the full identifier in the link destination and structured data. The official SVG and its source are in `assets/brand/`.

Karen Pendergrass is the default page author; Microbial Metallomics is the publisher. `authorship.py` runs before catalog generation and during the final site refresh. It connects every page to her canonical Person record, verified ORCID, and research interests; it also keeps article bylines, citation exports, and author meta tags consistent. Preserve explicitly named coauthors in the author meta tag (semicolon-separated), cited-paper authors, and researcher profile subjects. The site identity graph supplies shared context without replacing page-specific descriptions or scientific subject metadata. Run `build_people.py` after the catalog to refresh the author archive, then `refresh_site.py` and `npm run check`.

Researcher profiles are generated from `assets/data/people.json`; the directory argument and exposure context are in `assets/data/people-context.json`. Run `python3 tools/build_people.py`, then `python3 tools/refresh_site.py`, then `npm run check`. Each profile must explain a concrete contribution, its significance, the next scientific question, and its evidence. Preserve established directory anchors, existing biographies, public-contact provenance, and source-credited portraits. Significance and future directions are editorial synthesis; distinguish them from established study findings. Do not add visible review-date labels.

Site authors use `ProfilePage` with a stable `Person` identifier shared by their article metadata. External researcher biographies remain `WebPage` records. Optional profile search copy, affiliations, verified identity links, portrait descriptions/dimensions, and the authored-work archive live in the same people registry; do not add keyword lists to image alt text or claim affiliations without a linked source. `refresh_site.py` includes actual researcher portraits in the image sitemap. Keep the existing portrait URL stable; changing alt text and metadata does not require replacing the photograph.

Tier 1 paid checkout is documented in [Course checkout](COURSES_CHECKOUT.md). Live Stripe charges stay behind `COURSES_LIVE_PAYMENTS`, which is off by default.

Email signup uses Resend through the same-origin `/api/newsletter` endpoint. Readers must confirm their email before joining the digest. Newsletter editions are prepared and sent manually; see [Newsletter operations](NEWSLETTER.md) for audience selection, unsubscribe links, quotas, and configuration. RSS feeds remain available without signup. Contribution briefs remain local until readers send them through the linked professional contact form.

## Metals atlas

Edit `assets/data/metal-access.json` for the organizing thesis and compartment explorer, and `assets/data/metals.json` for element profiles and their optional `access` deep dives. Rebuild in this order:

```sh
python3 tools/build_access.py
python3 tools/build_metals.py
python3 tools/refresh_site.py
npm run check
```

`build_access.py` creates Start here, Follow the metal, and the homepage thesis entry point. `build_metals.py` builds individual profiles, the searchable hub, and the homepage atlas introduction. The homepage links to the full atlas for element browsing. Optional profile access sections appear after exposure and chemical form, with matching contents links and their own stylesheet. Their text, including tables and claim cards, is included in atlas filtering. `refresh_site.py` runs last to update shared navigation, search records, sitemap entries, and asset hashes across all generated pages. If article metadata also changed, run `build_catalog.py` before this sequence.

Each sourced prose field contains text and per-profile 1-based source indices; the generators validate references and emit static superscript citations with return links. Access blocks share the renderers in `access_render.py`. Preserve stable section IDs and distinguish observations, model-specific causal evidence, and proposed connections. Review dates remain in data and machine-readable metadata; do not add visible review-date labels to these pages. Group labels are reading pathways rather than exclusive chemical or safety classifications. Verify each new source and keep study setting and limitations explicit.

The atlas has its own permanent page at `/metals` and a primary-navigation link labeled **Metals atlas**, including on mobile. Keep this access prominent. Each element profile leads with its mechanism and biological significance. Explain what the chemical property enables, how a microbe acquires or encounters that form, which machinery it changes, and why the consequence matters. For poorly resolved mechanisms, identify the measured interaction and the missing causal step precisely.

Optional `mechanismSpotlight` data supplies a specific `title`, two to five `steps` (each with `title`, `text`, and source `refs`), and a sourced `significance` paragraph. The generator renders these before the experiment inventory and includes them in atlas search. Keep recognition, transport, enzyme chemistry, and microbial phenotype distinct when the evidence separates them. Gallium, for example, requires both the Fe(III)/Ga(III) recognition story and the missing iron redox function; siderophore binding alone does not establish bacterial uptake. Preserve contrary findings in their relevant evidence sections and explain the mechanistic opportunity in the opening.

## Pillar essay

Edit `assets/data/pillar-essay.json` for the pillar essay, its primary sources, and its FAQs. Rebuild in this order:

```sh
python3 tools/build_pillar.py
python3 tools/build_catalog.py
python3 tools/refresh_site.py
npm run check
```

The pillar generator keeps article metadata, visible FAQs, structured data, citation exports, and manually maintained discovery copy consistent. Preserve the canonical URL and legacy section aliases. Keep study findings distinct from proposed causal connections. The right sidebar holds a collapsed editorial history; publication and modification dates remain in metadata and citations without a visible review-date strip.

## Scientific editorial method

Mechanistic reasoning is a central output of this guide. Explain what a discovery makes possible, including plausible research directions that have not yet been tested. Follow the chain **observation → mechanism → justified hypothesis → discriminating prediction**. Keep measured findings distinct from editorial inference, attribute each source to the step it actually supports, and state material limits next to the inference they affect.

An untested question, an inconclusive result, and evidence against a hypothesis are different states. Absence of a clinical trial is not a reason to dismiss an otherwise grounded research direction. Conversely, a mechanism alone does not establish a treatment effect. End frontier sections with a useful next question, rather than a generic clinical-validation warning. Preserve actual contrary findings and plausible competing explanations.

Researcher profiles must explain explicitly how each person's work advances the field and what it opens for microbiome medicine, biology, or exposure science. Where enzyme chemistry motivates an argument, distinguish enzyme presence, cofactor identity, activity in the relevant setting, and biological contribution. Do not infer nickel dependence from an enzyme-family name alone. Public standards are at `/editorial#mechanisms-and-hypotheses`; the reading method is at `/evidence-guide#from-mechanism-to-hypothesis`.

## Search discovery and internal linking

`refresh_site.py` now rebuilds contextual links, curated reading paths, search-facing snippets, canonical researcher identities, the local search index, and the sitemap. It runs after every content generator. It reads metadata with an HTML parser; attribute order must never decide whether a public page is discoverable. Sitemap URLs must equal indexable canonical pages. Optional lastmod comes from reliable page-level publication/modification metadata, never a blanket build timestamp.

`assets/data/internal-links.json` owns exact concept aliases and editorially selected reciprocal reading paths. Element names and researcher names come from their existing registries. `tools/link_site.py` renders ordinary crawlable HTML links, upgrades old individual atlas anchors to their dedicated pages, and avoids self-links, navigation, headings, existing anchors, code, references, and publication titles marked with `<cite>`. Use `data-no-context-link` on an exceptional text block. Prefer explicit editorial links when a scientific explanation needs a precise destination or deep section. The restrained automatic pass does not replace that judgment. Keep old anchors functional for incoming links.

`assets/data/search-pages.json` maintains concise titles and descriptions for key search intents. Do not create near-duplicate keyword pages or increase word counts merely for search. Preserve primary sources, author identity, distinct page purposes, clear definitions, and the mechanism-to-hypothesis method. No metadata or AI-specific text file guarantees a ranking or citation.

`npm run check` includes discovery-graph/sitemap consistency and linking regressions. After a successful deployment, `python3 tools/notify_indexnow.py --submit` notifies participating engines of the published sitemap; pass specific canonical URLs to notify only those pages. Without `--submit`, it is a local dry run. IndexNow receipt does not establish indexing or ranking. Search Console and Bing Webmaster Tools are the reference for index coverage, search clicks/impressions, and available AI citation reports. Do not fabricate traffic or rank baselines when account reports are unavailable.

## Disease signatures

The pathway now compares metal findings with disease-specific microbial findings and nutritional immunity. Its `*-synthesis.json` files develop cross-study explanations, while `*-review.json` files retain their named primary-paper focus. For triangulation, track the same disease, relevant compartment, microbial function, intervention target, and clinical endpoint; favor evidence with different sources of bias. State where agreement is measured and where a cross-study bridge remains a hypothesis. Retain contrary findings and competing host mechanisms. Credit an originating framework separately from the primary studies supporting its scientific claims.

`assets/data/disease-signatures/` owns the research pathway and its five paper reviews. Run `python3 tools/build_disease_signatures.py`, `python3 tools/build_catalog.py`, and `python3 tools/refresh_site.py`, then `npm run check`. The generator preserves source DOI links, article controls, numbered citations, FAQ metadata, and existing review section anchors. The collection distinguishes postmortem regional findings, spatial proof of concept, and prospective serum associations; it is not a systematic review or a diagnostic tool. Preserve cohort reuse, measurement units, and unresolved source discrepancies when updating findings. Keep hypotheses and discriminating experiments explicit.

The homepage feature and library/evidence pathway cards are maintained in their HTML. Update static catalog fallback cards in library.html, evidence.html, and topics.html when review metadata changes. Shared navigation and reciprocal atlas links come from refresh_site.py and internal-links.json.

## Homepage editorial hierarchy

Keep the featured essay and latest writing as the first content section below the masthead and navigation. The desktop lead uses two thirds for the essay and one third for latest writing; mobile stacks them in that order. Selected reading image cards follow, then the compact field introduction. New collections and explainers belong below the editorial lead.

`assets/homepage.css` owns these homepage additions. The three `assets/home-*.jpg` images are conceptual editorial illustrations, not study figures or measured metal maps. Retain the visible illustration label. `build_access.py` refreshes the `article[data-access-intro]` card inside the selected-reading grid; it must not insert a separate banner above the lead. Run `refresh_site.py` and `npm run check` after updates.

The homepage reading paths at `#reading-paths` connect introductory pages, element profiles, and named paper reviews to a discriminating research question. They use native details/summary disclosure so the full paths work without JavaScript. Retain the research-tool links and the distinction between study findings and proposed mechanisms.

Shared search uses `assets/search.js` for local relevance ranking and `assets/main.js` for the dialog. It matches separate query words, normalizes punctuation and accents, recognizes common element symbols, and filters by content type. Ranking expresses text relevance, never evidence strength. Result status and study-design labels come directly from the reading catalog. `refresh_site.py` installs the shared search script and hashes the completed index; run it after changes. `tests/search.test.cjs` exercises real-site queries, symbol aliases, result safety, and the source labels.

## Host defenses and unexpected metal biology

`assets/data/host-defense/series.json` and `reviews/*.json` own the collection pages, long-form narrative syntheses, source provenance, and central-claim ledgers. `tools/build_host_series.py` renders the pages and a downloadable source-linked claims CSV. `tools/build_host_series_covers.py` uses Pillow to generate the 1200×630 typographic social covers. Run the catalog builder and discovery refresh after rendering, then `npm run check`.

This campaign has a separate fail-closed gate: `tools/check_host_series.py --reviews PATH --audits PATH --receipts PATH --output PATH`. Each independent scientific audit must match the exact review file hash and document its source checks. Site, browser, and deployment receipts must match both the content hash and the site build hash, including pages, assets and validation tools. Missing work, unresolved blockers, stale audits, and unrun checks cannot produce a pass. The complete campaign expects eleven reviews. `--preview-selection` on the renderer makes an explicitly selected draft subset; it does not change the required scope or authorize publication.

The user authorized publication of the eight completed, independently audited reviews as a distinct release. `assets/data/host-defense/release.json` explicitly lists the included eight and the excluded three. The renderer uses this manifest by default; pass the same file to the gate with `--release`. Scoped verification receipts must also match its scope hash. The default gate, without `--release`, continues to check the complete eleven-review campaign. A passing eight-review release never certifies the excluded work. Before pushing, the packages, independent audit, site checks, and browser gates must pass; record and verify deployment after publishing. Preserve the original three blockers and do not retry or reroute blocked work to bypass a safety screen.

Review proposals should state useful discriminating questions without operational instructions to enhance pathogens, immune evasion, or antimicrobial resistance. Binding, redox buffering, adsorption, redistribution, and net excretion are distinct outcomes. Keep the model and evidence boundary attached to each shareable field note, and preserve the source-access disclosures next to references.
