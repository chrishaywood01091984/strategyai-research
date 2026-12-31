#!/usr/bin/env node
/*
 * StrategyAI daily research desk: builds the daily articles and the monthly report from JSON specs.
 *
 *   daily/specs/YYYY-MM-DD.json     four articles a weekday (insight, market, intel, signal)
 *   daily/specs/monthly-YYYY-MM.json the month's report (its synthesis; the articles are pulled in automatically)
 *
 * Output (all under daily/, plus the daily block in sitemap.xml):
 *   daily/<slug>/index.html, daily/<slug>/cover.png    one per article (cover = LinkedIn / Open Graph image)
 *   daily/monthly-YYYY-MM/index.html, cover.png, report.pdf
 *   daily/index.html                                   the archive ("the daily desk")
 *   daily/feed.json                                    read by strategyai.co.uk/research
 *
 * Usage: node daily/build.mjs [--no-images] [--channel chrome|msedge] [--check]
 *   --check   validate and lint only, write nothing (exit 1 on any problem)
 * Images need playwright-core and a Chromium browser (Chrome in CI, Edge on the laptop).
 *
 * Hard rules enforced here (the build fails and nothing is published):
 *   - no company, fund or adviser names: legal suffixes, daily/deny-names.txt, and daily/deny-hashes.txt
 *     (git blob hashes of names that must never appear, so the names themselves are never stored in this public repo)
 *   - no em dashes or spaced en dashes
 *   - every required field present; slugs well formed
 *   - from 28 Dec 2026, every article is tagged and optimised for search: seo_title, description, keywords, listed sectors
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SITE = 'https://research.strategyai.co.uk';
const APP = 'https://strategyai.co.uk/research';
const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const NO_IMAGES = args.includes('--no-images') || CHECK;
const CHANNEL = (args[args.indexOf('--channel') + 1] && args.includes('--channel')) ? args[args.indexOf('--channel') + 1] : (process.env.BROWSER_CHANNEL || 'chrome');

const TRACKS = {
  insight: { label: 'Insight', long: 'Sector insight', colour: '#5E6E7E', on: '#C7D0DC' },
  market: { label: 'Market', long: 'Market movement', colour: '#7A5CA8', on: '#C9B6F2' },
  intel: { label: 'Intel', long: 'Intelligence', colour: '#3E6491', on: '#9CC0EA' },
  signal: { label: 'Signal', long: 'Live signal', colour: '#1D9E75', on: '#7FDDB9' },
};
// The chips the Research page filters on, and the longer sector read each one links to.
const SECTORS = { TMT: 'tmt', 'Financial Services': 'fig', Healthcare: 'healthcare-mandates-forming', Industrials: 'industrials', 'Business Services': 'business-services', 'Energy & Infrastructure': 'energy-infrastructure', 'Materials & Chemicals': 'materials-chemicals', 'Consumer & Retail': 'consumer-retail', 'Real Estate': null, 'Private Equity': 'private-equity' };
const REGIONS = ['UK', 'Europe', 'Middle East', 'Africa'];
const SEO_FROM = '2026-12-28';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON = MONTHS.map((m) => m.slice(0, 3));
const fmtDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MON[m - 1]} ${y}`; };
const fmtMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };

/* ---------------- text safety ---------------- */
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Inline markup allowed in spec text: <strong>, <em>, <b>. Everything else is escaped.
const rich = (s) => esc(s).replace(/&lt;(\/?)(strong|em|b)&gt;/g, '<$1$2>');
const plain = (s) => String(s == null ? '' : s).replace(/<\/?(strong|em|b)>/g, '');
const photoSrc = (p, w) => `${p.url}?w=${w}&q=80&auto=format&fit=crop`;
const attr = (o) => esc(JSON.stringify(o)).replace(/&quot;/g, '&quot;');

/* ---------------- lint ---------------- */
const problems = [];
const norm = (s) => plain(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const gitHash = (s) => crypto.createHash('sha1').update(`blob ${Buffer.byteLength(s)}\0${s}`).digest('hex');
const readList = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean) : []);
const DENY_NAMES = readList(path.join(HERE, 'deny-names.txt')).map(norm).filter(Boolean);
const DENY_HASHES = new Set(readList(path.join(HERE, 'deny-hashes.txt')).map((h) => h.toLowerCase()));
const LEGAL = /\b(plc|ltd|gmbh|s\.p\.a|n\.v|b\.v|oyj|llp|inc|sarl|srl)\b/i;            // case-insensitive suffixes
const LEGAL_CASED = /\b[A-Z][A-Za-z&.-]+ (AG|SA|SE|AB|ASA|SpA|NV|BV)\b/;                  // "Name AG", case-sensitive

