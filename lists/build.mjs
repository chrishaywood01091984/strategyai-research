#!/usr/bin/env node
/*
 * Named company lists (Chris, 29 Dec 2026: "Yes, name companies"). One data file a month feeds five pages, so they cannot disagree.
 *   lists/YYYY-MM.json  ->  /companies-needing-consultants/ and one page per topic (TOPICS), newest month at the stable address,
 *                           older months at <page>/YYYY-MM/, plus the lists block in sitemap.xml and llms.txt.
 * Usage: node lists/build.mjs [--check]
 * Separate from daily/, whose "no company names" check is unchanged. The build stops if an entry has no original source,
 * is out of date, or names a company that a daily signal piece describes anonymously (daily/deny-hashes.txt).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SITE = 'https://research.strategyai.co.uk';
const HUB = 'companies-needing-consultants';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym) => `${MONTHS[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const day = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TOPICS = {
  'private-equity-acquisitions-and-carve-outs': {
    title: (m) => `Private equity acquisitions and carve-outs, UK and Europe, ${m}`, accent: 'acquisitions and carve-outs',
    seo: (m) => `Private equity deals and carve-outs, ${m}`, nav: 'Private equity acquisitions and carve-outs',
    lead: (n) => `${n} UK and European businesses that have a new investor or are being separated from a parent, each linked to the original announcement.`,
    cols: [['deal', 'Buyer and seller'], ['stage', 'Stage']],
    why: 'A new owner usually wants a first plan within months. A business leaving a parent also has to replace the finance, IT and HR it used to share.',
  },
  'strategic-reviews-and-restructuring': {
    title: (m) => `Companies in strategic review or restructuring, UK and Europe, ${m}`, accent: 'strategic review or restructuring',
    seo: (m) => `Strategic reviews and restructuring, ${m}`, nav: 'Strategic reviews and restructuring',
    lead: (n) => `${n} UK and European companies that have announced a review, a disposal, a restructuring or a possible offer, each linked to the original announcement.`,
    cols: [['stage', 'Stage']],
    why: 'A review asks questions that management cannot always answer alone: what to keep, what to sell and what the rest costs to run.',
  },
  'profit-warnings': {
    title: (m) => `Profit warnings and lowered guidance, UK and Europe, ${m}`, accent: 'Profit warnings',
    seo: (m) => `UK and European profit warnings, ${m}`, nav: 'Profit warnings and lowered guidance',
    lead: (n) => `${n} UK and European companies that have told investors to expect less, with the figures they gave and a link to each announcement.`,
    cols: [['guidance', 'What they now expect']],
    why: 'After lowering guidance, a board has to show what it is doing about costs, cash and pricing before the next results date.',
  },
  'leadership-changes': {
    title: (m) => `New CEOs and CFOs at UK and European companies, ${m}`, accent: 'New CEOs and CFOs',
    seo: (m) => `New CEOs and CFOs, UK and Europe, ${m}`, nav: 'New CEOs and CFOs',
    lead: (n) => `${n} UK and European companies with a new chief executive or finance chief, with start dates and a link to each announcement.`,
    cols: [['starts', 'Starts']],
    why: 'New leaders tend to review what they inherit. The weeks around the start date are when those reviews take shape.',
  },
};

/* ---------------- load and check ---------------- */
const problems = [];
const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const gitHash = (s) => crypto.createHash('sha1').update(`blob ${Buffer.byteLength(s)}\0${s}`).digest('hex');
const denied = new Set(fs.readFileSync(path.join(ROOT, 'daily/deny-hashes.txt'), 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim().toLowerCase()).filter(Boolean));
const issues = fs.readdirSync(HERE).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().map((f) => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')) }));
for (const it of issues) {
  if (`${it.month}.json` !== it.file || !/^\d{4}-\d{2}-\d{2}$/.test(it.checked || '')) problems.push(`${it.file}: month or checked date is wrong`);
  const names = new Set();
  for (const c of it.companies) {
    const w = `${it.file} ${c.name}`; const t = TOPICS[c.topic];
    if (!t) { problems.push(`${w}: unknown topic ${c.topic}`); continue; }
    for (const k of ['name', 'country', 'sector', 'date', 'event', 'note', 'need', 'buyer', 'when', 'source', 'url', ...t.cols.map((x) => x[0])]) if (!c[k]) problems.push(`${w}: missing ${k}`);
    if (!/^https:\/\//.test(c.url || '') || /news\.google|consultancy\.uk|bebeez|marketscreener/.test(c.url || '')) problems.push(`${w}: the source must be the original announcement`);
    const age = (Date.parse(it.checked) - Date.parse(c.date)) / 864e5;
    if (!(age >= 0 && age <= 60)) problems.push(`${w}: event is ${Math.round(age)} days old on the check date, 60 at most`);
    if (names.has(c.name)) problems.push(`${w}: listed twice`); names.add(c.name);
    if (/\u2014|\s\u2013\s/.test(JSON.stringify(c))) problems.push(`${w}: dash used as punctuation`);
    const words = norm(c.name).split(' ');
    for (let i = 0; i < words.length; i++) for (let k = 1; i + k <= words.length; k++) if (denied.has(gitHash(words.slice(i, i + k).join(' ')))) problems.push(`${w}: described anonymously in a daily signal piece, so it cannot be named here`);
  }
}
if (problems.length) { console.error(`BUILD STOPPED: nothing was written.\n - ${[...new Set(problems)].join('\n - ')}`); process.exit(1); }
console.log(`lists ok: ${issues.map((i) => `${i.month} ${i.companies.length} companies`).join(', ')}`);
if (process.argv.includes('--check')) process.exit(0);

/* ---------------- page ---------------- */
const ORG = { '@type': 'Organization', name: 'StrategyAI', url: 'https://strategyai.co.uk', logo: { '@type': 'ImageObject', url: `${SITE}/assets/brand/sai-icon-256.png` } };
const latest = issues.at(-1);
const slugId = (s) => norm(s).replace(/ /g, '-');
const src = (c) => `<a href="${esc(c.url)}" rel="noopener" target="_blank">${esc(c.source)}</a>`;
const listWords = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

function page(slug, it) {
  const topic = TOPICS[slug]; const hub = !topic; const m = monthName(it.month); const old = it !== latest;
  const rows = it.companies.filter((c) => (hub ? c.monthly : c.topic === slug)).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  const url = `${SITE}/${slug}/${old ? `${it.month}/` : ''}`;
  const title = hub ? `Companies likely to need consultants: UK and Europe, ${m}` : topic.title(m);
  const seo = hub ? `Companies likely to need consultants, ${m}` : topic.seo(m);
  const accent = hub ? 'likely to need consultants' : topic.accent;
  const countries = [...new Set(rows.map((c) => c.country))];
  const lead = hub
    ? `${rows.length} companies in ${countries.length} countries where a recent public event often leads to consulting work: a new owner, a separation, a review, lower guidance or a new leader. Every event links to the original announcement.`
    : topic.lead(rows.length);
  const names = rows.slice(0, 3).map((c) => c.name);
  const desc = `${rows.length} companies${hub ? ' in the UK and Europe' : ''}, including ${listWords(names)}. Linked to original announcements, checked ${day(it.checked)}.`;
  const cols = hub ? [] : topic.cols;
  const others = Object.entries(TOPICS).filter(([k]) => k !== slug && it.companies.some((c) => c.topic === k));
  const past = issues.filter((x) => x !== it && x.companies.some((c) => hub ? c.monthly : c.topic === slug)).reverse();
  const ld = [
    { '@context': 'https://schema.org', '@type': 'Article', headline: title, description: desc, image: `${SITE}/assets/img/market-outlook.jpg`, datePublished: it.published || it.checked, dateModified: it.checked, inLanguage: 'en-GB', author: ORG, publisher: ORG, mainEntityOfPage: url },
    { '@context': 'https://schema.org', '@type': 'ItemList', name: title, numberOfItems: rows.length, itemListElement: rows.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, url: `${url}#${slugId(c.name)}` })) },
  ];
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(seo)} | StrategyAI</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:site_name" content="StrategyAI">
<meta property="og:image" content="${SITE}/assets/img/market-outlook.jpg">
<meta property="article:published_time" content="${it.published || it.checked}">
<meta property="article:modified_time" content="${it.checked}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<script>if(new URLSearchParams(location.search).has('embed')||window.self!==window.top){document.documentElement.classList.add('embed')}</script>
<link rel="stylesheet" href="/assets/style.css?v=11">
<link rel="stylesheet" href="/lists/lists.css?v=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Gloock&family=Hanken+Grotesk:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
</head>
<body>

