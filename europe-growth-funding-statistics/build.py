"""Builds index.html from figures.txt: line 1 the md5 the database gave, line 2 the figures as JSON.
The monthly routine writes figures.txt; .github/workflows/build-daily.yml runs this. It stops if a figure was miscopied.
Test: python build.py --test"""
import datetime as dt, hashlib, html as H, json, pathlib, re, sys
HERE = pathlib.Path(__file__).parent; ROOT = HERE.parent
URL = 'https://research.strategyai.co.uk/europe-growth-funding-statistics/'
PUBLISHED = '2026-12-29'
pc = lambda n, o: round(100*(n/o-1))
def ch(n, o):
    if not o: return 'new'
    p = pc(n, o); return 'level' if p == 0 else f"{'up' if p > 0 else 'down'} {abs(p)}%"
def vs(n, o, was):  # "up 40% on 2025", "level with 2025"
    c = ch(n, o); return f'level with {was}' if c == 'level' else f'{c} on {was}'
sh = lambda n, o: f'{round(100*n/o)}%' if o else 'n/a'
eur = lambda v: f'€{v:.2f}bn'
mil = lambda v: f'€{v:.1f}m' if v < 20 else f'€{v:.0f}m'
the = lambda n: 'the '+n if n in ('UK', 'Netherlands', 'Czech Republic') else n
cap = lambda s: s[0].upper()+s[1:]
day = lambda d: f'{d.day} {d:%B %Y}'
times = lambda r: f"{r['bn']/r['bn0']:.1f} times" if r['bn0'] >= .5 and r['bn']/r['bn0'] >= 2 else None
def table(head, rows):
    return ('<div class="tablewrap"><table class="ptable"><thead><tr>'+''.join(f'<th scope="col">{h}</th>' for h in head)+'</tr></thead><tbody>'
            +''.join('<tr>'+''.join(f'<td>{f"<b>{c}</b>" if i == 0 else c}</td>' for i, c in enumerate(r))+'</tr>' for r in rows)+'</tbody></table></div>')
def bars(title, sub, rows, unit, hi):  # plain HTML: the shared SVG chart shrinks its labels to about 6px on a phone
    top = max(v for _, v in rows)
    return (f'<div class="ch-h">{title}</div><div class="ch-s">{sub}</div><div class="hb">'
            +''.join(f'<div><span>{l}</span><i style="width:{58*v/top:.1f}%"{" class=on" if l == hi else ""}></i><b>{v:,}{unit}</b></div>' for l, v in rows)+'</div>')