function walkText(o, out = []) {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach((x) => walkText(x, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (!['slug', 'track', 'type', 'date', 'month', 'hi'].includes(k)) walkText(v, out); }
  return out;
}
function lint(where, obj) {
  for (const raw of walkText(obj)) {
    const t = plain(raw);
    if (/\u2014/.test(t)) problems.push(`${where}: em dash in "${t.slice(0, 60)}"`);
    if (/\s\u2013\s/.test(t)) problems.push(`${where}: spaced en dash used as a dash in "${t.slice(0, 60)}"`);
    const lm = t.match(LEGAL) || t.match(LEGAL_CASED);
    if (lm) problems.push(`${where}: company legal suffix "${lm[0]}" in "${t.slice(0, 70)}"`);
    const n = ` ${norm(t)} `;
    for (const d of DENY_NAMES) if (n.includes(` ${d} `)) problems.push(`${where}: names a company, fund or adviser ("${d}")`);
    if (DENY_HASHES.size) {
      const w = norm(t).split(' ');
      for (let i = 0; i < w.length; i++) for (let k = 1; k <= 4 && i + k <= w.length; k++) {
        if (DENY_HASHES.has(gitHash(w.slice(i, i + k).join(' ')))) problems.push(`${where}: contains a name on the deny list (hashed)`);
      }
    }
  }
}
function need(where, o, keys) { for (const k of keys) if (o[k] == null || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) problems.push(`${where}: missing ${k}`); }

/* ---------------- load specs ---------------- */
const specDir = path.join(HERE, 'specs');
const files = fs.existsSync(specDir) ? fs.readdirSync(specDir).filter((f) => f.endsWith('.json')).sort() : [];
const days = []; const months = [];
for (const f of files) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(specDir, f), 'utf8')); } catch (e) { problems.push(`${f}: not valid JSON (${e.message})`); continue; }
  if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) {
    if (j.date !== f.slice(0, 10)) problems.push(`${f}: date ${j.date} does not match the file name`);
    need(f, j, ['date', 'articles']);
    (j.articles || []).forEach((a, i) => {
      const w = `${f} #${i + 1}`;
      need(w, a, ['track', 'slug', 'title', 'dek', 'tldr', 'body', 'cover', 'sectors']);
      if (!TRACKS[a.track]) problems.push(`${w}: track must be insight, market, intel or signal`);
      if (!new RegExp(`^${j.date}-(insight|market|intel|signal)-[a-z0-9]+(-[a-z0-9]+)*$`).test(a.slug || '')) problems.push(`${w}: slug must look like ${j.date}-${a.track}-short-words`);
      if (a.slug && a.slug.length > 90) problems.push(`${w}: slug too long`);
      a.date = j.date;
      if (a.seo_title && a.seo_title.length > 47) problems.push(`${w}: seo_title is ${a.seo_title.length} characters, 47 at most`);
      if (a.description && (a.description.length < 70 || a.description.length > 155)) problems.push(`${w}: description is ${a.description.length} characters, must be 70 to 155`);
      if (j.date >= SEO_FROM) {
        need(w, a, ['seo_title', 'description', 'keywords', 'region']);
        if (!Array.isArray(a.keywords) || a.keywords.length < 3 || a.keywords.length > 6) problems.push(`${w}: keywords needs 3 to 6 search phrases`);
        for (const x of a.sectors || []) if (!(x in SECTORS)) problems.push(`${w}: sector "${x}" is not one of ${Object.keys(SECTORS).join(', ')}`);
        if (a.region && !REGIONS.includes(a.region)) problems.push(`${w}: region must be one of ${REGIONS.join(', ')}`);
        if (!a.cover || !a.cover.alt) problems.push(`${w}: cover needs alt text`);
      }
      // Optional real photo (free Unsplash photos only, hotlinked as Unsplash asks) and cover layout.
      if (a.photo && (!/^https:\/\/images\.unsplash\.com\/photo-[\w-]+$/.test(a.photo.url || '') || !a.photo.credit || !/^https:\/\/unsplash\.com\//.test(a.photo.link || ''))) problems.push(`${w}: photo needs url (https://images.unsplash.com/photo-..., no query), credit and link (https://unsplash.com/...)`);
      const lay = a.cover && a.cover.layout;
      if (lay && !['panel', 'photo', 'split'].includes(lay)) problems.push(`${w}: cover.layout must be panel, photo or split`);
      if ((lay === 'photo' || lay === 'split') && !a.photo) problems.push(`${w}: cover.layout ${lay} needs a photo`);
      lint(w, { ...a, photo: undefined });
    });
    days.push(j);
  } else if (/^monthly-\d{4}-\d{2}\.json$/.test(f)) {
    need(f, j, ['month', 'title', 'dek', 'summary', 'sections']);
    if (`monthly-${j.month}.json` !== f) problems.push(`${f}: month ${j.month} does not match the file name`);
    j.slug = `monthly-${j.month}`; j.kind = 'monthly'; j.months = [j.month];
    lint(f, j);
    months.push(j);
  } else if (/^quarterly-\d{4}-q[1-4]\.json$/.test(f)) {
    // Quarterly report (Chris, 16 Dec 2026): same page as the monthly, over three months. quarter: "2026-Q3".
    need(f, j, ['quarter', 'title', 'dek', 'summary', 'sections']);
    const [, qy, qn] = /^(\d{4})-Q([1-4])$/.exec(j.quarter || '') || [];
    if (!qy || `quarterly-${j.quarter.toLowerCase()}.json` !== f) problems.push(`${f}: quarter ${j.quarter} does not match the file name`);
    else {
      j.months = [1, 2, 3].map((k) => `${qy}-${String((qn - 1) * 3 + k).padStart(2, '0')}`);
      j.month = j.months[2]; j.kind = 'quarterly'; j.label = `Q${qn} ${qy}`; j.slug = `quarterly-${j.quarter.toLowerCase()}`;
    }
    lint(f, j);
    months.push(j);
  } else problems.push(`${f}: unexpected file name (YYYY-MM-DD.json, monthly-YYYY-MM.json or quarterly-YYYY-qN.json)`);
}
months.sort((a, b) => (a.month + (a.kind === 'quarterly' ? '1' : '0')).localeCompare(b.month + (b.kind === 'quarterly' ? '1' : '0')));
const period = (m) => m.label || fmtMonth(m.month);
const kindLabel = (m) => (m.kind === 'quarterly' ? 'Quarterly report' : 'Monthly report');
const articles = days.flatMap((d) => d.articles).sort((a, b) => (b.date + order(b.track)).localeCompare(a.date + order(a.track)));
function order(t) { return { insight: '4', market: '3', intel: '2', signal: '1' }[t] || '0'; }
const slugs = new Set();
const seoTitles = new Set();
for (const a of articles) {
  if (slugs.has(a.slug)) problems.push(`duplicate slug ${a.slug}`); slugs.add(a.slug);
  if (a.seo_title && seoTitles.has(a.seo_title)) problems.push(`${a.slug}: seo_title already used by another article`); seoTitles.add(a.seo_title);
}

if (problems.length) {
  console.error(`BUILD STOPPED: ${problems.length} problem(s). Nothing was written.\n - ${[...new Set(problems)].join('\n - ')}`);
  process.exit(1);
}
console.log(`specs ok: ${days.length} day(s), ${articles.length} article(s), ${months.length} monthly or quarterly report(s)`);
if (CHECK) process.exit(0);

/* ---------------- shared page parts ---------------- */
const ICONS = {
  linkedin: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.98 3.5C4.98 4.9 3.9 6 2.5 6S0 4.9 0 3.5 1.1 1 2.5 1s2.48 1.1 2.48 2.5zM0 8h5v16H0V8zm7.5 0h4.8v2.2h.07c.67-1.2 2.3-2.5 4.73-2.5 5.06 0 6 3.3 6 7.6V24h-5v-7.1c0-1.7 0-3.9-2.4-3.9-2.4 0-2.7 1.8-2.7 3.8V24h-5V8z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.9 2H22l-7.5 8.6L23.3 22h-6.8l-5.3-6.9L5.1 22H2l8-9.2L1 2h6.9l4.8 6.4L18.9 2z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/></svg>',
};
const share = () => `<div class="share"><a data-share="linkedin" title="Share on LinkedIn">${ICONS.linkedin}</a><a data-share="x" title="Share on X">${ICONS.x}</a><a data-share="copy" title="Copy link">${ICONS.copy}</a></div>`;
const linkedinBtn = (url) => `<a class="li-share" target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}">${ICONS.linkedin}<span>Share on LinkedIn</span></a>`;
const accent = (title, phrase) => {
  const t = esc(title); if (!phrase) return t;
  const p = esc(phrase); const i = t.indexOf(p);
  return i < 0 ? t : `${t.slice(0, i)}<em>${p}</em>${t.slice(i + p.length)}`;
};

const ORG = { '@type': 'Organization', name: 'StrategyAI', url: 'https://strategyai.co.uk', logo: { '@type': 'ImageObject', url: `${SITE}/assets/brand/sai-icon-256.png` } };
function head({ title, seoTitle, desc, url, image, imageAlt, date, type = 'article', section, tags = [], wordCount, modified = date }) {
  const ld = [{ '@context': 'https://schema.org', '@type': type === 'article' ? 'Article' : 'Report', headline: title, description: desc, image, datePublished: date, dateModified: modified, inLanguage: 'en-GB', author: ORG, publisher: ORG, mainEntityOfPage: url, articleSection: section, keywords: tags.length ? tags.join(', ') : undefined, wordCount }];
  if (section) ld.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Research', APP], ['Daily desk', `${SITE}/daily/`], [title, url]].map(([name, item], k) => ({ '@type': 'ListItem', position: k + 1, name, item })) });
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(seoTitle || title)} | StrategyAI</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:site_name" content="StrategyAI">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="627">
<meta property="og:image:alt" content="${esc(imageAlt)}">
<meta property="article:published_time" content="${date}">
${section ? `<meta property="article:section" content="${esc(section)}">\n` : ''}${tags.map((t) => `<meta property="article:tag" content="${esc(t)}">\n`).join('')}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${image}">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<script>if(new URLSearchParams(location.search).has('embed')||window.self!==window.top){document.documentElement.classList.add('embed')}</script>
<script>/*linkedin-landing: LinkedIn readers land on the website article; search engines and their readers stay on this page, or Google indexes the website's home title instead*/(function(){try{var p=new URLSearchParams(location.search);if(window.self===window.top&&/linkedin|lnkd\\.in/i.test(document.referrer)&&!p.has("embed")&&!p.has("raw")){var s=location.pathname.replace(/\\/+$/,"").split("/").pop();location.replace("${APP}"+(s&&s!=="daily"?"/"+s:"/daily"));}}catch(e){}})();</script>
<link rel="stylesheet" href="/assets/style.css?v=12">
<link rel="stylesheet" href="/daily/daily.css?v=3">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Gloock&family=Hanken+Grotesk:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
</head>`;
}
// Inside the website's frame, links open the website's own article page.
const foot = () => `<script>if(window.self!==window.top)document.querySelectorAll('a[data-r]').forEach(function(a){a.href='${APP}/'+a.dataset.r})</script>
<script src="/assets/config.js?v=8"></script>
<script src="/assets/charts.js?v=10"></script>
<script src="/assets/app.js?v=14"></script>
</body>
</html>
`;

/* ---------------- body blocks ---------------- */
// Named examples in the guides come from the newest checked list (lists/YYYY-MM.json), never from a spec, so the
// "no company names" check on specs stays complete and the examples refresh when the list does.
const listFile = fs.existsSync(path.join(ROOT, 'lists')) ? fs.readdirSync(path.join(ROOT, 'lists')).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().pop() : null;
const LIST = listFile ? JSON.parse(fs.readFileSync(path.join(ROOT, 'lists', listFile), 'utf8')) : null;
function examples({ kinds, exits, max = 4 }) {
  const rows = LIST ? LIST.companies.filter((c) => (exits ? c.sponsorExit : !c.topicOnly && (!kinds || kinds.includes(c.kind)))).sort((x, y) => y.date.localeCompare(x.date)).slice(0, max) : [];
  if (!rows.length) return '';
  return `<h2>Current examples</h2>
  <div class="chartcard" style="padding-bottom:8px"><div class="tablewrap"><table class="ptable"><thead><tr><th>Company</th><th>Event</th><th>What happened</th></tr></thead><tbody>${rows.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.kind)}</td><td>${esc(c.event)} <a style="color:#C9B6F2" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.source)}, ${fmtDate(c.date)}</a></td></tr>`).join('')}</tbody></table></div><div class="src">Original announcements, checked ${fmtDate(LIST.checked)}. The companies have not said they are looking for advisers.</div></div>
  <p><a target="_top" href="${SITE}/companies-needing-consultants/">See the full list for ${fmtMonth(LIST.month)}</a>, or <a target="_top" href="${SITE}/ai-search-and-strategyai/">see how AI search and StrategyAI compare</a>.</p>`;
}
function block(b) {
  if (b.examples) return examples(b.examples);
  if (b.p) return `<p>${rich(b.p)}</p>`;
  if (b.h2) return `<h2>${esc(b.h2)}</h2>`;
  if (b.pull) return `<p class="pull">${rich(b.pull)}</p>`;
  if (b.ul) return `<ul>${b.ul.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>`;
  if (b.kpis) return `<div class="kpis">${b.kpis.map((k) => `<div><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}</div>`;
  if (b.chart) {
    const c = b.chart; const kind = { bars: 'data-bars', area: 'data-area', donut: 'data-donut' }[c.type];
    // charts.js calls the highlight series "gold"; it renders lavender on the 2026-10 theme.
    const data = c.type === 'bars' ? { ...c.data, rows: c.data.rows.map((r) => ({ label: r.label, value: r.value, gold: !!r.hi })) } : c.data;
    return `<div class="chartcard"><div class="ch-h">${esc(c.title)}</div>${c.sub ? `<div class="ch-s">${esc(c.sub)}</div>` : ''}<div ${kind}='${JSON.stringify(data).replace(/'/g, '&#39;').replace(/</g, '\\u003c')}'></div>${c.source ? `<div class="src">${esc(c.source)}</div>` : ''}</div>`;
  }
  if (b.timeline) return `<div class="chartcard dl-timeline"><div class="ch-h">${esc(b.timeline.title || 'The sequence')}</div>${b.timeline.sub ? `<div class="ch-s">${esc(b.timeline.sub)}</div>` : ''}<ol>${b.timeline.steps.map((s) => `<li><span class="when">${esc(s.when)}</span><b>${esc(s.what)}</b>${s.note ? `<span class="note">${rich(s.note)}</span>` : ''}</li>`).join('')}</ol>${b.timeline.source ? `<div class="src">${esc(b.timeline.source)}</div>` : ''}</div>`;
  if (b.callout) return `<div class="tldr dl-callout"><h4>${esc(b.callout.title)}</h4>${b.callout.items ? `<ul>${b.callout.items.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>` : `<p>${rich(b.callout.text)}</p>`}</div>`;
  if (b.table) return `<div class="chartcard" style="padding-bottom:8px"><div class="tablewrap"><table class="ptable"><thead><tr>${b.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr>${r.map((c, i) => `<td>${i === 0 ? `<b>${esc(c)}</b>` : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${b.table.source ? `<div class="src">${esc(b.table.source)}</div>` : ''}</div>`;
  throw new Error(`unknown body block ${JSON.stringify(b).slice(0, 80)}`);
}
const words = (a) => walkText([a.dek, a.tldr, a.body]).map(plain).join(' ').split(/\s+/).length;
const readMin = (a) => Math.max(3, Math.round(words(a) / 220));

// The licence (CC BY 4.0) requires this credit wherever the funding or exit figures appear.
const TECHEU = ' Funding and exit records are from Tech.eu Funding Explorer (<a href="https://funding.tech.eu/">funding.tech.eu</a>), used under the Creative Commons Attribution 4.0 licence; StrategyAI calculated the figures.';
const usesFunding = (a) => ['market', 'intel'].includes(a.track) || (a.track === 'insight' && !a.method) || /growth (compan|capital)|overdue to raise|exit-ready/i.test(JSON.stringify(a.body));
const METHOD = {
  market: 'Figures come from StrategyAI\'s market view of venture- and growth-backed companies across Europe, rebuilt every morning. A company is <strong>overdue to raise</strong> when the time since its last round is longer than the usual gap for companies at the same stage. Capital and round counts compare the last two quarters with the two before. No company is named.',
  intel: 'Figures come from StrategyAI\'s market view of venture- and growth-backed companies across Europe, rebuilt every morning. <strong>Exit-ready</strong> means the top 10% of companies on StrategyAI\'s exit-readiness score; <strong>overdue to raise</strong> means the time since the last round is longer than the usual gap for companies at the same stage. No company is named.',
  insight: 'Figures come from StrategyAI\'s market view of venture- and growth-backed companies across Europe, rebuilt every morning, and from its judged feed of live company signals. A company is <strong>overdue to raise</strong> when the time since its last round is longer than the usual gap for companies at the same stage; <strong>exit-ready</strong> means the top 10% on StrategyAI\'s exit-readiness score. No company is named.',
  signal: 'This is one live signal from StrategyAI\'s judged feed, described by size, sector and region only. The dates come from the company\'s own announcements and public filings. StrategyAI does not name the company, its advisers or its investors here; members see the full record, the people and the route in.',
};

const updated = (a) => (LIST && LIST.checked > a.date && a.body.some((b) => b.examples) ? LIST.checked : a.date);

/* ---------------- article page ---------------- */
function articlePage(a, day) {
  const url = `${SITE}/daily/${a.slug}/`; const img = `${url}cover.png`; const T = TRACKS[a.track];
  const siblings = day.articles.filter((x) => x.slug !== a.slug);
  const recent = articles.filter((x) => x.date < a.date).slice(0, 4 - siblings.length);
  const more = [...siblings, ...recent].map((x) => [x.slug, x.title, `${TRACKS[x.track].label} · ${fmtDate(x.date)}`]);
  const desc = plain(a.description || a.dek);
  // Plain links in the page itself: this is how a search engine finds the older pieces and the sector reads.
  const shown = new Set(more.map((x) => x[0]));
  const related = articles.filter((x) => x.slug !== a.slug && !shown.has(x.slug) && x.sectors.some((k) => a.sectors.includes(k))).slice(0, 3);
  const reads = a.sectors.filter((k) => SECTORS[k]);
  const tags = [...new Set([...a.sectors, a.region || 'EMEA', T.label, ...(a.keywords || [])])];
  return `${head({ title: a.title, seoTitle: a.seo_title, desc, url, image: img, imageAlt: a.cover.alt || a.title, date: a.date, section: a.sectors[0], tags, wordCount: words(a), modified: updated(a) })}
<body data-more='${esc(JSON.stringify(more))}' data-track="${a.track}">

<article class="article daily">
  ${a.photo
    ? `<div class="a-hero dl-photo"><img src="${photoSrc(a.photo, 1600)}" alt="" loading="eager"></div>\n  <p class="dl-credit">Photo: <a href="${esc(a.photo.link)}?utm_source=strategyai&utm_medium=referral" target="_blank" rel="noopener">${esc(a.photo.credit)}</a> on Unsplash</p>`
    : `<div class="a-hero dl-cover"><img src="cover.png" alt="${esc(a.cover.alt || a.title)}" width="1200" height="627"></div>`}
  <div class="chips">
    <span class="chip-tag solid dl-${a.track}">${esc(T.label)}</span>
    <span class="chip-tag">Daily desk</span>
    ${a.sectors.map((s) => `<span class="chip-tag">${esc(s)}</span>`).join('\n    ')}
    <span class="chip-tag">${esc(a.region || 'EMEA')}</span>
  </div>
  <h1>${accent(a.title, a.accent)}</h1>
  <p class="a-dek">${rich(a.dek)}</p>

  <div class="byline">
    <div class="avatars"><span>SA</span></div>
    <span>StrategyAI Research</span><span>·</span><span>${fmtDate(a.date)}</span>${updated(a) !== a.date ? `<span>·</span><span>Examples updated ${fmtDate(updated(a))}</span>` : ''}<span>·</span><span>${readMin(a)} min read</span>
    ${share()}
  </div>

  <div class="tldr">
    <h4>What you need to know</h4>
    <ul>
      ${a.tldr.map((t) => `<li>${rich(t)}</li>`).join('\n      ')}
    </ul>
  </div>

  ${a.photo ? `<figure class="dl-fig"><img src="cover.png" alt="${esc(a.cover.alt || a.title)}" width="1200" height="627" loading="lazy"></figure>` : ''}

  ${a.body.map(block).join('\n\n  ')}

  <h2>How to read this</h2>
  <p class="dl-method">${a.method ? rich(a.method) : METHOD[a.track]}${usesFunding(a) ? TECHEU : ''}</p>

  <h2>Related reading</h2>
  <ul class="dl-related">
    ${[...related.map((x) => `<li><a target="_top" data-r="${x.slug}" href="/daily/${x.slug}/">${esc(x.title)}</a></li>`), ...reads.map((k) => `<li><a target="_top" data-r="${SECTORS[k]}" href="/${SECTORS[k]}">${esc(k)}: the sector read</a></li>`), '<li><a target="_top" data-r="daily" href="/daily/">Every piece from the daily desk</a></li>'].join('\n    ')}
  </ul>

  <div class="engage">
    <button class="like-btn" data-slug="${a.slug}"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-10-9.2C.4 8.3 2 5 5.2 5c2 0 3.3 1.1 4.1 2.3C10.1 6.1 11.4 5 13.4 5 16.6 5 18.2 8.3 16.6 11.8 14.1 16.4 12 21 12 21z"/></svg> <span class="count">0</span> Like this</button>
    ${linkedinBtn(url)}
    ${share()}
  </div>

  <div class="cta-band" style="margin-top:40px">
    <div><h2 style="margin:0 0 8px">${esc(a.cta || 'See the mandates forming in your sectors.')}</h2><p>StrategyAI ranks the companies behind these patterns, with the evidence, the people and the route in, before the brief is written.</p></div>
    <a class="btn btn-solid" target="_top" href="https://strategyai.co.uk/client-access" style="white-space:nowrap">Request access</a>
  </div>
</article>

${foot()}`;
}

/* ---------------- monthly report page ---------------- */
function monthlyPage(m) {
  const url = `${SITE}/daily/${m.slug}/`; const img = `${url}cover.png`;
  const inMonth = articles.filter((a) => m.months.some((x) => a.date.startsWith(x)));
  const byTrack = (t) => inMonth.filter((a) => a.track === t).sort((x, y) => x.date.localeCompare(y.date));
  const sectors = new Set(inMonth.flatMap((a) => a.sectors));
  const daysN = new Set(inMonth.map((a) => a.date)).size;
  const kpis = m.kpis || [
    { value: String(inMonth.length), label: 'daily pieces this month' },
    { value: String(daysN), label: 'publishing days' },
    { value: String(sectors.size), label: 'sectors covered' },
    { value: String(byTrack('signal').length), label: 'live signals read, none named' },
  ];
  const card = (a) => `<a class="dl-card" target="_top" data-r="${a.slug}" href="/daily/${a.slug}/"><img src="../${a.slug}/cover.png" alt="" loading="lazy"><span class="dl-k">${fmtDate(a.date)}</span><b>${esc(a.title)}</b><span class="dl-d">${esc(plain(a.dek))}</span></a>`;
  const sec = (t) => {
    const s = m.sections[t] || {}; const list = byTrack(t);
    return `<h2>${esc(s.title || TRACKS[t].long)}</h2>
  ${(s.paras || []).map((p) => `<p>${rich(p)}</p>`).join('\n  ')}
  ${(s.blocks || []).map(block).join('\n  ')}
  ${list.length ? `<div class="dl-grid">${list.map(card).join('')}</div>` : inMonth.length ? '<p class="dl-method">No pieces in this track in this period.</p>' : ''}`;
  };
  return `${head({ title: m.title, seoTitle: `EMEA advisory market report, ${period(m)}`, desc: plain(m.dek), url, image: img, imageAlt: m.title, date: `${m.month}-01`, type: 'report' })}
<body data-more='${esc(JSON.stringify(months.filter((x) => x.slug !== m.slug).slice(-3).map((x) => [x.slug, x.title, kindLabel(x)])))}'>

<article class="article daily monthly">
  <div class="a-hero dl-cover"><img src="cover.png" alt="${esc(m.title)}" width="1200" height="627"></div>
  <div class="chips">
    <span class="chip-tag solid">${kindLabel(m)}</span>
    <span class="chip-tag">${esc(period(m))}</span>
    <span class="chip-tag">Insight · Market · Intel · Signal</span>
    <span class="chip-tag">EMEA</span>
  </div>
  <h1>${accent(m.title, m.accent)}</h1>
  <p class="a-dek">${rich(m.dek)}</p>

  <div class="byline">
    <div class="avatars"><span>SA</span></div>
    <span>StrategyAI Research</span><span>·</span><span>${esc(period(m))}</span>${inMonth.length ? `<span>·</span><span>${inMonth.length} pieces</span>` : ''}
    <a class="dl-pdf" href="report.pdf" target="_blank" rel="noopener">Download PDF</a>
    ${share()}
  </div>

  <div class="tldr">
    <h4>The ${m.kind === 'quarterly' ? 'quarter' : 'month'} in brief</h4>
    <ul>
      ${m.summary.map((t) => `<li>${rich(t)}</li>`).join('\n      ')}
    </ul>
  </div>

  <div class="kpis">${kpis.map((k) => `<div><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}</div>

  ${(m.intro || []).map((p) => `<p>${rich(p)}</p>`).join('\n  ')}

  ${['insight', 'market', 'intel', 'signal'].filter((t) => t !== 'insight' || byTrack(t).length || m.sections[t]).map(sec).join('\n\n  ')}

  ${m.outlook ? `<h2>${esc(m.outlook.title || 'What to watch next month')}</h2>\n  ${(m.outlook.paras || []).map((p) => `<p>${rich(p)}</p>`).join('\n  ')}` : ''}

  <h2>How to read this</h2>
  <p class="dl-method">${m.method ? rich(m.method).replace('(funding.tech.eu)', '(<a href="https://funding.tech.eu/">funding.tech.eu</a>)') : `This report gathers every piece from StrategyAI's daily desk in ${esc(period(m))}.`}${m.method ? '' : ` Market and intelligence figures come from StrategyAI's market view of venture- and growth-backed companies across Europe; each piece quotes the figures as they stood on its day.${TECHEU} Signals are live, judged company events described without naming the company. No company, client, fund or adviser is named.`}</p>

  <div class="engage">
    ${linkedinBtn(url)}
    ${share()}
  </div>

  <div class="cta-band" style="margin-top:40px">
    <div><h2 style="margin:0 0 8px">Get these patterns for your own sectors.</h2><p>StrategyAI ranks the companies behind them, with the evidence, the people and the route in.</p></div>
    <a class="btn btn-solid" target="_top" href="https://strategyai.co.uk/client-access" style="white-space:nowrap">Request access</a>
  </div>
</article>

${foot()}`;
}

/* ---------------- archive page ---------------- */
function archivePage() {
  const url = `${SITE}/daily/`;
  const byDay = new Map(); for (const a of articles) { if (!byDay.has(a.date)) byDay.set(a.date, []); byDay.get(a.date).push(a); }
  const card = (a) => `<a class="dl-card" target="_top" data-r="${a.slug}" href="/daily/${a.slug}/"><img src="${a.slug}/cover.png" alt="" loading="lazy"><span class="dl-k dl-${a.track}">${TRACKS[a.track].label}</span><b>${esc(a.title)}</b><span class="dl-d">${esc(plain(a.dek))}</span></a>`;
  const monthCards = [...months].reverse().map((m) => `<a class="dl-card dl-month" target="_top" data-r="${m.slug}" href="/daily/${m.slug}/"><img src="${m.slug}/cover.png" alt="" loading="lazy"><span class="dl-k">${kindLabel(m)} · ${esc(period(m))}</span><b>${esc(m.title)}</b><span class="dl-d">${esc(plain(m.dek))}</span></a>`).join('');
  return `${head({ title: 'The daily desk: insight, market, intel and signal, every weekday', seoTitle: 'The daily desk: EMEA advisory market reads', desc: 'Four reads every weekday from StrategyAI: one sector insight, one market movement, one piece of intelligence from our data and one live signal.', url, image: `${SITE}/assets/og/og-home.png`, imageAlt: 'StrategyAI daily desk', date: articles[0] ? articles[0].date : '' })}
<body>
<article class="article daily archive">
  <div class="chips"><span class="chip-tag solid">Daily desk</span><span class="chip-tag">Every weekday</span><span class="chip-tag">EMEA</span></div>
  <h1>Insight, market, intel and signal, <em>every weekday.</em></h1>
  <p class="a-dek">Four reads from StrategyAI each weekday: one sector insight, one market movement, one piece of intelligence from our own data, and one live signal. No company is ever named.</p>
  ${monthCards ? `<h2>Monthly reports</h2><div class="dl-grid">${monthCards}</div>` : ''}
  ${[...byDay.entries()].map(([d, list]) => `<h2>${fmtDate(d)}</h2><div class="dl-grid">${list.map(card).join('')}</div>`).join('\n  ')}
</article>
${foot()}`;
}

/* ---------------- cover image (1200 x 627) ---------------- */
const ICON = fs.readFileSync(path.join(ROOT, 'assets/brand/sai-icon-256.png')).toString('base64');
function coverVisual(v, T) {
  if (!v) return '';
  if (v.type === 'bars') {
    const max = Math.max(...v.rows.map((r) => r.value), v.line ? v.line.value : 0) || 1;
    const line = v.line ? `<div class="vline" style="left:calc(132px + (100% - 198px) * ${(v.line.value / max).toFixed(4)})"><span>${esc(v.line.label)}</span></div>` : '';
    return `<div class="bars">${v.title ? `<div class="vt">${esc(v.title)}</div>` : ''}<div class="rows">${line}${v.rows.map((r) => `<div class="row"><div class="lab">${esc(r.label)}</div><div class="track"><div class="bar${r.hi ? ' hi' : ''}" style="width:${(r.value / max) * 100}%"></div></div><div class="val">${esc(r.display || `${r.value}${v.unit || ''}`)}</div></div>`).join('')}</div></div>`;
  }
  if (v.type === 'split') return `<div class="split">${v.cells.map((c, i) => `<div class="cell${i === 0 ? ' a' : ''}"><div class="big">${esc(c.value)}</div><div class="cl">${esc(c.label)}</div></div>`).join('')}</div>`;
  if (v.type === 'timeline') return `<div class="tl">${v.title ? `<div class="vt">${esc(v.title)}</div>` : ''}${v.steps.map((s, i) => `<div class="st"><div class="dot${i === v.steps.length - 1 ? ' last' : ''}"></div><div><div class="w">${esc(s.when)}</div><div class="x">${esc(s.what)}</div></div></div>`).join('')}</div>`;
  if (v.type === 'big') return `<div class="bigone"><div class="big">${esc(v.value)}</div><div class="cl">${esc(v.label)}</div></div>`;
  if (v.type === 'month') return `<div class="split m3">${v.cells.map((c, i) => `<div class="cell${i === 0 ? ' a' : ''}"><div class="big">${esc(c.value)}</div><div class="cl">${esc(c.label)}</div></div>`).join('')}</div>`;
  return '';
}
function coverHtml({ kicker, pill, pillColour, headline, accentPhrase, sub, visual, dateLabel, layout, photo }) {
  const lay = photo && (layout === 'photo' || layout === 'split') ? layout : 'panel';
  const ph = photo ? photoSrc(photo, 1400) : '';
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Gloock&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box}html{font-synthesis:none}
body{width:1200px;height:627px;overflow:hidden;background:#0F1B2D}
.c{position:relative;width:1200px;height:627px;overflow:hidden;color:#fff;font-family:'Hanken Grotesk',sans-serif;
  background:radial-gradient(ellipse at 82% 0%,#1B2F4D 0%,#0F1B2D 58%),#0F1B2D;display:grid;grid-template-columns:600px 1fr;gap:44px;padding:56px 60px 46px}
.c:before{content:"";position:absolute;left:0;top:0;right:0;height:6px;background:linear-gradient(90deg,#7A4FA0,#3E6491,#1D9E75)}
.c:after{content:"";position:absolute;inset:0;pointer-events:none;opacity:.55;
  background-image:radial-gradient(rgba(201,182,242,.35) 1.4px,transparent 2px),radial-gradient(rgba(159,176,196,.22) 1.2px,transparent 1.8px);
  background-size:84px 84px,132px 132px;background-position:22px 30px,70px 64px;
  -webkit-mask-image:linear-gradient(90deg,transparent 0%,transparent 40%,#000 100%);mask-image:linear-gradient(90deg,transparent 0%,transparent 40%,#000 100%)}
.l{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:space-between;min-width:0}
.k{display:flex;align-items:center;gap:14px;font-size:15px;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:#C9B6F2}
.pill{font-size:13px;letter-spacing:.16em;font-weight:700;color:#fff;background:${pillColour};padding:7px 13px;border-radius:999px}
h1{font-family:'Gloock',serif;font-weight:400;font-size:${headline.length > 70 ? 46 : headline.length > 52 ? 52 : 60}px;line-height:1.06;letter-spacing:-.005em;color:#fff;margin-top:26px;text-wrap:balance}
h1 em{font-style:normal;color:#C9B6F2}
.sub{font-size:19px;line-height:1.5;color:#C7D0DC;margin-top:18px;max-width:30em}
.f{display:flex;align-items:center;gap:14px;font-size:15px;color:#9FB0C4;letter-spacing:.04em}
.f img{width:44px;height:44px;border-radius:10px}
.f b{font-family:'Gloock',serif;font-weight:400;font-size:22px;color:#fff;letter-spacing:0}
.f .sep{width:1px;height:22px;background:rgba(255,255,255,.2)}
.r{position:relative;z-index:2;display:flex;align-items:center}
.panel{width:100%;background:rgba(255,255,255,.04);border:1px solid rgba(201,182,242,.22);border-radius:18px;padding:28px 28px 26px;box-shadow:0 30px 70px -30px rgba(0,0,0,.6)}
.vt{font-size:12.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#9FB0C4;margin-bottom:18px}
.rows{position:relative;display:grid;gap:14px}
.row{display:grid;grid-template-columns:120px 1fr 54px;gap:12px;align-items:center}
.lab{font-size:15px;color:#DCE4EE;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.track{position:relative;height:22px}
.bar{height:22px;border-radius:4px;background:#4d7fa0}.bar.hi{background:#C9B6F2}
.val{font-size:15px;font-weight:700;color:#fff;text-align:right}
.vline{position:absolute;top:-8px;bottom:-8px;width:0;border-left:2px dashed #B89BE8;z-index:3}
.vline span{position:absolute;bottom:-24px;left:-4px;white-space:nowrap;font-size:12px;font-weight:700;color:#C9B6F2;letter-spacing:.06em}
.split{display:grid;grid-template-columns:1fr 1fr;gap:16px}.split.m3{grid-template-columns:1fr 1fr 1fr}
.cell{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:26px 20px}
.cell.a{border-color:rgba(201,182,242,.5);background:rgba(201,182,242,.08)}
.big{font-family:'Gloock',serif;font-size:76px;line-height:1;color:#fff}.cell.a .big{color:#C9B6F2}.m3 .big{font-size:58px}
.cl{font-size:15px;line-height:1.4;color:#C7D0DC;margin-top:12px}
.bigone .big{font-size:150px;color:#C9B6F2}.bigone .cl{font-size:19px}
.tl{position:relative;padding-left:6px}
.st{position:relative;display:grid;grid-template-columns:34px 1fr;gap:6px;padding-bottom:20px}
.st:last-child{padding-bottom:0}
.st:before{content:"";position:absolute;left:9px;top:20px;bottom:-2px;width:2px;background:linear-gradient(#7A4FA0,#3E6491)}
.st:last-child:before{display:none}
.dot{width:20px;height:20px;border-radius:50%;border:3px solid #C9B6F2;background:#0F1B2D;margin-top:2px}.dot.last{background:#1D9E75;border-color:#1D9E75}
.w{font-size:13px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#9FB0C4}
.x{font-family:'Gloock',serif;font-size:25px;line-height:1.15;color:#fff;margin-top:3px}
.c.photo{background:linear-gradient(90deg,rgba(15,27,45,.97) 0%,rgba(15,27,45,.88) 46%,rgba(15,27,45,.30) 100%),url('${ph}') center/cover,#0F1B2D}
.c.photo:after,.c.split:after{display:none}
.c.photo .panel,.c.split .panel{background:rgba(15,27,45,.80);border-color:rgba(201,182,242,.35)}
.c.photo .r{align-items:flex-end}
.c.split{grid-template-columns:560px 1fr}
.c.split .ph{position:absolute;top:0;right:0;bottom:0;width:640px;background:url('${ph}') center/cover}
.c.split .ph:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#0F1B2D 0%,rgba(15,27,45,.10) 38%,rgba(15,27,45,.20) 100%)}
.c.split .r{align-items:flex-end;padding-left:40px}
</style></head><body><div class="c ${lay}">${lay === 'split' ? '<div class="ph"></div>' : ''}
<div class="l"><div><div class="k"><span>◆ ${esc(kicker)}</span>${pill ? `<span class="pill">${esc(pill)}</span>` : ''}</div>
<h1>${accent(headline, accentPhrase)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
<div class="f"><img src="data:image/png;base64,${ICON}" alt=""><b>StrategyAI</b><span class="sep"></span><span>strategyai.co.uk/research</span><span class="sep"></span><span>${esc(dateLabel)}</span></div></div>
<div class="r"><div class="panel">${coverVisual(visual)}</div></div>
</div></body></html>`;
}

/* ---------------- write ---------------- */
const out = (rel, s) => { const f = path.join(ROOT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== s) { fs.writeFileSync(f, s); console.log(`wrote ${rel}`); } };
const coverJobs = []; const pdfJobs = [];
for (const day of days) for (const a of day.articles) {
  out(`daily/${a.slug}/index.html`, articlePage(a, day));
  const T = TRACKS[a.track];
  coverJobs.push({ dir: `daily/${a.slug}`, html: coverHtml({ kicker: 'StrategyAI Research', pill: T.label, pillColour: T.colour, headline: a.cover.headline || a.title, accentPhrase: a.cover.accent, sub: a.cover.sub, visual: a.cover.visual, dateLabel: fmtDate(a.date), layout: a.cover.layout, photo: a.photo }) });
}
for (const m of months) {
  out(`daily/${m.slug}/index.html`, monthlyPage(m));
  const inMonth = articles.filter((a) => m.months.some((x) => a.date.startsWith(x)));
  const visual = (m.cover && m.cover.visual) || { type: 'month', cells: ['market', 'intel', 'signal'].map((t) => ({ value: String(inMonth.filter((a) => a.track === t).length), label: `${TRACKS[t].label} pieces` })) };
  coverJobs.push({ dir: `daily/${m.slug}`, html: coverHtml({ kicker: `StrategyAI ${kindLabel(m).replace('report', 'Report')}`, pill: period(m), pillColour: '#7A4FA0', headline: (m.cover && m.cover.headline) || m.title, accentPhrase: (m.cover && m.cover.accent) || m.accent, sub: m.cover && m.cover.sub, visual, dateLabel: period(m) }) });
  pdfJobs.push({ dir: `daily/${m.slug}`, url: `/daily/${m.slug}/?raw=1&print=1` });
}
out('daily/index.html', archivePage());

const feed = {
  updated: new Date().toISOString(),
  articles: articles.map((a) => ({ slug: a.slug, date: a.date, track: a.track, trackLabel: TRACKS[a.track].label, title: a.title, dek: plain(a.dek), sectors: a.sectors, region: a.region || 'EMEA', photo: a.photo ? { url: photoSrc(a.photo, 1400), credit: a.photo.credit, link: a.photo.link } : undefined, readMin: readMin(a), url: `${APP}/${a.slug}`, share: `${SITE}/daily/${a.slug}/`, cover: `${SITE}/daily/${a.slug}/cover.png` })),
  monthly: [...months].reverse().map((m) => ({ slug: m.slug, month: m.month, kind: m.kind, label: period(m), title: m.title, dek: plain(m.dek), url: `${APP}/${m.slug}`, share: `${SITE}/daily/${m.slug}/`, cover: `${SITE}/daily/${m.slug}/cover.png`, pdf: `${SITE}/daily/${m.slug}/report.pdf` })),
};
const feedPrev = fs.existsSync(path.join(HERE, 'feed.json')) ? JSON.parse(fs.readFileSync(path.join(HERE, 'feed.json'), 'utf8')) : null;
if (!feedPrev || JSON.stringify({ ...feedPrev, updated: 0 }) !== JSON.stringify({ ...feed, updated: 0 })) out('daily/feed.json', `${JSON.stringify(feed, null, 1)}\n`);

// sitemap: the daily block is rewritten between markers.
const smf = path.join(ROOT, 'sitemap.xml'); let sm = fs.readFileSync(smf, 'utf8');
const block_ = `<!-- daily:start -->\n  <url><loc>${SITE}/daily/</loc><changefreq>daily</changefreq><priority>0.8</priority></url>\n${[...months.map((m) => `  <url><loc>${SITE}/daily/${m.slug}/</loc><lastmod>${m.month}-01</lastmod><priority>0.8</priority></url>`), ...articles.map((a) => `  <url><loc>${SITE}/daily/${a.slug}/</loc><lastmod>${updated(a)}</lastmod><priority>0.6</priority></url>`)].join('\n')}\n  <!-- daily:end -->`;
sm = /<!-- daily:start -->[\s\S]*<!-- daily:end -->/.test(sm) ? sm.replace(/<!-- daily:start -->[\s\S]*<!-- daily:end -->/, block_) : sm.replace('</urlset>', `  ${block_}\n</urlset>`);
out('sitemap.xml', sm);

/* ---------------- images ---------------- */
if (!NO_IMAGES) {
  const hashOf = (s) => crypto.createHash('sha1').update(s).digest('hex');
  const todo = coverJobs.filter((j) => { const h = path.join(ROOT, j.dir, '.cover-hash'); return !fs.existsSync(path.join(ROOT, j.dir, 'cover.png')) || !fs.existsSync(h) || fs.readFileSync(h, 'utf8').trim() !== hashOf(j.html); });
  const pdfTodo = pdfJobs.filter((j) => { const h = path.join(ROOT, j.dir, '.pdf-hash'); const page = fs.readFileSync(path.join(ROOT, j.dir, 'index.html'), 'utf8'); j.hash = hashOf(page); return !fs.existsSync(path.join(ROOT, j.dir, 'report.pdf')) || !fs.existsSync(h) || fs.readFileSync(h, 'utf8').trim() !== j.hash; });
  if (todo.length || pdfTodo.length) {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ channel: CHANNEL, headless: true });
    const page = await browser.newPage({ viewport: { width: 1200, height: 627 }, deviceScaleFactor: 1 });
    for (const j of todo) {
      await page.setContent(j.html, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(ROOT, j.dir, 'cover.png'), clip: { x: 0, y: 0, width: 1200, height: 627 } });
      fs.writeFileSync(path.join(ROOT, j.dir, '.cover-hash'), hashOf(j.html));
      console.log(`cover ${j.dir}/cover.png`);
    }
    if (pdfTodo.length) {
      // Serve the repo locally so the report renders with the site's own CSS, scripts and images.
      const http = await import('node:http');
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.svg': 'image/svg+xml' };
      const srv = http.createServer((req, res) => {
        let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
        const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
      });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${srv.address().port}`;
      const pp = await browser.newPage({ viewport: { width: 1240, height: 1600 } });
      for (const j of pdfTodo) {
        await pp.goto(base + j.url, { waitUntil: 'networkidle' });
        await pp.evaluate(() => document.fonts.ready);
        await pp.emulateMedia({ media: 'print' });
        await pp.pdf({ path: path.join(ROOT, j.dir, 'report.pdf'), format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '16mm', left: '12mm', right: '12mm' } });
        fs.writeFileSync(path.join(ROOT, j.dir, '.pdf-hash'), j.hash);
        console.log(`pdf ${j.dir}/report.pdf`);
      }
      srv.close();
    }
    await browser.close();
  }
}
console.log('build done');