<article class="article lists">
  <div class="chips"><span class="chip-tag solid">Company list</span><span class="chip-tag">${m}</span><span class="chip-tag">UK and Europe</span></div>
  <h1>${esc(title).replace(esc(accent), `<em>${esc(accent)}</em>`)}</h1>
  <p class="a-dek">${esc(lead)}</p>
  <div class="byline"><div class="avatars"><span>SA</span></div><span>StrategyAI Research</span><span>·</span><span>Last checked <time datetime="${it.checked}">${day(it.checked)}</time></span></div>
${old ? `  <p class="ls-old">This is the ${m} list. <a href="/${slug}/">See the latest list</a>.</p>\n` : ''}
  <h2>The list</h2>
  <div class="chartcard"><div class="tablewrap" tabindex="0" role="region" aria-label="${esc(title)}"><table class="ptable">
    <thead><tr><th scope="col">Company</th><th scope="col">What happened</th>${cols.map((c) => `<th scope="col">${c[1]}</th>`).join('')}<th scope="col">Likely need *</th><th scope="col">Who buys it, and when *</th></tr></thead>
    <tbody>
${rows.map((c) => `      <tr><th scope="row"><a href="#${slugId(c.name)}">${esc(c.name)}</a><span>${esc(c.country)} · ${esc(c.sector)}</span></th><td>${esc(c.event)}<span>${day(c.date)} · ${src(c)}</span></td>${cols.map((k) => `<td>${esc(c[k[0]])}</td>`).join('')}<td>${esc(c.need)}</td><td>${esc(c.buyer)}<span>${esc(c.when)}</span></td></tr>`).join('\n')}
    </tbody></table></div>
    <p class="ls-est">* StrategyAI estimate, based on the kind of event. The company has not said it is looking for advisers.</p></div>

  <h2>${hub ? 'Company by company' : 'What each company announced'}</h2>
