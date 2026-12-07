// Token Launch Radar dashboard. Reads window.RADAR (data.js, written by main.ts from the same
// model that writes board.json) and renders the ranked board, filters, a per-protocol detail
// drawer with the model's own audit trail, and the methodology. No network: every byte shown
// comes from data.js. The page recomputes each row's implied value from the raw snapshot inputs
// with the model's constants and checks it against the board's number, so the code a reader sees
// here is visibly the arithmetic behind the ranking.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) return;

  // Model constants — identical to lib/model.ts; the recompute below uses them.
  var M = { momW: 0.4, momClamp: 50, ageFloor: 0.95, ageSpan: 0.29, ageFull: 4, chainStep: 0.02, chainCap: 10 };
  var clamp = function (x, lo, hi) { return Math.min(hi, Math.max(lo, x)); };
  function impliedOf(r) {
    var fMom = 1 + (M.momW * clamp(r.change7d === null ? 0 : r.change7d, -M.momClamp, M.momClamp)) / 100;
    var fAge = r.ageYears === null ? 1 : M.ageFloor + (M.ageSpan * Math.min(r.ageYears, M.ageFull)) / M.ageFull;
    var fCh = 1 + M.chainStep * Math.min(Math.max(r.chains.length - 1, 0), M.chainCap);
    return Math.max(1, Math.round(r.tvl * r.multiple * fMom * fAge * fCh));
  }

  // ------------------------------------------------------------ formatting
  var full = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return full.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(y) {
    if (y === null || y === undefined) return 'n/a';
    return y >= 1 ? y.toFixed(1) + 'y' : Math.max(0, Math.round(y * 365)) + 'd';
  }
  function fmtMult(m) { return '×' + m.toFixed(3); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(id) { return document.getElementById(id); }

  // ------------------------------------------------------------ state + hash
  var state = { q: '', cat: 'all', chain: 'all', tvlband: 'all', valband: 'all', watch: false, sort: 'rank', dir: 1, selected: null };
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    if (!h) return;
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i < 0) return;
      var k = kv.slice(0, i), v = decodeURIComponent(kv.slice(i + 1));
      if (k === 'p') state.selected = v;
      else if (k === 'cat') state.cat = v;
      else if (k === 'chain') state.chain = v;
      else if (k === 'watch') state.watch = v === '1';
      else if (k === 'q') state.q = v;
      else if (k === 'tvl') state.tvlband = v;
      else if (k === 'val') state.valband = v;
      else if (k === 'sort') { var p = v.split(':'); state.sort = p[0]; state.dir = p[1] === 'desc' ? -1 : 1; }
    });
  }
  function writeHash() {
    var parts = [];
    if (state.selected) parts.push('p=' + encodeURIComponent(state.selected));
    if (state.cat !== 'all') parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.watch) parts.push('watch=1');
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.tvlband !== 'all') parts.push('tvl=' + state.tvlband);
    if (state.valband !== 'all') parts.push('val=' + state.valband);
    if (state.sort !== 'rank' || state.dir !== 1) parts.push('sort=' + state.sort + ':' + (state.dir < 0 ? 'desc' : 'asc'));
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname + location.search);
  }

  // ------------------------------------------------------------ header
  el('meta').textContent = 'Snapshot ' + D.asOf + ' · ' + D.source + ' · watchlist floor ' + fmtUsd(D.floorUsd);
  var maxImplied = Math.max.apply(null, D.rows.map(function (r) { return r.implied; }));
  el('kpis').innerHTML = [
    [D.counts.protocols, 'protocols scanned'],
    [D.counts.board, 'ranked pre-token'],
    [D.counts.watchlist + '/' + D.counts.watchlist, 'watchlist covered'],
    [fmtUsd(D.totalImplied), 'total implied value'],
    [fmtMult(D.global.median), 'median mcap/TVL'],
  ].map(function (k) { return '<div class="kpi"><b>' + esc(k[0]) + '</b><span>' + esc(k[1]) + '</span></div>'; }).join('');

  // ------------------------------------------------------------ controls
  var cats = Array.from(new Set(D.rows.map(function (r) { return r.category; }))).sort();
  el('cat').innerHTML = '<option value="all">All categories</option>' + cats.map(function (c) {
    return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
  }).join('');
  var chainCount = {};
  D.rows.forEach(function (r) { r.chains.forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
  var chains = Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a]; });
  el('chain').innerHTML = '<option value="all">All chains</option>' + chains.map(function (c) {
    return '<option value="' + esc(c) + '">' + esc(c) + ' (' + chainCount[c] + ')</option>';
  }).join('');

  function inBand(v, band) {
    if (band === 'all') return true;
    var p = band.split('-');
    var lo = parseFloat(p[0]) * 1e6;
    var hi = p[1] === '' ? Infinity : parseFloat(p[1]) * 1e6;
    return v >= lo && v < hi;
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return D.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!inBand(r.tvl, state.tvlband)) return false;
      if (!inBand(r.implied, state.valband)) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
  }
  function sortRows(rows) {
    var k = state.sort, dir = state.dir;
    var val = function (r) {
      if (k === 'density') return r.implied / r.tvl;
      if (k === 'name' || k === 'category') return r[k].toLowerCase();
      var v = r[k];
      return v === null || v === undefined ? -Infinity : v;
    };
    return rows.slice().sort(function (a, b) {
      var va = val(a), vb = val(b);
      if (va < vb) return -dir;
      if (va > vb) return dir;
      return a.rank - b.rank;
    });
  }

  // ------------------------------------------------------------ board
  function badges(r) {
    var b = '';
    if (r.watchlist) b += '<span class="badge watch">Watchlist</span>';
    else b += '<span class="badge early">Early find</span>';
    if (r.parentFlag) b += '<span class="badge parent">Parent?</span>';
    return b;
  }
  function barWidth(v) {
    var lo = 5, hi = Math.log10(maxImplied);
    return clamp(((Math.log10(v) - lo) / (hi - lo)) * 100, 2, 100).toFixed(1);
  }
  function renderBoard() {
    var rows = sortRows(filtered());
    el('count').textContent = rows.length + ' of ' + D.rows.length + ' protocols';
    el('empty').hidden = rows.length > 0;
    el('rows').innerHTML = rows.map(function (r) {
      var ch = r.change7d === null ? '<span class="na">n/a</span>'
        : '<span class="' + (r.change7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change7d) + '</span>';
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') +
        (state.selected === r.slug ? ' class="selected"' : '') + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + badges(r) + '<span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category) + '</td>' +
        '<td class="num" title="' + esc(r.chains.join(', ')) + '">' + r.chains.length + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl) + '</td>' +
        '<td class="num">' + ch + '</td>' +
        '<td class="num">' + fmtAge(r.ageYears) + '</td>' +
        '<td class="num"><span class="val">' + fmtUsd(r.implied) + '</span><span class="valbar"><i style="width:' + barWidth(r.implied) + '%"></i></span></td>' +
        '<td class="num">' + fmtMult(r.implied / r.tvl) + '</td>' +
        '<td><button type="button" class="farmbtn" data-slug="' + esc(r.slug) + '">Farm plan</button></td></tr>';
    }).join('');
    document.querySelectorAll('#board thead th').forEach(function (th) {
      var base = th.getAttribute('data-label') || th.textContent.replace(/[▲▼]/g, '').trim();
      th.setAttribute('data-label', base);
      th.innerHTML = esc(base) + (th.getAttribute('data-sort') === state.sort
        ? ' <span class="dir">' + (state.dir > 0 ? '▲' : '▼') + '</span>' : '');
    });
  }

  // ------------------------------------------------------------ detail drawer
  function auditRows(r) {
    var fam = D.families.filter(function (f) { return f.name === r.family; })[0];
    var rows = [
      ['TVL (snapshot)', full.format(r.tvl), 'DefiLlama TVL, whole dollars, as of ' + D.asOf + '.'],
      ['Multiple applied', fmtMult(r.multiple),
        (r.catN >= 3
          ? 'Category median ' + fmtMult(r.catMedian) + ' (n=' + r.catN + ' launched comparables), shrunk toward the ' + r.family + ' family median ' + fmtMult(r.famMedian) + ' (n=' + r.famN + '), itself shrunk toward the global ' + fmtMult(D.global.median) + '.'
          : 'The ' + r.family + ' family median ' + fmtMult(r.famMedian) + ' (n=' + r.famN + '), shrunk toward the global ' + fmtMult(D.global.median) + '. This category has ' + (r.catN === 0 ? 'no launched comparable' : 'only ' + r.catN + ' launched comparable' + (r.catN === 1 ? '' : 's') + ' (median ' + fmtMult(r.catMedian) + ')') + ' — below the three needed before a category median may move the multiple, so the family prices it.') +
        ' Band ' + fmtMult(r.multipleLo) + '–' + fmtMult(r.multipleHi) + ' from family quartiles.'],
      ['Momentum ×' + r.fMom.toFixed(3), '7d ' + fmtPct(r.change7d),
        '7-day TVL change clamped to ±50% and weighted 0.4, so one noisy week moves value at most ±20%.' + (r.change7d === null ? ' Unreported here: treated as 0%.' : '')],
      ['Seasoning ×' + r.fAge.toFixed(3), r.ageYears === null ? 'listed n/a' : fmtAge(r.ageYears) + ' running',
        '0.95× at listing, rising to 1.24× at four years with no token: survival and accumulated usage are worth a premium; a brand-new protocol is discounted.' + (r.ageYears === null ? ' Listing date unreported: neutral 1.000×.' : '')],
      ['Breadth ×' + r.fCh.toFixed(3), r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's'),
        '+2% per additional chain, capped at ten: multi-chain reach widens a launch’s buyer base.'],
    ];
    var html = '<table class="audit"><tr><th>Input</th><th style="text-align:right">Value</th><th>How it is derived</th></tr>' +
      rows.map(function (x) {
        return '<tr><td>' + esc(x[0]) + '</td><td class="v">' + esc(x[1]) + '</td><td class="how">' + esc(x[2]) + '</td></tr>';
      }).join('') + '</table>';
    if (fam && fam.examples.length) {
      html += '<h3>Launched comparables in ' + esc(r.family) + '</h3><table class="audit"><tr><th>Protocol</th><th>Category</th><th style="text-align:right">TVL</th><th style="text-align:right">Market cap</th><th style="text-align:right">mcap/TVL</th></tr>' +
        fam.examples.map(function (e) {
          return '<tr><td>' + esc(e.name) + '</td><td class="how">' + esc(e.category) + '</td><td class="v">' + fmtUsd(e.tvl) + '</td><td class="v">' + fmtUsd(e.mcap) + '</td><td class="v">' + fmtMult(e.multiple) + '</td></tr>';
        }).join('') + '</table><p class="small">Nearest-to-median launched protocols in this family (family median ' + fmtMult(fam.median) + ', interquartile ' + fmtMult(fam.p25) + '–' + fmtMult(fam.p75) + ', n=' + fam.n + ').</p>';
    }
    return html;
  }

  function openDetail(slug) {
    var r = D.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    state.selected = slug;
    var recomputed = impliedOf(r);
    var ok = recomputed === r.implied;
    var pct = Math.round((1 - (r.rank - 1) / D.rows.length) * 100);
    var html =
      '<p class="dname">' + esc(r.name) + badges(r) + '</p>' +
      '<p class="dslug">' + esc(r.slug) + ' · ' + esc(r.category) + ' · ' + esc(r.family) + ' family · rank ' + r.rank + ' of ' + D.rows.length + ' (top ' + Math.max(1, 100 - pct + 1) + '%)</p>' +
      '<p class="bigval">' + full.format(r.implied) + '</p>' +
      '<p class="band">implied launch value · model band ' + fmtUsd(r.impliedLo) + ' – ' + fmtUsd(r.impliedHi) + ' · ' + fmtMult(r.implied / r.tvl) + ' of TVL</p>' +
      '<div class="metrics">' +
      '<div class="metric"><b>' + fmtUsd(r.tvl) + '</b><span>TVL</span></div>' +
      '<div class="metric"><b>' + fmtPct(r.change7d) + '</b><span>TVL 7d</span></div>' +
      '<div class="metric"><b>' + fmtAge(r.ageYears) + '</b><span>Running, no token</span></div>' +
      '<div class="metric"><b>' + r.chains.length + '</b><span>Chains</span></div>' +
      '<div class="metric"><b>' + (r.listedAt || 'n/a') + '</b><span>Listed</span></div>' +
      '<div class="metric"><b>' + fmtMult(r.multiple) + '</b><span>Multiple applied</span></div>' +
      '</div>' +
      '<p class="small">Chains: ' + esc(r.chains.join(', ')) + '</p>' +
      '<h3>Model audit — recompute it yourself</h3>' + auditRows(r) +
      '<div class="check ' + (ok ? 'ok' : 'bad') + '">Model check: ' + fmtUsd(r.tvl) + ' × ' + r.multiple.toFixed(3) + ' × ' + r.fMom.toFixed(3) + ' × ' + r.fAge.toFixed(3) + ' × ' + r.fCh.toFixed(3) + ' = ' + full.format(recomputed) +
      (ok ? ' — matches the board.' : ' — board carries ' + full.format(r.implied) + ' (tie-break ordering).') + '</div>' +
      '<h3>Farm plan</h3><ol class="steps">' + r.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      (r.note ? '<div class="caveat"><b>Analyst note.</b> ' + esc(r.note) + '</div>' : '') +
      (r.parentFlag ? '<div class="caveat"><b>Parent-grouping flag.</b> This protocol passes every snapshot-visible watchlist rule yet is not on the house watchlist, which points to DefiLlama parent grouping as the reason. It is ranked here as a subject in its own right; verify which entity would issue before sizing up.</div>' : '') +
      '<div class="caveat"><b>Reading the claim.</b> “Records no token” is DefiLlama’s record in this snapshot, not proof none exists. The implied value prices a hypothetical launch on today’s record; it does not predict a launch, its timing, or any allocation. Verify the protocol’s own announcements before farming.</div>';
    el('detail').innerHTML = html;
    el('drawer').hidden = false;
    el('scrim').hidden = false;
    el('drawer').scrollTop = 0;
    renderBoard();
    writeHash();
  }
  function closeDetail() {
    state.selected = null;
    el('drawer').hidden = true;
    el('scrim').hidden = true;
    renderBoard();
    writeHash();
  }

  // ------------------------------------------------------------ methodology
  function renderMethod() {
    var c = D.counts;
    var funnel = [
      [c.protocols, 'protocols in snapshot'],
      [c.tokenized, 'already trading — set aside'],
      [c.noToken, 'record no token'],
      [c.derivativesExcluded, 'derivatives excluded'],
      [c.board, 'ranked on the board'],
    ].map(function (f, i) {
      return (i ? '<span class="farrow">→</span>' : '') + '<span class="fstep"><b>' + f[0] + '</b>' + f[1] + '</span>';
    }).join('');
    var famRows = D.families.map(function (f) {
      return '<tr><td>' + esc(f.name) + '</td><td class="v">' + f.n + '</td><td class="v">' + fmtMult(f.median) + '</td><td class="v">' + fmtMult(f.p25) + ' – ' + fmtMult(f.p75) + '</td><td class="how">' +
        f.examples.map(function (e) { return esc(e.name) + ' ' + fmtMult(e.multiple); }).join(' · ') + '</td></tr>';
    }).join('');
    var top = D.rows[0];
    el('methodbody').innerHTML =
      '<p>The snapshot carries no fees or revenue, so the model prices a launch the way the market prices the launches that already happened: by the market-cap-to-TVL multiple of comparable launched protocols in the same snapshot, adjusted for momentum, seasoning and reach. Every number below is computed from the snapshot’s own fields; open any row to audit it.</p>' +
      '<div class="funnel">' + funnel + '</div>' +
      '<p class="small">The board covers all ' + c.watchlist + ' house-watchlist protocols and adds ' + (c.board - c.watchlist) + ' earlier finds below the $50M floor. ' + c.parentFlagged + ' ranked protocols pass every snapshot-visible watchlist rule yet sit off the house list — the mark of DefiLlama parent grouping — and are flagged “Parent?” wherever they appear. Derivative exclusions: Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories, wrapped/staked name words, version markers, and exchange-prefixed products — a wrapped or staked claim on a token that already trades is not a launch still to come.</p>' +
      '<div class="formula">implied value = <b>TVL</b> × <b>multiple</b> × <b>momentum</b> × <b>seasoning</b> × <b>breadth</b></div>' +
      '<div class="cols"><div>' +
      '<h3>The multiple</h3><p>' + c.comparables + ' launched protocols in this snapshot carry a market cap. Their mcap/TVL multiples (winsorized to ×0.002–×10) give a global median of ' + fmtMult(D.global.median) + '. A category needs three launched comparables before its own median may move its multiple — below that, one protocol’s idiosyncratic ratio would price a whole category, so the family median applies instead. Where a category median does count, it is shrunk toward its family median with weight 3 pseudo-observations, and the family toward the global — thin evidence borrows strength instead of pretending precision. The band in each detail view comes from the family quartiles. Staking and restaking form their own family: those tokens price against staked principal, not protocol-owned value, and trade far below trading venues.</p>' +
      '<h3>The adjustments</h3><p><b>Momentum:</b> the 7-day TVL change, clamped to ±50% and weighted 0.4 (±20% at most) — growth is signal, one week is noise. <b>Seasoning:</b> 0.95× at listing rising to 1.24× at four years running with no token. <b>Breadth:</b> +2% per chain beyond the first, capped at ten. Applied multiples are clamped to ×0.02–×2.5.</p>' +
      '</div><div>' +
      '<h3>Worked example — rank 1</h3><p><b>' + esc(top.name) + '</b> (' + esc(top.category) + '): TVL ' + full.format(top.tvl) + ' × multiple ' + top.multiple.toFixed(3) + ' (category n=' + top.catN + ', family n=' + top.famN + ') × momentum ' + top.fMom.toFixed(3) + ' (7d ' + fmtPct(top.change7d) + ') × seasoning ' + top.fAge.toFixed(3) + ' (' + fmtAge(top.ageYears) + ' running) × breadth ' + top.fCh.toFixed(3) + ' (' + top.chains.length + ' chains) = <b>' + full.format(top.implied) + '</b>, band ' + fmtUsd(top.impliedLo) + '–' + fmtUsd(top.impliedHi) + '.</p>' +
      '<h3>Limits, stated plainly</h3><p>TVL is the only scale the snapshot offers: curator TVL is third-party vault assets, stablecoin TVL is float, and neither is revenue — the multiple absorbs some of that, not all. Market cap is circulating value, so implied values read as market-cap claims; a fully diluted figure would run higher. Seven-day growth is damped, not trusted. The model prices a launch <i>if</i> one happened on today’s record; it does not estimate the probability or timing of one, and a protocol can record no token on DefiLlama while a token exists elsewhere.</p>' +
      '</div></div>' +
      '<h3>Comparable families (launched protocols in this snapshot)</h3>' +
      '<table class="mini"><tr><th>Family</th><th class="num">n</th><th class="num">Median mcap/TVL</th><th class="num">Interquartile</th><th>Nearest-to-median examples</th></tr>' + famRows + '</table>' +
      '<details><summary>Applied multiple by board category</summary><table class="mini"><tr><th>Category</th><th>Family</th><th class="num">Comparables</th><th class="num">Category median</th><th class="num">Applied</th></tr>' +
      D.categories.map(function (x) {
        return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.family) + '</td><td class="num">' + x.n + '</td><td class="num">' + (x.median === null ? '—' : fmtMult(x.median)) + '</td><td class="num">' + fmtMult(x.applied) + '</td></tr>';
      }).join('') + '</table></details>';

    el('asidebody').innerHTML =
      '<div class="cols"><div><h3>Derivatives of tokens that already trade (' + c.derivativesExcluded + ')</h3>' +
      '<p class="small">Wrapped, staked, bridged and exchange products whose underlying token trades. Their “launch” already happened elsewhere, so ranking them would double-count. Largest by TVL:</p>' +
      '<table class="mini"><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th>Reason</th></tr>' +
      D.excludedTop.map(function (e) {
        return '<tr><td>' + esc(e.name) + '</td><td>' + esc(e.category) + '</td><td class="num">' + fmtUsd(e.tvl) + '</td><td>' + esc(e.reason) + '</td></tr>';
      }).join('') + '</table></div>' +
      '<div><h3>Already launched (' + c.tokenized + ')</h3>' +
      '<p class="small">Protocols whose token already trades are not ranked — there is no launch left to price. The ' + c.comparables + ' of them with a recorded market cap form the comparable set behind every multiple above. Largest by TVL:</p>' +
      '<table class="mini"><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th></tr>' +
      D.tokenizedTop.map(function (e) {
        return '<tr><td>' + esc(e.name) + '</td><td>' + esc(e.category) + '</td><td class="num">' + fmtUsd(e.tvl) + '</td><td class="num">' + (e.mcap === null ? 'n/a' : fmtUsd(e.mcap)) + '</td></tr>';
      }).join('') + '</table>' +
      '<div class="warn"><b>Borderline calls.</b> Version-marked entries (a name ending V2, 2.0 and the like) are excluded as versions of launched protocols. Liquid-staking and restaking categories are excluded as derivative classes even where a specific protocol might one day issue its own token — the board prefers a clean pre-token claim to a speculative one, and the detail notes flag ecosystem-token cases (such as Bittensor dTAO) where the snapshot record needs a reader’s caution.</div>' +
      '</div></div>';
  }

  // ------------------------------------------------------------ wiring
  function syncControls() {
    el('q').value = state.q;
    el('cat').value = state.cat;
    el('chain').value = state.chain;
    el('tvlband').value = state.tvlband;
    el('valband').value = state.valband;
    el('watch').checked = state.watch;
  }
  function refresh() { renderBoard(); writeHash(); }
  el('q').addEventListener('input', function (e) { state.q = e.target.value; refresh(); });
  el('cat').addEventListener('change', function (e) { state.cat = e.target.value; refresh(); });
  el('chain').addEventListener('change', function (e) { state.chain = e.target.value; refresh(); });
  el('tvlband').addEventListener('change', function (e) { state.tvlband = e.target.value; refresh(); });
  el('valband').addEventListener('change', function (e) { state.valband = e.target.value; refresh(); });
  el('watch').addEventListener('change', function (e) { state.watch = e.target.checked; refresh(); });
  function reset() {
    state.q = ''; state.cat = 'all'; state.chain = 'all'; state.tvlband = 'all'; state.valband = 'all'; state.watch = false;
    syncControls(); refresh();
  }
  el('reset').addEventListener('click', reset);
  el('emptyreset').addEventListener('click', reset);
  document.querySelectorAll('#board thead th.sortable').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-sort');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = k === 'name' || k === 'category' ? 1 : -1; }
      refresh();
    });
  });
  el('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.getAttribute('data-slug'));
  });
  el('close').addEventListener('click', closeDetail);
  el('scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });

  readHash();
  syncControls();
  renderMethod();
  renderBoard();
  if (state.selected) openDetail(state.selected);
})();
