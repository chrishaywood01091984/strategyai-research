#!/usr/bin/env node
/*
 * Two public pages (Chris, 29 Dec 2026).
 *   lists/YYYY-MM.json -> /companies-needing-consultants/ (newest month; older months at <page>/YYYY-MM/). Public facts only:
 *     company, event, date, source. This repo is public, so the likely work, buyer and timing never go in the data file.
 *   lists/cases.json   -> /ai-search-and-strategyai/ (what AI search does, what we do, and dated cases from our intake log).
 * Also the lists block in sitemap.xml and llms.txt.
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
const COMPARE = 'ai-search-and-strategyai';
const KINDS = ['New owner', 'Separation', 'Review', 'Restructuring', 'Lower guidance', 'New leader'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym) => `${MONTHS[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const day = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
    const w = `${it.file} ${c.name}`;
    if (!KINDS.includes(c.kind)) problems.push(`${w}: unknown kind ${c.kind}`);
    for (const k of ['name', 'country', 'sector', 'date', 'event', 'note', 'source', 'url']) if (!c[k]) problems.push(`${w}: missing ${k}`);
    if (!/^https:\/\//.test(c.url || '') || /news\.google|consultancy\.uk|bebeez|marketscreener/.test(c.url || '')) problems.push(`${w}: the source must be the original announcement`);
    for (const k of Object.keys(c)) if (!['name', 'country', 'sector', 'kind', 'date', 'event', 'note', 'source', 'url'].includes(k)) problems.push(`${w}: ${k} is not a public field`);
    const age = (Date.parse(it.checked) - Date.parse(c.date)) / 864e5;
    if (!(age >= 0 && age <= 60)) problems.push(`${w}: event is ${Math.round(age)} days old on the check date, 60 at most`);
    if (names.has(c.name)) problems.push(`${w}: listed twice`); names.add(c.name);
    if (/\u2014|\s\u2013\s/.test(JSON.stringify(c))) problems.push(`${w}: dash used as punctuation`);
    const words = norm(c.name).split(' ');
    for (let i = 0; i < words.length; i++) for (let k = 1; i + k <= words.length; k++) if (denied.has(gitHash(words.slice(i, i + k).join(' ')))) problems.push(`${w}: described anonymously in a daily signal piece, so it cannot be named here`);
  }
}
const cases = JSON.parse(fs.readFileSync(path.join(HERE, 'cases.json'), 'utf8'));
for (const c of cases.cases) {
  for (const k of ['name', 'recorded', 'saw', 'firstUrl', 'first', 'agreed', 'outcome', 'source', 'url']) if (!c[k]) problems.push(`cases.json ${c.name}: missing ${k}`);
  if (!(Date.parse(c.agreed) > Date.parse(c.recorded))) problems.push(`cases.json ${c.name}: recorded after the deal`);
}
if (/\u2014|\s\u2013\s/.test(JSON.stringify(cases))) problems.push('cases.json: dash used as punctuation');
if (problems.length) { console.error(`BUILD STOPPED: nothing was written.\n - ${[...new Set(problems)].join('\n - ')}`); process.exit(1); }
console.log(`lists ok: ${issues.map((i) => `${i.month} ${i.companies.length} companies`).join(', ')}`);
if (process.argv.includes('--check')) process.exit(0);

/* ---------------- pages ---------------- */
const ORG = { '@type': 'Organization', name: 'StrategyAI', url: 'https://strategyai.co.uk', logo: { '@type': 'ImageObject', url: `${SITE}/assets/brand/sai-icon-256.png` } };
const latest = issues.at(-1);
const slugId = (s) => norm(s).replace(/ /g, '-');
const link = (u, t) => `<a href="${esc(u)}" rel="noopener" target="_blank">${esc(t)}</a>`;
const GUIDES = [['daily/2026-12-26-insight-find-mandates-before-rfp', 'How to find consulting mandates before an RFP'], ['daily/2026-12-26-insight-companies-needing-merger-integration', 'How to find companies that need post-merger integration support'], ['daily/2026-12-26-insight-spot-carve-outs-early', 'How advisers spot corporate carve-outs before they are announced'], ['daily/2026-12-26-insight-pe-backed-companies-approaching-exit', 'How to identify PE-backed companies approaching an exit']];
const ul = (a) => `<ul>\n${a.map(([k, n]) => `    <li><a href="/${k}/">${esc(n)}</a></li>`).join('\n')}\n  </ul>`;

