// Token Radar dashboard: renders window.RADAR (written by main.ts) as a
// sortable, filterable board with a detail view per protocol. No network:
// all data comes from data.js beside the page. Deep links use the hash, so a
// screenshot can open a state directly: #detail=<slug>, #cat=<category>,
// #chain=<chain>, #q=<text>, #sort=<key>.
(function () {
  'use strict';
  var R = window.RADAR || { meta: {}, rows: [], live: [] };
  var rows = R.rows || [];

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="neg">n/a</span>';
    var s = (v > 0 ? '+' : '') + v.toFixed(1) + '%';
    return '<span class="' + (v >= 0 ? 'pos' : 'neg') + '">' + s + '</span>';
  }
  function age(days) {
    if (!days) return 'new';
    if (days < 365) return Math.round(days / 30) + ' mo';
    return (days / 365).toFixed(1) + ' yr';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ---- header stats -------------------------------------------------------
  var watch = rows.filter(function (r) { return r.status === 'watchlist'; }).length;
  $('stats').innerHTML =
    '<div class="stat"><b>' + rows.length + '</b>protocols ranked</div>' +
    '<div class="stat"><b>' + watch + '</b>on the watchlist</div>' +
    '<div class="stat"><b>' + (R.meta.protocols_total || 0) + '</b>in the snapshot</div>' +
    '<div class="stat"><b>' + money(rows[0] ? rows[0].implied_value_usd : 0) + '</b>top implied value</div>' +
    '<div class="stat"><b>' + (R.meta.global_multiple || 0) + '&times;</b>global mcap / TVL multiple</div>';
  $('asof').textContent = R.meta.as_of || '';

  // ---- filter controls ----------------------------------------------------
  var cats = [], chains = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  cats.forEach(function (c) { $('cat').appendChild(new Option(c, c)); });
  chains.forEach(function (c) { $('chain').appendChild(new Option(c, c)); });

  function readHash() {
    var out = {};
    (location.hash || '').slice(1).split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv[0]) out[kv[0]] = decodeURIComponent(kv[1] || '');
    });
    return out;
  }
  function writeHash(patch) {
    var h = readHash();
    Object.keys(patch).forEach(function (k) {
      if (patch[k]) h[k] = patch[k]; else delete h[k];
    });
    var s = Object.keys(h).map(function (k) { return k + '=' + encodeURIComponent(h[k]); }).join('&');
    history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
  }

  var state = { q: '', cat: '', chain: '', status: '', sort: 'rank', detail: null };
  var h0 = readHash();
  if (h0.q) state.q = h0.q;
  if (h0.cat) state.cat = h0.cat;
  if (h0.chain) state.chain = h0.chain;
  if (h0.status) state.status = h0.status;
  if (h0.sort) state.sort = h0.sort;
  if (h0.detail) state.detail = h0.detail;
  $('q').value = state.q; $('cat').value = state.cat; $('chain').value = state.chain;
  $('status').value = state.status; $('sort').value = state.sort;

  // ---- board --------------------------------------------------------------
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.status && r.status !== state.status) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = state.sort;
    list.sort(function (a, b) {
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'growth') return (b.change_7d || 0) - (a.change_7d || 0);
      if (key === 'age') return b.age_days - a.age_days;
      if (key === 'name') return a.name.localeCompare(b.name);
      return a.rank - b.rank;
    });
    return list;
  }

  function render() {
    var list = filtered();
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols shown' +
      (state.cat ? ' · category ' + state.cat : '') +
      (state.chain ? ' · chain ' + state.chain : '') +
      (state.status ? ' · ' + state.status : '');
    $('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.detail === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><b>' + esc(r.name) + '</b>' + (r.status === 'watchlist' ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge">EARLY</span>') + '<br><span style="color:var(--faint);font-size:12px">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td></tr>';
    }).join('') || '<tr><td colspan="7">No protocols match this filter.</td></tr>';
    renderDetail();
  }

  function renderDetail() {
    var el = $('detail');
    var r = rows.filter(function (x) { return x.slug === state.detail; })[0];
    if (!r) {
      var top = rows[0];
      el.innerHTML = '<h2>Pick a protocol</h2><p class="hint">Click any row to see its implied-value breakdown and its five farm steps. ' +
        'Rank 1 is <b>' + esc(top ? top.name : '') + '</b> at ' + money(top ? top.implied_value_usd : 0) + ' — start there.</p>' +
        '<p class="hint">Watchlist rows clear the house floor ($50M TVL, no token recorded). Early rows are the same kind of protocol found below the floor.</p>';
      return;
    }
    var base = r.tvl_usd * r.multiple;
    el.innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="sub">Rank #' + r.rank + ' · ' + esc(r.category || 'DeFi') + ' · ' + esc((r.chains || []).join(', ')) +
      (r.status === 'watchlist' ? ' · <span class="badge watch">WATCHLIST</span>' : ' · <span class="badge">EARLY FIND</span>') + '</p>' +
      '<div class="big"><small>Implied value if it launched at its peers&rsquo; multiple</small>' + money(r.implied_value_usd) + '</div>' +
      '<table class="breakdown">' +
      '<tr><td>TVL</td><td>' + money(r.tvl_usd) + '</td></tr>' +
      '<tr><td>Category multiple</td><td>' + r.multiple + '&times;</td></tr>' +
      '<tr><td>Base value</td><td>' + money(base) + '</td></tr>' +
      '<tr><td>7d change &rarr; &times;' + r.growth_factor + '</td><td>' + (r.change_7d === null ? 'n/a' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</td></tr>' +
      '<tr><td>No-token age &rarr; &times;' + r.age_factor + '</td><td>' + age(r.age_days) + '</td></tr>' +
      '</table>' +
      '<p class="hint">DefiLlama records no token for this protocol — a record, not proof. Verify before farming.</p>' +
      '<h3>How to farm it</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
  }

  // ---- events ---------------------------------------------------------------
  $('q').addEventListener('input', function () { state.q = this.value; writeHash({ q: state.q }); render(); });
  $('cat').addEventListener('change', function () { state.cat = this.value; writeHash({ cat: state.cat }); render(); });
  $('chain').addEventListener('change', function () { state.chain = this.value; writeHash({ chain: state.chain }); render(); });
  $('status').addEventListener('change', function () { state.status = this.value; writeHash({ status: state.status }); render(); });
  $('sort').addEventListener('change', function () { state.sort = this.value; writeHash({ sort: state.sort }); render(); });
  $('reset').addEventListener('click', function () {
    state = { q: '', cat: '', chain: '', status: '', sort: 'rank', detail: null };
    $('q').value = ''; $('cat').value = ''; $('chain').value = ''; $('status').value = ''; $('sort').value = 'rank';
    history.replaceState(null, '', location.pathname + location.search);
    render();
  });
  document.querySelectorAll('#board thead th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      state.sort = th.getAttribute('data-sort');
      $('sort').value = state.sort;
      writeHash({ sort: state.sort });
      render();
    });
  });
  $('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    state.detail = tr.getAttribute('data-slug');
    writeHash({ detail: state.detail });
    render();
    $('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  window.addEventListener('hashchange', function () {
    var h = readHash();
    state.detail = h.detail || null;
    render();
  });

  // ---- already launched -----------------------------------------------------
  $('live-list').innerHTML = (R.live || []).map(function (p) {
    return '<li><b>' + esc(p.name) + '</b> — TVL ' + money(p.tvl_usd) +
      (p.mcap_usd ? ', token mcap ' + money(p.mcap_usd) + ' (' + (p.ratio === null ? 'n/a' : p.ratio + '&times; TVL') + ')' : ', token mcap n/a') + '</li>';
  }).join('');

  render();
})();
