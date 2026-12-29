# strategyai-research: read before adding or editing an article

This repo is the live research site (research.strategyai.co.uk). Pushing main publishes immediately: get Chris's OK.

Design: the master brand system is `strategyai-brain/assets/brand/BRAND.md` (8 Oct 2026). Articles use the
"2026-10 THEME" block at the end of `assets/style.css`: white page, navy data panels, Gloock headlines, Hanken
Grotesk body, lavender `#C9B6F2` highlights in charts, purple `#7A5CA8` links. No cream, no gold, no Fraunces /
Playfair / Inter / Mono fonts.

New article: copy `business-services/index.html` (same head: embed script, the website redirect, the Gloock + Hanken
font link, `/assets/style.css?v=9`; bump the version whenever style.css changes). Then add it to `ARTICLES` in
`strategyai/src/pages/Research.jsx` so it appears on strategyai.co.uk/research.

## Named company lists (`lists/`)
One data file a month (`lists/YYYY-MM.json`) feeds `/companies-needing-consultants/` and four topic pages, and the "Current examples" in the guides.
1. Copy last month's file to the new month. Remove events over 60 days old and update any that moved on (a sale completed, an offer lapsed).
2. Add events only after opening the original announcement (company, investor or regulatory news). Press reports alone are not enough. Mark about 12 as `monthly`.
3. `node lists/build.mjs`, then `node daily/build.mjs --no-images`. Commit the pages with the data: CI rebuilds the guides, not the lists.
4. Chris approves before it goes to main. The last month moves to `<page>/YYYY-MM/` by itself.
A company that a daily signal piece describes anonymously cannot be listed; the build stops if one is.