function shell({ url, title, accent, seo, desc, lead, chips, checked, published, ld = [], body }) {
  const all = [{ '@context': 'https://schema.org', '@type': 'Article', headline: title, description: desc, image: `${SITE}/assets/img/market-outlook.jpg`, datePublished: published || checked, dateModified: checked, inLanguage: 'en-GB', author: ORG, publisher: ORG, mainEntityOfPage: url }, ...ld];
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
<meta property="article:published_time" content="${published || checked}">
<meta property="article:modified_time" content="${checked}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(all).replace(/</g, '\\u003c')}</script>
<script>if(new URLSearchParams(location.search).has('embed')||window.self!==window.top){document.documentElement.classList.add('embed')}</script>
<link rel="stylesheet" href="/assets/style.css?v=11">
<link rel="stylesheet" href="/lists/lists.css?v=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Gloock&family=Hanken+Grotesk:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
</head>
<body>

<article class="article lists">
  <div class="chips">${chips.map((c, i) => `<span class="chip-tag${i ? '' : ' solid'}">${c}</span>`).join('')}</div>
  <h1>${esc(title).replace(esc(accent), `<em>${esc(accent)}</em>`)}</h1>
  <p class="a-dek">${esc(lead)}</p>
  <div class="byline"><div class="avatars"><span>SA</span></div><span>StrategyAI Research</span><span>·</span><span>Last checked <time datetime="${checked}">${day(checked)}</time></span></div>
${body}
  <div class="cta-band" style="margin-top:40px">
    <div><h2 style="margin:0 0 8px">See who is next, and who to call.</h2><p>Members see the wider list, the likely work, the people and the warm route in.</p></div>
    <a class="btn btn-solid" target="_top" href="https://strategyai.co.uk/client-access" style="white-space:nowrap">Request access</a>
  </div>
</article>

<script src="/assets/config.js?v=8"></script>
<script src="/assets/app.js?v=13"></script>
</body>
</html>
`;
}
const table = (label, head, rows, foot) => `  <div class="chartcard"><div class="tablewrap" tabindex="0" role="region" aria-label="${esc(label)}"><table class="ptable">
    <thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>
${rows.map((r) => `      <tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('\n')}
    </tbody></table></div>
    <p class="ls-est">${foot}</p></div>`;

function listPage(it) {
  const m = monthName(it.month); const old = it !== latest;
  const rows = [...it.companies].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  const url = `${SITE}/${HUB}/${old ? `${it.month}/` : ''}`;
  const title = `Companies likely to need consultants: UK and Europe, ${m}`;
  const names = rows.slice(0, 3).map((c) => c.name);
  const past = issues.filter((x) => x !== it).reverse().map((x) => [`${HUB}${x === latest ? '' : `/${x.month}`}`, `The ${monthName(x.month)} list`]);
  return shell({
    url, title, accent: 'likely to need consultants', seo: `Companies likely to need consultants, ${m}`, checked: it.checked, published: it.published,
    chips: ['Company list', m, 'UK and Europe'],
    desc: `${rows.length} companies in the UK and Europe, including ${names.slice(0, 2).join(', ')} and ${names[2]}. Linked to original announcements, checked ${day(it.checked)}.`,
    lead: `${rows.length} companies in ${new Set(rows.map((c) => c.country)).size} countries where a recent public event often leads to consulting work: a new owner, a separation, a review, lower guidance or a new leader. Every event links to the original announcement.`,
    ld: [{ '@context': 'https://schema.org', '@type': 'ItemList', name: title, numberOfItems: rows.length, itemListElement: rows.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, url: `${url}#${slugId(c.name)}` })) }],
    body: `${old ? `  <p class="ls-old">This is the ${m} list. <a href="/${HUB}/">See the latest list</a>.</p>\n` : ''}
  <h2>The list</h2>
${table(title, ['Company', 'Event', 'What happened', 'Source'], rows.map((c) => [`<a href="#${slugId(c.name)}">${esc(c.name)}</a><span>${esc(c.country)} · ${esc(c.sector)}</span>`, esc(c.kind), esc(c.event), `${link(c.url, c.source)}<span>${day(c.date)}</span>`]), 'A listing means a public event. The company has not said it is looking for advisers.')}

  <h2>What this list leaves out</h2>
  <p>These are public facts, and an AI search can find many of them too. For the companies we cover in the product, members also see the work that is likely to follow, who usually buys it, when, the evidence behind it and who can introduce them. <a href="/${COMPARE}/">See how AI search and StrategyAI compare</a>.</p>

  <h2>Company by company</h2>
${rows.map((c) => `  <section class="ls-co" id="${slugId(c.name)}">
    <h3>${esc(c.name)}</h3>
    <p><b>${esc(c.event)}</b> ${esc(c.note)}</p>
    <p class="ls-src">Source: ${link(c.url, c.source)}, ${day(c.date)}</p>
  </section>`).join('\n')}

  <h2>How we choose</h2>
  <p>Each company has made, or been the subject of, a public announcement in the 60 days before the date above. We link to the original announcement from the company, its investor or the regulatory news service, and leave out anything we could only find in press reports.</p>
  <p>Being listed says nothing about how well a company is run. If something is wrong, <a href="https://strategyai.co.uk/contact">tell us</a> and we will correct it.</p>

  <h2>Read next</h2>
  ${ul([...past, ...GUIDES])}
` });
}

