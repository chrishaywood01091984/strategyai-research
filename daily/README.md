# The daily desk

Four articles a day, Monday to Friday, on research.strategyai.co.uk (insight, market, intel, signal), each with a branded cover
for LinkedIn, plus a monthly report that gathers them. Started 9 Dec 2026 on Chris's instruction; insight added 25 Dec 2026.

## How it runs
1. 03:00 UK, Monday to Friday, cloud scheduled task `Research: 4 daily articles (cloud)`: picks the four topics, writes the
   four articles in `daily/specs/YYYY-MM-DD.json`, commits and pushes to main. The laptop routine `research-daily-articles`
   (09:30, Monday to Friday) is the backup: it writes only if today's spec is not on main.
2. Before 07:00 UK, Monday to Friday, GitHub Actions in strategyai-pipeline (`research_morning_email.yml`): emails Chris the newest four from
   `feed.json`, ready to post. It does not need the laptop.
3. GitHub Actions `build-daily.yml` (on push of a spec): checks the spec, builds the pages, covers, archive, feed and
   sitemap with `daily/build.mjs`, commits them and asks GitHub Pages to publish.
4. 10:00 on the 1st, laptop routine `research-monthly-report`: writes `daily/specs/monthly-YYYY-MM.json` for the
   previous month; the same workflow builds the report page, cover and `report.pdf`.

5. The same routine writes `europe-growth-funding-statistics/figures.txt`; the workflow then runs that folder's
   `build.py`, which rewrites the statistics page. Tech.eu Funding Explorer must be credited there (CC BY 4.0).

Routine prompts: `claude-setup/routines/research-daily-articles/` and `claude-setup/routines/research-monthly-report/`.

## Where things appear
- Article: `https://strategyai.co.uk/research/<slug>` (the site frames `research.strategyai.co.uk/<slug>`; `404.html`
  forwards daily slugs to `/daily/<slug>/`). Share URL and canonical: `https://research.strategyai.co.uk/daily/<slug>/`.
- Archive: `/daily/`. Feed for the Research page: `/daily/feed.json` (newest first, plus `monthly`).

## Spec format (copy `specs/2026-12-09.json`)
Day file: `{ "date": "YYYY-MM-DD", "articles": [ article, article, article, article ] }`, one article per track.

Article fields: `track` (insight | market | intel | signal), `slug` (`YYYY-MM-DD-<track>-short-words`), `title`, `accent`
(a phrase of the title shown in purple), `dek`, `seo_title` (47 characters at most, the title Google shows; the build adds " | StrategyAI"), `description` (70 to 155
characters, for search and link previews), `keywords` (3 to 6 search phrases), `sectors` (chips, from the fixed list in
`build.mjs`), `region` (UK | Europe | Middle East | Africa), `cover`, `tldr` (3 to 4 bullets), `body` (blocks), `cta` (optional closing line).

Cover: `headline`, `accent`, `sub`, `alt`, `visual`, one of
`{type:"bars", title, unit, line:{value,label}, rows:[{label,value,hi}]}` (keep labels short, max 5 rows),
`{type:"split", cells:[{value,label},{value,label}]}`, `{type:"timeline", title, steps:[{when,what}]}` (max 4),
`{type:"big", value, label}`.

Body blocks: `{p}`, `{h2}`, `{pull}`, `{ul:[...]}`, `{kpis:[{value,label}]}`, `{callout:{title, items:[...]}}`,
`{chart:{type:"bars"|"area"|"donut", title, sub, data, source}}` (bars data `{unit, rows:[{label,value,hi}]}`, area
`{values, labels, peak}`), `{timeline:{title, sub, steps:[{when, what, note}], source}}`, `{table:{head, rows, source}}`.
Text may use `<strong>`, `<em>`, `<b>`; everything else is escaped.

Monthly file: `{ month:"YYYY-MM", title, accent, dek, summary:[4 bullets], intro:[paras], sections:{market:{title,
paras}, intel:{...}, signal:{...}}, outlook:{title, paras} }`. The month's articles are added automatically.

## The rules the build enforces (it stops and publishes nothing)
- No company, fund or adviser names: legal suffixes (plc, Ltd, GmbH, "Name AG"...), `deny-names.txt`, and
  `deny-hashes.txt`. Before writing a signal piece, add the company's names as hashes:
  `printf '%s' 'company name' | git hash-object --stdin >> daily/deny-hashes.txt` (lower case, letters and digits,
  single spaces). The names themselves never go in this public repo.
- No em dashes, no spaced en dashes. Required fields present. Slugs well formed and unique.
- From 28 Dec 2026: `seo_title`, `description`, `keywords`, listed `sectors`, `region` and cover `alt` on every article.

## Search
Readers who come from LinkedIn are sent to strategyai.co.uk/research/<slug>. Everyone else stays on the article page.
Do not send everyone on: Google follows the redirect and indexes the website's home title instead of the article.

Run locally: `cd daily && npm install && cd .. && node daily/build.mjs --channel msedge` (`--check` lints only).