${rows.map((c) => `  <section class="ls-co" id="${slugId(c.name)}">
    <h3>${esc(c.name)}</h3>
    <p><b>${esc(c.event)}</b> ${esc(c.note)}</p>
    <p class="ls-src">Source: ${src(c)}, ${day(c.date)}${hub ? ` · <a href="/${c.topic}/${old ? `${it.month}/` : ''}">${esc(TOPICS[c.topic].nav)}</a>` : ''}</p>
  </section>`).join('\n')}

  <h2>${hub ? 'How we choose' : 'Why this matters'}</h2>
  <p>${hub ? 'Each company has made, or been the subject of, a public announcement in the 60 days before the date above. We open the original announcement from the company, its investor or the regulatory news service and link to it. We leave out anything we could only find in press reports.' : esc(topic.why)}</p>
  <p>The likely need, buyer and timing are our estimates from the type of event. They are not statements by the company, and being listed here says nothing about how well a company is run. If something is wrong, <a href="https://strategyai.co.uk/contact">tell us</a> and we will correct it.</p>

  <h2>More lists</h2>
  <ul>
${[...(hub ? [] : [[HUB, 'Companies likely to need consultants']]), ...others.map(([k, t]) => [k, t.nav])].map(([k, n]) => `    <li><a href="/${k}/">${esc(n)}</a></li>`).join('\n')}
${past.map((x) => `    <li><a href="/${slug}/${x === latest ? '' : `${x.month}/`}">${monthName(x.month)}</a></li>`).join('\n')}
  </ul>
  <h2>Guides</h2>
  <ul>
    <li><a href="/daily/2026-12-26-insight-find-mandates-before-rfp/">How to find consulting mandates before an RFP</a></li>
    <li><a href="/daily/2026-12-26-insight-companies-needing-merger-integration/">How to find companies that need post-merger integration support</a></li>
    <li><a href="/daily/2026-12-26-insight-spot-carve-outs-early/">How advisers spot corporate carve-outs before they are announced</a></li>
    <li><a href="/daily/2026-12-26-insight-pe-backed-companies-approaching-exit/">How to identify PE-backed companies approaching an exit</a></li>
  </ul>

  <div class="cta-band" style="margin-top:40px">
    <div><h2 style="margin:0 0 8px">See who is next, and who to call.</h2><p>Members see the wider list, with the evidence, the people and the warm route in.</p></div>
    <a class="btn btn-solid" target="_top" href="https://strategyai.co.uk/client-access" style="white-space:nowrap">Request access</a>
  </div>
</article>

<script src="/assets/config.js?v=8"></script>
<script src="/assets/app.js?v=13"></script>
</body>
</html>
`;
}

/* ---------------- write ---------------- */
const out = (f, s) => { const p = path.join(ROOT, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); console.log(`wrote ${f}`); };
const urls = [];
for (const it of issues) for (const slug of [HUB, ...Object.keys(TOPICS)]) {
  if (!it.companies.some((c) => (slug === HUB ? c.monthly : c.topic === slug))) continue;
  const dir = it === latest ? slug : `${slug}/${it.month}`;
  out(`${dir}/index.html`, page(slug, it));
  urls.push([`${SITE}/${dir}/`, it.checked, it === latest]);
}
const swap = (f, open, close, body, before) => {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8'); const i = s.indexOf(open); const j = s.indexOf(close);
  const b = `${open}\n${body}\n${close}`;
  out(f, i >= 0 && j > i ? s.slice(0, i) + b + s.slice(j + close.length) : s.replace(before, () => `${b}\n${before}`));
};
swap('sitemap.xml', '<!-- lists:start -->', '<!-- lists:end -->', urls.map(([u, d, now]) => `  <url><loc>${u}</loc><lastmod>${d}</lastmod><priority>${now ? '0.9' : '0.5'}</priority></url>`).join('\n'), '<!-- daily:start -->');
swap('llms.txt', '## Company lists', '<!-- lists:end -->', [[HUB, 'Companies likely to need consultants, UK and Europe'], ...Object.entries(TOPICS).map(([k, t]) => [k, t.nav])].filter(([k]) => urls.some(([u]) => u === `${SITE}/${k}/`)).map(([k, n]) => `- [${n}](${SITE}/${k}/): named companies, dated events, original sources, updated monthly`).join('\n'), '## Sectors');