function comparePage() {
  const rows = cases.cases.map((c) => ({ ...c, days: Math.round((Date.parse(c.agreed) - Date.parse(c.recorded)) / 864e5) })).sort((a, b) => b.days - a.days);
  const title = 'AI search and StrategyAI: what each shows a consultant';
  return shell({
    url: `${SITE}/${COMPARE}/`, title, accent: 'what each shows a consultant', seo: 'Can AI search find consulting work? A comparison', checked: cases.checked, published: cases.published,
    chips: ['Comparison', 'AI search', 'Consulting leads'],
    desc: `What AI search tells a consultant about companies in the news, what StrategyAI adds, and ${rows.length} dated cases from our own log.`,
    lead: 'AI search can name companies in the news and suggest the work that may follow. It looks on the day you ask. StrategyAI looks every day, keeps the date it first saw each sign, and shows who can introduce you.',
    body: `
  <h2>Side by side</h2>
${table('AI search and StrategyAI side by side', ['What you need', 'AI search', 'StrategyAI'], cases.compare.map((r) => r.map(esc)), 'AI search means a general assistant that searches the web, such as ChatGPT, Gemini or Copilot. Answers vary by tool, by day and by how you ask.')}

  <h2>${rows.length} cases with dates</h2>
  <p>For each deal below, this is the day our system first logged a sign, and the day a deal was agreed.</p>
${table('Dated cases', ['Company', 'What we logged', 'What followed', 'Days between'], rows.map((c) => [esc(c.name), `${esc(c.saw)}<span>${day(c.recorded)} · ${link(c.firstUrl, c.first)}</span>`, `${esc(c.outcome)}<span>${day(c.agreed)} · ${link(c.url, c.source)}</span>`, `<b class="ls-n">${c.days}</b>`]), 'Dates we logged a sign come from our intake record. A log entry is not the same as an alert to a member.')}
  <p>We chose these cases because a deal followed. They are not a success rate. Each one began with a published report that anyone could have read, and AI search could have found it on the day. The difference is having something that looks every day and remembers.</p>

  <h2>When AI search is enough</h2>
  <p>Use it to get up to speed on a company, to understand a sector, or to check what has been announced this week. It is quick and often free.</p>

  <h2>Where both can go wrong</h2>
  <p>AI search can miss a company, rely on an old page or state a guess as a fact. We miss companies too, and our view of the likely work is an estimate. In both cases, open the original announcement before you call anyone.</p>

  <h2>Try it yourself</h2>
  <p>Paste this into an AI search tool, in a new chat with no history:</p>
  <p class="pull">${esc(cases.prompt)}</p>
  <p>Then check four things for each company it names:</p>
  <ul>
    <li>Is there a date, and is it recent?</li>
    <li>Does the link go to the original announcement?</li>
    <li>Was the event already public, and for how long?</li>
    <li>Do you know someone who can introduce you?</li>
  </ul>

  <h2>Read next</h2>
  ${ul([[HUB, `Companies likely to need consultants, ${monthName(latest.month)}`], ...GUIDES])}
` });
}

/* ---------------- write ---------------- */
const out = (f, s) => { const p = path.join(ROOT, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); console.log(`wrote ${f}`); };
const urls = [];
for (const it of issues) {
  const dir = it === latest ? HUB : `${HUB}/${it.month}`;
  out(`${dir}/index.html`, listPage(it));
  urls.push([`${SITE}/${dir}/`, it.checked, it === latest]);
}
out(`${COMPARE}/index.html`, comparePage());
urls.push([`${SITE}/${COMPARE}/`, cases.checked, true]);
const swap = (f, open, close, body, before) => {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8'); const i = s.indexOf(open); const j = s.indexOf(close);
  const b = `${open}\n${body}\n${close}`;
  out(f, i >= 0 && j > i ? s.slice(0, i) + b + s.slice(j + close.length) : s.replace(before, () => `${b}\n${before}`));
};
swap('sitemap.xml', '<!-- lists:start -->', '<!-- lists:end -->', urls.map(([u, d, now]) => `  <url><loc>${u}</loc><lastmod>${d}</lastmod><priority>${now ? '0.9' : '0.5'}</priority></url>`).join('\n'), '<!-- daily:start -->');
swap('llms.txt', '## Company list and comparison', '<!-- lists:end -->', `- [Companies likely to need consultants, UK and Europe](${SITE}/${HUB}/): named companies, dated events, original sources, updated monthly\n- [AI search and StrategyAI compared](${SITE}/${COMPARE}/): what each shows a consultant, with dated cases`, '## Sectors');
