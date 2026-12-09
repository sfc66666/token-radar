// Token Launch Radar: the page's whole logic, with no framework and no network.
// window.RADAR (data.js, written by main.ts from the same board as board.json) is the only input.
// Deep links: #p/<slug> opens a protocol, #p/<slug>/plan opens it scrolled to its farm plan,
// #f/<k>=<v>&... applies filters, #live and #model switch views.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) {
    document.body.textContent = 'No data: run main.ts to write data.js beside this page.';
    return;
  }

  // ---- formatting -------------------------------------------------------------------------
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fmt = function (n) {
    if (n === null || n === undefined) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  };
  var fmtInt = function (n) {
    return '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };
  var pct = function (n) {
    if (n === null || n === undefined) return '<span class="muted" title="DefiLlama reports no seven-day change">—</span>';
    var cls = n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  };
  var mult = function (n) {
    return '×' + Number(n).toFixed(3);
  };
  var age = function (d) {
    return d === null ? '<span class="muted" title="DefiLlama gives no listing date">no date</span>' : d + ' d';
  };
  var $ = function (sel) {
    return document.querySelector(sel);
  };
  var get = function (o, path) {
    return path.split('.').reduce(function (x, k) { return x == null ? null : x[k]; }, o);
  };

  // ---- state and deep links ----------------------------------------------------------------
  var DEFAULTS = { q: '', tier: 'all', cat: '', chain: '', minTvl: '0', sort: 'rank', dir: 'asc', tab: 'board', slug: '', plan: false };
  var state = {};
  var SORTS = {
    rank: 'rank', value: 'implied_value_usd', tvl: 'tvl_usd', growth: 'change_7d', age: 'age_days',
    per1k: 'farmer.per_1000_usd', multiple: 'model.category_multiple',
  };
  var LABELS = {
    rank: 'Board rank', value: 'Implied value', tvl: 'TVL', growth: '7-day change', age: 'Days without token',
    per1k: '$ per $1k farmed', multiple: 'Category multiple',
  };

  function readHash() {
    state = Object.assign({}, DEFAULTS);
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (h === 'live' || h === 'model') {
      state.tab = h;
    } else if (h.indexOf('p/') === 0) {
      var parts = h.slice(2).split('/');
      state.slug = parts[0];
      state.plan = parts[1] === 'plan';
    } else if (h.indexOf('f/') === 0) {
      h.slice(2).split('&').forEach(function (kv) {
        var p = kv.split('=');
        if (p.length === 2 && Object.prototype.hasOwnProperty.call(DEFAULTS, p[0])) state[p[0]] = p[1];
      });
    }
    if (!SORTS[state.sort]) state.sort = 'rank';
    if (state.dir !== 'asc' && state.dir !== 'desc') state.dir = 'asc';
    if (['all', 'watchlist', 'early'].indexOf(state.tier) < 0) state.tier = 'all';
  }

  function writeHash() {
    var h = '#';
    if (state.tab === 'live' || state.tab === 'model') {
      h = '#' + state.tab;
    } else if (state.slug) {
      h = '#p/' + encodeURIComponent(state.slug) + (state.plan ? '/plan' : '');
    } else {
      var parts = [];
      Object.keys(DEFAULTS).forEach(function (k) {
        if (k === 'tab' || k === 'slug' || k === 'plan') return;
        if (state[k] !== DEFAULTS[k]) parts.push(k + '=' + encodeURIComponent(state[k]));
      });
      if (parts.length) h = '#f/' + parts.join('&');
    }
    if (location.hash !== h) history.replaceState(null, '', h);
  }

  // ---- the board ---------------------------------------------------------------------------
  var bySlug = {};
  R.rows.forEach(function (r) { bySlug[r.slug] = r; });

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var min = Number(state.minTvl) || 0;
    var rows = R.rows.filter(function (r) {
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.cat && (r.category || 'uncategorized') !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < min) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = SORTS[state.sort];
    var dir = state.dir === 'desc' ? -1 : 1;
    rows.sort(function (a, b) {
      var va = get(a, key);
      var vb = get(b, key);
      if (va === null && vb === null) return a.rank - b.rank;
      if (va === null) return 1;
      if (vb === null) return -1;
      return (va - vb) * dir || a.rank - b.rank;
    });
    return rows;
  }

  function rowHtml(r) {
    var badge = r.tier === 'watchlist' ? '<span class="badge wl">watchlist</span>' : '<span class="badge early">early</span>';
    var chains = r.chains.slice(0, 3).map(esc).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '');
    return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === state.slug ? ' class="sel"' : '') + '>' +
      '<td class="rank">' + r.rank + '</td>' +
      '<td><div class="pname"><b>' + esc(r.name) + badge + '</b><small>' + esc(r.slug) + ' · ' + chains + '</small></div></td>' +
      '<td>' + esc(r.category || '—') + '</td>' +
      '<td class="num">' + fmt(r.tvl_usd) + '</td>' +
      '<td class="num">' + pct(r.change_7d) + '</td>' +
      '<td class="num">' + age(r.age_days) + '</td>' +
      '<td class="num big">' + fmt(r.implied_value_usd) + '</td>' +
      '<td class="num">$' + r.farmer.per_1000_usd.toFixed(2) + '</td>' +
      '</tr>';
  }

  function headHtml() {
    var cols = [['value', 'Implied value'], ['tvl', 'TVL'], ['growth', '7d'], ['age', 'No token for'], ['per1k', '$ per $1k']];
    var html = '<thead><tr><th>#</th><th colspan="2">Protocol</th>';
    cols.forEach(function (c) {
      html += '<th data-sort="' + c[0] + '" class="' + (state.sort === c[0] ? 'sorted' : '') + '" title="' + LABELS[c[0]] + ': click to sort">' + c[1] + '</th>';
    });
    html += '</tr></thead>';
    return html;
  }

  function renderBoard() {
    var rows = filteredRows();
    var board = $('#board');
    if (!rows.length) {
      board.innerHTML = '<div class="empty">No protocol matches these filters. <a href="#" id="reset2">Reset</a></div>';
      $('#count').textContent = '';
      return;
    }
    board.innerHTML = '<table>' + headHtml() + '<tbody>' + rows.map(rowHtml).join('') + '</tbody></table>';
    $('#count').textContent = 'Showing ' + rows.length + ' of ' + R.rows.length + ' protocols · ' +
      (state.sort === 'rank' ? 'board rank' : LABELS[state.sort]) + ', ' + (state.dir === 'desc' ? 'high to low' : 'low to high');
  }

  // ---- the detail view ---------------------------------------------------------------------
  function eqRow(name, value, text, share) {
    var w = Math.max(0, Math.min(100, Math.round(share * 100)));
    return '<div class="row"><span class="n">' + name + '</span><span class="bar"><i style="width:' + w + '%"></i></span><span class="x">' + value + '</span></div>' +
      '<div class="row" style="grid-template-columns:92px 1fr"><span></span><span class="muted" style="font-size:11px">' + text + '</span></div>';
  }

  function renderDetail() {
    var panel = $('#detail');
    var r = bySlug[state.slug];
    var wrap = $('#wrap');
    if (!r) {
      panel.innerHTML = '';
      panel.style.display = 'none';
      wrap.className = 'wrap';
      return;
    }
    panel.style.display = '';
    wrap.className = 'wrap detail';
    var m = r.model;
    var peers = m.priced_peers === 0 ? 'no priced peer, so the all-category median' : m.priced_peers + ' priced peer' + (m.priced_peers === 1 ? '' : 's');
    var offFloor = r.tier === 'early' && r.tvl_usd >= R.floor_usd;
    var chains = r.chains.slice(0, 6).map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') +
      (r.chains.length > 6 ? '<span class="chip">+' + (r.chains.length - 6) + ' more</span>' : '');
    var steps = r.farm_steps.map(function (s) {
      return '<li>' + esc(s).replace(/(Cost:|Time:)/g, '<b>$1</b>') + '</li>';
    }).join('');
    var share = R.model.airdrop_share * 100;
    panel.innerHTML =
      '<button class="close" id="close" title="Close (Esc)">×</button>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="slug">' + esc(r.slug) + ' · rank ' + r.rank + ' of ' + R.rows.length + '</div>' +
      '<div class="meta"><span class="chip">' + esc(r.category || 'no category') + '</span>' + chains +
      '<span class="chip">TVL ' + fmt(r.tvl_usd) + '</span><span class="chip">7d ' + (r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</span></div>' +
      (offFloor ? '<div class="note">Above the $' + (R.floor_usd / 1e6) + 'M floor yet absent from the house watchlist: DefiLlama may record a parent protocol the snapshot does not carry, so read this row as a candidate, not a confirmed launch.</div>' : '') +
      '<div class="hero"><div class="k">Implied token value</div><div class="v">' + fmtInt(r.implied_value_usd) + '</div><div class="s">What a token would be worth if the protocol\'s record stayed as the snapshot shows it: the radar\'s own claim, not a prediction of a launch.</div></div>' +
      '<div class="farmer-line">If <b>' + share + '%</b> of the supply were airdropped, the pool would be <b>' + fmtInt(r.farmer.pool_usd) + '</b>, and each <b>$1,000</b> of today\'s TVL would meet <b>$' + r.farmer.per_1000_usd.toFixed(2) + '</b> of it.</div>' +
      '<h3>How the value is built</h3>' +
      '<div class="eq">' +
      '<div class="row"><span class="n">TVL</span><span class="bar"><i style="width:100%"></i></span><span class="x">' + fmt(r.tvl_usd) + '</span></div>' +
      '<div class="row" style="grid-template-columns:92px 1fr"><span></span><span class="muted" style="font-size:11px">Capital in the protocol today</span></div>' +
      eqRow('Category ×', mult(m.category_multiple), esc(r.category || 'Uncategorized') + ' · ' + peers, m.category_multiple / 2) +
      eqRow('Growth ×', mult(m.growth_multiplier), 'seven-day TVL change ' + (r.change_7d === null ? 'unreported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%, clamped to −50%…+100%'), (m.growth_multiplier - 0.7) / 0.9) +
      eqRow('Season ×', mult(m.season_multiplier), (r.age_days === null ? 'listing date unknown, counted as ' + R.model.unknown_age_days + ' days' : r.age_days + ' days running with no token'), (m.season_multiplier - 0.7) / 0.35) +
      eqRow('Breadth ×', mult(m.breadth_multiplier), r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ': ' + (r.chains.length ? esc(r.chains.slice(0, 4).join(', ')) : 'none named'), (m.breadth_multiplier - 0.9) / 0.35) +
      '<div class="row total"><span class="n">Implied value</span><span></span><span class="x">' + fmtInt(r.implied_value_usd) + '</span></div>' +
      '</div>' +
      '<h3 id="plan">Farm plan · ' + r.farm_steps.length + ' steps</h3>' +
      '<ol class="steps">' + steps + '</ol>' +
      '<div class="muted" style="font-size:11px;margin-top:6px">The airdrop share is a stated assumption, not a figure in the snapshot: the pool is the implied value × ' + share + '%, split evenly across today\'s TVL.</div>' +
      '<button class="copy" id="copy">Copy the plan as text</button>';
    if (state.plan) {
      var plan = $('#plan');
      panel.scrollTop = plan.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 12;
    } else {
      panel.scrollTop = 0;
    }
    $('#close').onclick = function () { state.slug = ''; state.plan = false; writeHash(); render(); };
    $('#copy').onclick = function () {
      var text = r.name + ' (' + r.slug + ') · implied value ' + fmtInt(r.implied_value_usd) + '\n' + r.farm_steps.map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
      this.textContent = 'Copied';
      var b = this;
      setTimeout(function () { b.textContent = 'Copy the plan as text'; }, 1500);
    };
  }

  // ---- the filters -------------------------------------------------------------------------
  function options(list, selected, label) {
    return '<option value="">' + label + '</option>' + list.map(function (x) {
      return '<option value="' + esc(x) + '"' + (x === selected ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('');
  }

  function renderFilters() {
    var cats = {};
    var chains = {};
    R.rows.forEach(function (r) {
      var c = r.category || 'uncategorized';
      cats[c] = (cats[c] || 0) + 1;
      r.chains.forEach(function (ch) { chains[ch] = (chains[ch] || 0) + 1; });
    });
    var catList = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });
    var chainList = Object.keys(chains).sort(function (a, b) { return chains[b] - chains[a]; });
    var f = $('#filters');
    f.innerHTML =
      '<input type="search" id="q" placeholder="Search name, slug, category, chain" value="' + esc(state.q) + '">' +
      '<span class="chips" id="tiers">' +
      ['all', 'watchlist', 'early'].map(function (t) {
        var n = t === 'all' ? R.rows.length : t === 'watchlist' ? R.counts.watchlist : R.counts.early;
        return '<button data-tier="' + t + '" class="' + (state.tier === t ? 'on' : '') + '">' + (t === 'all' ? 'All' : t === 'watchlist' ? 'Watchlist' : 'Early finds') + ' ' + n + '</button>';
      }).join('') + '</span>' +
      '<label>Category <select id="cat">' + options(catList, state.cat, 'any') + '</select></label>' +
      '<label>Chain <select id="chain">' + options(chainList, state.chain, 'any') + '</select></label>' +
      '<label>TVL <select id="minTvl">' +
      [['0', 'any'], ['10000000', '≥ $10M'], ['50000000', '≥ $50M'], ['100000000', '≥ $100M'], ['500000000', '≥ $500M']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.minTvl === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label>Sort <select id="sort">' + Object.keys(SORTS).map(function (k) {
        return '<option value="' + k + '"' + (state.sort === k ? ' selected' : '') + '>' + LABELS[k] + '</option>';
      }).join('') + '</select></label>' +
      '<span class="chips"><button id="asc" class="' + (state.dir === 'asc' ? 'on' : '') + '" title="Ascending: low to high">↑ low to high</button><button id="desc" class="' + (state.dir === 'desc' ? 'on' : '') + '" title="Descending: high to low">↓ high to low</button></span>' +
      '<button class="reset" id="reset">Reset</button>';
    $('#q').oninput = function () { state.q = this.value; writeHash(); renderBoard(); };
    $('#tiers').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; state.tier = b.getAttribute('data-tier'); writeHash(); renderFilters(); renderBoard(); };
    $('#cat').onchange = function () { state.cat = this.value; writeHash(); renderBoard(); };
    $('#chain').onchange = function () { state.chain = this.value; writeHash(); renderBoard(); };
    $('#minTvl').onchange = function () { state.minTvl = this.value; writeHash(); renderBoard(); };
    $('#sort').onchange = function () { state.sort = this.value; state.dir = this.value === 'rank' ? 'asc' : 'desc'; writeHash(); renderFilters(); renderBoard(); };
    $('#asc').onclick = function () { state.dir = 'asc'; writeHash(); renderFilters(); renderBoard(); };
    $('#desc').onclick = function () { state.dir = 'desc'; writeHash(); renderFilters(); renderBoard(); };
    $('#reset').onclick = function () { Object.assign(state, DEFAULTS, { tab: 'board' }); writeHash(); render(); };
  }

  // ---- the other views ---------------------------------------------------------------------
  function renderLive() {
    var rows = R.live.map(function (r) {
      var ratio = r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(3) : '—';
      return '<tr><td><div class="pname"><b>' + esc(r.name) + '</b><small>' + esc(r.slug) + ' · ' + r.chains.slice(0, 3).map(esc).join(', ') + '</small></div></td>' +
        '<td>' + esc(r.category || '—') + '</td><td class="num">' + fmt(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num big">' + fmt(r.mcap_usd) + '</td><td class="num">' + ratio + '</td></tr>';
    }).join('');
    $('#board').innerHTML = '<p class="view-note">These ' + R.live.length + ' protocols (of ' + R.counts.live + ' in the snapshot) already have a token the market prices. They are kept apart from the board: their market caps are the market\'s own values, and the median of their market-cap-to-TVL ratio, per category, is the multiple the board prices pre-token protocols with.</p>' +
      '<div class="board"><table><thead><tr><th>Protocol</th><th>Category</th><th>TVL</th><th>7d</th><th>Market cap</th><th>mcap / TVL</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    $('#count').textContent = '';
  }

  function renderModel() {
    var M = R.model;
    var rows = R.multiples.map(function (m) {
      return '<tr><td>' + esc(m.category) + '</td><td class="num">' + m.peers + '</td><td class="num">' + (m.peer_median === null ? '—' : m.peer_median.toFixed(3)) + '</td><td class="num big">×' + m.multiple.toFixed(4) + '</td></tr>';
    }).join('');
    $('#board').innerHTML = '<div class="prose">' +
      '<p class="view-note">A protocol\'s launch is the token it may issue one day. The board ranks the protocols whose snapshot entry records no token (no market cap, no CoinGecko id, no symbol) and that are not a wrapped, staked, bridged, versioned or exchange product. Every row is scored by the same function, and no protocol name is special-cased.</p>' +
      '<h2>The value model · ' + esc(R.model_version) + '</h2>' +
      '<div class="formula">implied_value_usd = TVL × category multiple × growth × season × breadth</div>' +
      '<div class="grid2" style="margin-top:12px">' +
      '<div><h3>Category multiple</h3><p>The market\'s own market-cap-to-TVL ratio for the protocol\'s category, measured at run time on the snapshot\'s priced protocols: the median of the peers\' ratios in log space, shrunk toward the all-category median with a pseudo-count of ' + M.shrink_k + ', and clamped to ×' + M.multiple_floor + '…×' + M.multiple_cap + '. A category with no priced peer takes the all-category median.</p></div>' +
      '<div><h3>Growth</h3><p>1 + clamp(change_7d, ' + M.growth_floor + '%, ' + M.growth_cap + '%) / 100 × ' + M.growth_weight + '. An unreported change counts as zero.</p></div>' +
      '<div><h3>Season</h3><p>' + M.season_floor + ' + ' + (1 - M.season_floor) + ' × min(days without a token, ' + M.season_days + ') / ' + M.season_days + '. A protocol that has run longer with no token has more behind it when the launch comes; an unknown listing date counts as ' + M.unknown_age_days + ' days.</p></div>' +
      '<div><h3>Breadth</h3><p>min(1 + ' + M.breadth_weight + ' × (chains − 1), ' + M.breadth_cap + '): a protocol deployed on more chains reaches more users.</p></div>' +
      '</div>' +
      '<h3>The multiples this snapshot produced</h3>' +
      '<div class="board"><table class="plain"><thead><tr><th>Category</th><th>Priced peers</th><th>Peer median</th><th>Used multiple</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<h3>The watchlist and the farmer\'s arithmetic</h3>' +
      '<p>The house watchlist names the ' + R.counts.watchlist + ' protocols at or above $' + (R.floor_usd / 1e6) + 'M of TVL that record no token and are not a wrapped, staked or bridged product; the board covers every one of them and adds ' + R.counts.early + ' more pre-token protocols below the floor or off the list. The farmer\'s arithmetic assumes ' + (M.airdrop_share * 100) + '% of a launched token\'s supply is airdropped and split evenly across today\'s TVL; it is a stated assumption for comparing rows, not a figure from the snapshot.</p>' +
      '</div>';
    $('#count').textContent = '';
  }

  // ---- the page ----------------------------------------------------------------------------
  function renderKpis() {
    var top = R.rows[0];
    var early = R.rows.filter(function (r) { return r.tier === 'early'; })[0];
    var peers = R.multiples.reduce(function (n, m) { return n + m.peers; }, 0);
    $('#kpis').innerHTML =
      '<div class="kpi"><div class="k">Board rows</div><div class="v">' + R.counts.board + '</div><div class="s">' + R.counts.watchlist + ' on the watchlist · ' + R.counts.early + ' early finds</div></div>' +
      '<div class="kpi"><div class="k">Top implied value</div><div class="v">' + fmt(top.implied_value_usd) + '</div><div class="s">' + esc(top.name) + ' · ' + esc(top.category || '') + '</div></div>' +
      '<div class="kpi"><div class="k">Top early find</div><div class="v violet">' + fmt(early.implied_value_usd) + '</div><div class="s">#' + early.rank + ' ' + esc(early.name) + ' · off the watchlist</div></div>' +
      '<div class="kpi"><div class="k">Priced peers</div><div class="v amber">' + peers + '</div><div class="s">token-bearing protocols that set the multiples</div></div>';
  }

  function render() {
    var tab = state.tab;
    document.querySelectorAll('.tabs button').forEach(function (b) { b.className = b.getAttribute('data-tab') === tab ? 'on' : ''; });
    $('#filters').style.display = tab === 'board' ? '' : 'none';
    if (tab === 'live') renderLive();
    else if (tab === 'model') renderModel();
    else {
      renderFilters();
      renderBoard();
    }
    renderDetail();
  }

  // ---- wiring ------------------------------------------------------------------------------
  document.querySelector('.tabs').onclick = function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    state.tab = b.getAttribute('data-tab');
    if (state.tab !== 'board') { state.slug = ''; state.plan = false; }
    writeHash();
    render();
  };
  $('#board').addEventListener('click', function (e) {
    if (e.target.id === 'reset2') { Object.assign(state, DEFAULTS); writeHash(); render(); return; }
    var th = e.target.closest('th[data-sort]');
    if (th) {
      var k = th.getAttribute('data-sort');
      if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      else { state.sort = k; state.dir = k === 'rank' ? 'asc' : 'desc'; }
      writeHash();
      renderFilters();
      renderBoard();
      return;
    }
    var tr = e.target.closest('tr[data-slug]');
    if (tr) { state.slug = tr.getAttribute('data-slug'); state.plan = false; writeHash(); render(); }
  });
  $('#board').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var tr = e.target.closest('tr[data-slug]');
    if (tr) { e.preventDefault(); state.slug = tr.getAttribute('data-slug'); state.plan = false; writeHash(); render(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.slug) { state.slug = ''; state.plan = false; writeHash(); render(); }
  });
  window.addEventListener('hashchange', function () { readHash(); render(); });

  document.querySelector('.brand p').textContent = 'Protocols with no token yet, ranked by what their launch would be worth · snapshot ' + R.as_of + ' · ' + R.counts.protocols + ' protocols, ' + R.counts.live + ' with a token';
  renderKpis();
  readHash();
  render();
})();