def page(f, review=False):
    y, p, asof = f['year'], f['year']-1, dt.date.fromisoformat(f['as_of'])
    mo = dt.date.fromisoformat(f['month']+'-01'); M, M0 = f'{mo:%B %Y}', f'{mo:%B} {mo.year-1}'
    t, tm, ty = (f['totals'][k] for k in ('year', 'month', 'ytd'))
    c, s, cm, sm = f['country']['year'], f['sector']['year'], f['country']['month'], f['sector']['month']
    ex, exby, x1, x0 = f['exits'], {int(k): v for k, v in f['exits_by_year'].items()}, f['exits']['year1'], f['exits']['year0']
    years = {r['y']: r for r in f['years']}; past = [r for r in f['years'] if r['y'] < y]
    part = f' {y} to {day(asof)[:-5]}.' if asof < dt.date(y, 12, 31) else ''
    read = f'read {day(asof)}'
    card = lambda body, note: f'<div class="chartcard">{body}<div class="src">Source: StrategyAI analysis of <a href="https://funding.tech.eu/">Tech.eu Funding Explorer</a> data (CC BY 4.0), {read}. {note}</div></div>'
    rest, rest0 = t['bn']-t['mbn'], t['bn0']-t['mbn0']
    higher = [r['y'] for r in past if r['bn'] > t['bn']]; peak = max(f['years'], key=lambda r: r['bn'])
    if not higher: rank = 'It was the highest total of the years shown.'
    elif max(higher) == p: rank = f"The peak was {eur(peak['bn'])} in {peak['y']}."
    elif max(higher) == peak['y']: rank = f"It was the highest total since {peak['y']}, when {eur(peak['bn'])} was raised."
    else: rank = f"It was the highest total since {max(higher)}, but still {-pc(t['bn'], peak['bn'])}% below the {peak['y']} peak of {eur(peak['bn'])}."
    n_ = [r['n'] for r in f['years']]
    few = ' and the fewest of the years shown' if t['n'] == min(n_) else ' and the most of the years shown' if t['n'] == max(n_) else ''
    whole = ' The whole of the year\'s increase came from the largest rounds.' if t['bn'] > t['bn0'] and rest <= rest0 else ''
    busy = max(s, key=lambda r: r['n']); grow = max((r for r in s if r['bn0'] >= 1), key=lambda r: r['bn']/r['bn0'])
    s0 = f"{times(s[0])} its {p} total" if times(s[0]) else vs(s[0]['bn'], s[0]['bn0'], p)
    extra = f"{busy['l']} had the most rounds, {busy['n']}, with capital {ch(busy['bn'], busy['bn0'])}." if busy is not s[0] else ''
    if times(grow) and grow is not s[0]: extra += f" {grow['l']} raised {times(grow)} what it raised in {p}."
    avg, avg0 = t['bn']*1000/t['dn'], t['bn0']*1000/t['dn0']
    G = [('Pre-Seed', 'Pre-seed'), ('Seed', 'Seed'), ('Series A',)*2, ('Series B',)*2, ('Series C',)*2, ('Series D+', 'Series D and later')]
    st = [(n, f['stage'][k]) for k, n in G if k in f['stage']]
    Q = [
     (f'How much did European growth companies raise in {y}?',
      f"European growth companies raised <strong>{eur(t['bn'])}</strong> in {y}, <strong>{vs(t['bn'], t['bn0'], p)}</strong>. {rank}",
      card(bars('Capital raised by year', 'Billion euros, excluding debt and grants', [(r['y'], r['bn']) for r in f['years']], 'bn', y), part)),
     (f'How many funding rounds were there in {y}?',
      f"There were <strong>{t['n']:,} rounds</strong> in {y}, <strong>{vs(t['n'], t['n0'], p)}</strong>{few}. In {f['years'][0]['y']} there were {f['years'][0]['n']:,}.",
      card(table(['Year', 'Capital', 'Rounds', '€100m or more', 'Median round'], [(r['y'], eur(r['bn']), f"{r['n']:,}", r['mn'], f"€{r['med']:.2f}m") for r in reversed(f['years'])]), 'The median counts rounds with a disclosed amount.'+part)),
     ('How much of the money goes into very large rounds?',
      f"Rounds of €100m or more took <strong>{sh(t['mbn'], t['bn'])} of all capital</strong> in {y}, against {sh(t['mbn0'], t['bn0'])} in {p}. There were <strong>{t['mn']}</strong> of them, against {t['mn0']}.",
      f'<p>Without those large rounds, capital was {eur(rest)} in {y} against {eur(rest0)} in {p}, {ch(rest, rest0)}.{whole}</p>'),
     ('What is the average funding round in Europe?',
      f"The median round was <strong>€{t['med']:.2f}m</strong> in {y}, {vs(t['med'], t['med0'], p)}. The average was <strong>{mil(avg)}</strong>, {ch(avg, avg0)}. The average is much higher because a small number of very large rounds pull it upwards.",
      card(table(['Stage', f'Median {y}', f'Median {p}', f'Rounds in {y}'], [(n, mil(r['med']), mil(r['med0']), r['n']) for n, r in st]), 'Rounds whose stage was not reported are left out of this table.')),
     ('Which European country raised the most growth capital?',
      f"{cap(the(c[0]['l']))} raised the most, with <strong>{eur(c[0]['bn'])}</strong> in {y}: <strong>{sh(c[0]['bn'], t['bn'])}</strong> of the European total and {vs(c[0]['bn'], c[0]['bn0'], p)}. {cap(the(c[1]['l']))} raised {eur(c[1]['bn'])} and {the(c[2]['l'])} {eur(c[2]['bn'])}.",
      f"<p>Together the three took {sh(sum(r['bn'] for r in c[:3]), t['bn'])} of all capital. {cap(the(c[0]['l']))} had {c[0]['mn']} of the {t['mn']} rounds of €100m or more.</p>"
      +card(table(['Country', f'Capital {y}', f'Change on {p}', 'Rounds', 'Share of capital'], [(r['l'], eur(r['bn']), ch(r['bn'], r['bn0']), r['n'], sh(r['bn'], t['bn'])) for r in c]), f'Six largest countries by capital in {y}.')),
     ('Which sector raised the most?',
      f"{s[0]['l']} raised the most, with <strong>{eur(s[0]['bn'])}</strong> from {s[0]['n']} rounds, {s0}. {s[1]['l']} followed with {eur(s[1]['bn'])}, {ch(s[1]['bn'], s[1]['bn0'])}.",
      f'<p>{extra.strip()}</p>'*bool(extra)
      +card(table(['Sector', f'Capital {y}', f'Capital {p}', f'Rounds in {y}'], [(r['l'], eur(r['bn']), eur(r['bn0']), r['n']) for r in s]), f'Nine largest sectors by capital in {y}. A company can sit in more than one sector, so sectors should not be added together.')),
     (f'How many growth companies were sold in {y}?',
      f"<strong>{exby[y]:,} exits</strong> were recorded in {y}, against {exby[p]:,} in {p} and {exby[min(exby)]:,} in {min(exby)}. Exits are often reported late, so recent counts are likely to rise.",
      card(bars('Exits by year', 'Acquisitions, mergers and listings recorded', sorted(exby.items()), '', y), 'A small share of the companies sold are based outside Europe.'+part)),
     ('How many European growth companies are sold to foreign buyers?',
      f"<strong>{sh(x1['xb'], x1['eu'])}</strong> of European companies sold in {y} went to a buyer based in another country, against {sh(x0['xb'], x0['eu'])} in {p}. US buyers alone took {sh(x1['us'], x1['eu'])}.",
      f"<p>This covers the {x1['eu']} European companies whose home country is recorded."+(f" A further {x1['nohome']} exits have no home country recorded yet and are left out." if x1['nohome'] else '')+'</p>'),
    ]
    latest = (f"<p>European growth companies raised <strong>{eur(tm['bn'])}</strong> in {M}, <strong>{vs(tm['bn'], tm['bn0'], M0)}</strong>, from <strong>{tm['n']} rounds</strong>, {ch(tm['n'], tm['n0'])}. "
      f"Rounds of €100m or more took {sh(tm['mbn'], tm['bn'])} of it. {cap(the(cm[0]['l']))} raised the most, {eur(cm[0]['bn'])}, and {sm[0]['l']} was the largest sector, with {eur(sm[0]['bn'])}.</p>")
    if mo.year > y and mo.month > 1:
        latest += f"<p>From January to {mo:%B %Y}, companies raised <strong>{eur(ty['bn'])}</strong> from {ty['n']:,} rounds. That is {vs(ty['bn'], ty['bn0'], f'the same months of {mo.year-1}')} for capital and {ch(ty['n'], ty['n0'])} for rounds.</p>"
    latest += card(table(['Country', f'Capital in {M}', M0, 'Rounds'], [(r['l'], eur(r['bn']), eur(r['bn0']), r['n']) for r in cm]), f'Six largest countries by capital in {M}. The latest month fills in as late deals are reported.')
    if review: latest += f'<p><a href="/daily/monthly-{f["month"]}/">Read the full review of {M}</a></p>'
    title = f'European growth funding statistics {y}'
    desc = f"Growth funding in Europe in {y}: {eur(t['bn'])} raised, {vs(t['bn'], t['bn0'], p)}, from {t['n']:,} rounds. Figures by country, sector, stage and exit, free to cite."
    cite = f'StrategyAI Research, "{title}", {day(asof)}, {URL}. Underlying data: Tech.eu Funding Explorer, CC BY 4.0.'
    ld = {'@context': 'https://schema.org', '@type': 'Dataset', 'name': title, 'description': desc, 'url': URL, 'creator': {'@type': 'Organization', 'name': 'StrategyAI', 'url': 'https://strategyai.co.uk'},
          'datePublished': PUBLISHED, 'dateModified': f['as_of'], 'temporalCoverage': f"{f['years'][0]['y']}-01-01/{f['as_of']}", 'spatialCoverage': 'Europe',
          'license': 'https://creativecommons.org/licenses/by/4.0/', 'isBasedOn': 'https://funding.tech.eu/', 'isAccessibleForFree': True}
    body = '\n'.join(f'<h2>{q}</h2>\n<p>{a}</p>\n{x}' for q, a, x in Q)
    e = lambda v: H.escape(v, quote=True)
    out = f'''<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} | StrategyAI</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{URL}">
<meta property="og:title" content="{title}"><meta property="og:description" content="{e(desc)}"><meta property="og:type" content="article"><meta property="og:url" content="{URL}"><meta property="og:site_name" content="StrategyAI">
<meta property="og:image" content="{URL}cover.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="627"><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{json.dumps(ld)}</script>
<script>if(new URLSearchParams(location.search).has('embed')||window.self!==window.top){{document.documentElement.classList.add('embed')}}</script>
<link rel="stylesheet" href="/assets/style.css?v=12">
<link rel="stylesheet" href="/daily/daily.css?v=3">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Gloock&family=Hanken+Grotesk:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
<style>.chartcard .src a{{color:inherit;text-decoration:underline}}.cite{{user-select:all;overflow-wrap:anywhere}}.hb{{margin:18px 0 6px}}.hb div{{display:flex;align-items:center;gap:12px;margin:12px 0;font-size:14px;color:#DCE4EE}}.hb span{{width:36px}}.hb i{{height:24px;border-radius:3px;background:#4d7fa0}}.hb i.on{{background:#C9B6F2}}.article .hb b{{font-weight:600;color:#fff}}</style>
</head>
<body>
<article class="article daily">
<div class="chips"><span class="chip-tag solid">Statistics</span><span class="chip-tag">{f['years'][0]['y']} to {y}</span><span class="chip-tag">Europe</span></div>
<h1>European growth funding <em>statistics {y}</em></h1>
<p class="a-dek">How much growth companies raised, where, in which sectors, and who bought them. Updated every month and free to cite with a link.</p>
<div class="byline"><div class="avatars"><span>SA</span></div><span>StrategyAI Research</span><span>·</span><span>Updated {day(asof)}</span></div>
<div class="tldr"><h4>The year in brief</h4><ul>
<li>European growth companies raised <strong>{eur(t['bn'])}</strong> in {y}, <strong>{vs(t['bn'], t['bn0'], p)}</strong>.</li>
<li>They did it in <strong>{t['n']:,} rounds</strong>, <strong>{ch(t['n'], t['n0'])}</strong>.</li>
<li>Rounds of €100m or more took <strong>{sh(t['mbn'], t['bn'])}</strong> of the money. Without them, capital was {ch(rest, rest0)}.</li>
<li>{cap(the(c[0]['l']))} raised <strong>{sh(c[0]['bn'], t['bn'])}</strong> of the total, and {s[0]['l']} was the largest sector.</li></ul></div>
<div class="kpis"><div><b>{eur(t['bn'])}</b><span>raised in {y}</span></div><div><b>{t['n']:,}</b><span>funding rounds</span></div><div><b>{t['mn']}</b><span>rounds of €100m or more</span></div><div><b>€{t['med']:.2f}m</b><span>median round</span></div></div>
{body}
<h2>What happened in {M}?</h2>
{latest}
<h2>How do I cite these statistics?</h2>
<p>You may quote any figure here, with a link to this page. Copy this line:</p>
<div class="tldr"><p class="cite" style="margin:0">{cite}</p></div>
<h2>Where do the figures come from?</h2>
<p class="dl-method">The underlying records are from <a href="https://funding.tech.eu/">Tech.eu Funding Explorer</a>, used under the <a href="https://creativecommons.org/licenses/by/4.0/">Creative Commons Attribution 4.0 licence</a>. StrategyAI selected the records and calculated the totals, medians, shares and changes, so they may differ slightly from the figures Tech.eu shows. Its <a href="https://funding.tech.eu/methodology">method page</a> explains how rounds are collected and converted to euros.</p>
<p class="dl-method">Funding covers rounds raised by technology and growth companies in Europe. Debt and grants are left out. Capital counts only rounds with a disclosed amount: {t['dn']:,} of the {t['n']:,} in {y}. Private equity buyouts are not included. Figures were {read}{f", so {y} is not quite complete, and comparisons are with the whole of {p}" if part else ''}. They are refreshed each month, because recent months fill in as late deals are reported.</p>
<div class="cta-band" style="margin-top:40px"><div><h2 style="margin:0 0 8px">See which companies are likely to need advice next.</h2><p>StrategyAI ranks them by sector, with the evidence, the people and the route in.</p></div><a class="btn btn-solid" target="_top" href="https://strategyai.co.uk/client-access" style="white-space:nowrap">Request access</a></div>
</article>
<script src="/assets/config.js?v=8"></script>
<script src="/assets/app.js?v=14"></script>
</body>
</html>
'''
    assert not re.search('[\u2013\u2014]', out), 'a dash got into the page'
    return out

def load(raw):
    md5, text = raw.rstrip('\n').split('\n', 1)
    assert hashlib.md5(text.encode()).hexdigest() == md5.strip(), 'figures.txt does not match its md5: copy the database text exactly'
    f = json.loads(text); t = f['totals']['year']
    assert t['n'] > 1000 and t['n0'] > 1000 and len(f['years']) == 6 and sum(r['bn'] for r in f['country']['year']) <= t['bn'], 'the figures look incomplete'
    return f

def test(f):
    import copy
    a = page(f, True); assert 'How much did European' in a and 'monthly-' in a
    g = copy.deepcopy(f); g['as_of'], g['month'] = '2027-04-01', '2027-03'                      # a normal month next year
    b = page(g); assert 'From January to March 2027' in b and 'not quite complete' not in b
    g['totals']['year'].update(bn=40.0, n=6000); g['years'][-1].update(bn=40.0, n=6000)          # a bad year with many rounds
    d = page(g); assert 'down 28%' in d and 'whole of the year' not in d and 'highest total' not in d and 'the most of the years' in d
    g['country']['month'][0]['bn0'] = 0; assert page(g)                                          # nothing a year before
    try: load('0'*32+'\n{}'); raise SystemExit('a miscopied file was accepted')
    except AssertionError: pass
    print('tests ok')

if __name__ == '__main__':
    f = load((HERE/'figures.txt').read_text(encoding='utf-8'))
    if '--test' in sys.argv: test(f); sys.exit()
    review = (ROOT/f"daily/specs/monthly-{f['month']}.json").exists()
    (HERE/'index.html').write_text(page(f, review), encoding='utf-8', newline='\n')
    sm = ROOT/'sitemap.xml'; x = sm.read_text(encoding='utf-8'); line = f"  <url><loc>{URL}</loc><lastmod>{f['as_of']}</lastmod><changefreq>monthly</changefreq><priority>0.9</priority></url>\n"
    x = re.sub(rf'  <url><loc>{re.escape(URL)}</loc>.*\n', line, x) if URL in x else x.replace('  <!-- daily:start -->', line+'  <!-- daily:start -->')
    assert URL in x; sm.write_text(x, encoding='utf-8', newline='\n')
    print('built', f['as_of'], f['month'])
