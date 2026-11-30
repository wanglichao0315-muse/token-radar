// Token Radar dashboard (model radar-2). Reads window.RADAR, written beside dashboard/ by main.ts,
// and renders the ranked board, a per-protocol detail view with the model's own derivation and farm
// plan, the live-token calibration the model measured, and the model's rules. No network: every
// byte it shows is in data.js. View state lives in the location hash (#view, #detail, #cat, #watch,
// #q, #sort) so any view can be linked or captured as it stands.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var bySlug = {};
  DATA.rows.forEach(function (r) { bySlug[r.slug] = r; });

  var state = { view: 'board', q: '', category: 'all', chain: 'all', watch: false, sort: 'implied', selected: null };
  (function fromHash() {
    var h = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (h.get('view')) state.view = h.get('view');
    if (h.get('detail')) state.selected = h.get('detail');
    if (h.get('cat')) state.category = h.get('cat');
    if (h.get('chain')) state.chain = h.get('chain');
    if (h.get('watch') === '1') state.watch = true;
    if (h.get('q')) state.q = h.get('q');
    if (h.get('sort')) state.sort = h.get('sort');
  })();

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); }

  var RINGS = '<svg class="rings" viewBox="0 0 48 48" fill="none" aria-hidden="true">'
    + '<circle cx="24" cy="24" r="21" stroke="#134e4a" stroke-width="2"/>'
    + '<circle cx="24" cy="24" r="14" stroke="#1d6a61" stroke-width="2"/>'
    + '<circle cx="24" cy="24" r="7" stroke="#2dd4bf" stroke-width="2"/>'
    + '<circle cx="24" cy="24" r="2.4" fill="#2dd4bf"/>'
    + '<line x1="24" y1="24" x2="40" y2="10" stroke="#2dd4bf" stroke-width="2"/></svg>';

  function header() {
    var c = DATA.calibration;
    return '<div class="masthead"><div class="brand">' + RINGS + '<div>'
      + '<h1>TOKEN <span class="thin">RADAR</span></h1>'
      + '<p class="tagline">Protocols that record no token yet, ranked by the value the market would '
      + 'have to give them to price them like their live peers, with a farm plan for each.</p></div></div>'
      + '<div class="meta">snapshot <b>' + esc(DATA.as_of) + '</b><span class="chip">model ' + esc(DATA.model_version) + '</span><br>'
      + 'source: ' + esc(DATA.source) + '</div></div>'
      + '<div class="stats">'
      + stat(DATA.scanned_size, 'protocols scanned')
      + stat('<em>' + DATA.board_size + '</em>', 'pre-token ranked')
      + stat(DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'watchlist covered')
      + stat(DATA.set_aside_size, 'products set aside')
      + stat(c.live_peers, 'live peers pricing it')
      + stat(fmtMult(c.global_multiple), 'median mcap / TVL')
      + '</div>'
      + '<div class="modelstrip">implied = TVL x <code>category multiple</code> (median mcap/TVL of live peers) '
      + 'x <code>growth</code> (7d TVL change) x <code>maturity</code> (time tracked) x <code>reach</code> (chains)'
      + '<button class="ghost" data-goto="model">How it works</button></div>';
  }
  function stat(n, l) { return '<div class="stat"><div class="n">' + n + '</div><div class="l">' + l + '</div></div>'; }

  function tabs() {
    function tab(id, label) {
      return '<button class="tab" role="tab" data-view="' + id + '" aria-selected="' + (state.view === id) + '">' + label + '</button>';
    }
    return '<div class="tabs" role="tablist">' + tab('board', 'Board') + tab('calibration', 'Calibration') + tab('model', 'Model') + '</div>';
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
    var key = {
      implied: function (r) { return r.implied_value_usd; },
      tvl: function (r) { return r.tvl_usd; },
      growth: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
      age: function (r) { return r.age_days === null ? -1 : r.age_days; },
      ratio: function (r) { return r.tvl_usd > 0 ? r.implied_value_usd / r.tvl_usd : 0; },
    }[state.sort] || function (r) { return r.implied_value_usd; };
    return rows.sort(function (a, b) { return key(b) - key(a) || a.rank - b.rank; });
  }

  function boardView() {
    var rows = visibleRows();
    var catOpts = '<option value="all">All categories</option>' + categories().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="all">All chains</option>' + chains().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var sortOpts = [['implied', 'Sort: implied value'], ['tvl', 'Sort: TVL'], ['growth', 'Sort: 7d growth'], ['age', 'Sort: age'], ['ratio', 'Sort: implied / TVL']]
      .map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var body = rows.map(function (r) {
      var chg = r.change_7d === null ? '<td>n/a</td>'
        : '<td class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>';
      return '<tr data-slug="' + esc(r.slug) + '" class="' + (r.rank <= 3 ? 'top' : '') + '" aria-selected="' + (state.selected === r.slug) + '">'
        + '<td class="rank">' + r.rank + '</td>'
        + '<td class="name l">' + esc(r.name) + (r.watchlist ? '<span class="wl">watchlist</span>' : '')
        + '<span class="sub">' + esc(r.category || 'Uncategorized') + '</span></td>'
        + '<td class="chains l">' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>'
        + '<td>' + fmtUsd(r.tvl_usd) + '</td>' + chg
        + '<td>' + fmtAge(r.age_days) + '</td>'
        + '<td class="impl">' + fmtUsd(r.implied_value_usd) + '</td>'
        + '<td>' + (r.tvl_usd > 0 ? fmtMult(r.implied_value_usd / r.tvl_usd) : 'n/a') + '</td></tr>';
    }).join('');
    var detail = state.selected && bySlug[state.selected] ? detailHtml(bySlug[state.selected]) : '';
    return '<div class="controls">'
      + '<input type="search" id="q" placeholder="Search name or slug" value="' + esc(state.q) + '">'
      + '<select id="cat">' + catOpts + '</select>'
      + '<select id="chain">' + chainOpts + '</select>'
      + '<select id="sort">' + sortOpts + '</select>'
      + '<label class="toggle"><input type="checkbox" id="watch"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>'
      + '<span class="count">showing ' + rows.length + ' of ' + DATA.board_size + '</span></div>'
      + '<div class="tablewrap"><table><thead><tr>'
      + '<th>#</th><th class="l">Protocol</th><th class="l">Chains</th><th>TVL</th><th>7d</th><th>Age</th><th>Implied value</th><th>Impl / TVL</th>'
      + '</tr></thead><tbody>' + (body || '<tr><td colspan="8"><div class="empty">No protocol matches these filters.</div></td></tr>') + '</tbody></table></div>'
      + detail;
  }

  function term(v, k, s) {
    return '<div class="term"><div class="v">' + v + '</div><div class="k">' + k + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</div>';
  }
  function detailHtml(r) {
    var multSrc = r.category_peers > 0
      ? 'median of ' + r.category_peers + ' live ' + esc(r.category || '') + ' peers'
      : 'snapshot median (too few live peers in category)';
    var steps = r.farm_steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      if (at < 0) return '<li>' + esc(s) + '</li>';
      return '<li>' + esc(s.slice(0, at)) + '<span class="ct">' + esc(s.slice(at + 1)) + '</span></li>';
    }).join('');
    return '<section class="detail" id="detail"><h2>' + esc(r.name)
      + (r.watchlist ? '<span class="wl">watchlist</span>' : '') + '</h2>'
      + '<div class="facts">rank #' + r.rank + ' of ' + DATA.board_size + ' &middot; ' + esc(r.category || 'Uncategorized')
      + ' &middot; chains: ' + esc(r.chains.join(', ') || 'none recorded')
      + ' &middot; tracked since ' + esc(r.listed_at || 'unknown') + ' (' + fmtAge(r.age_days) + ')'
      + ' &middot; records no token</div>'
      + '<div class="derive">'
      + term(fmtUsd(r.tvl_usd), 'TVL', 'snapshot figure')
      + '<span class="op">x</span>'
      + term(fmtMult(r.category_multiple), 'Category multiple', multSrc)
      + '<span class="op">x</span>'
      + term(fmtMult(r.growth_multiplier), 'Growth', '7d TVL ' + fmtPct(r.change_7d))
      + '<span class="op">x</span>'
      + term(fmtMult(r.maturity_multiplier), 'Maturity', fmtAge(r.age_days) + ' tracked')
      + '<span class="op">x</span>'
      + term(fmtMult(r.reach_multiplier), 'Reach', r.chains.length + (r.chains.length === 1 ? ' chain' : ' chains'))
      + '<span class="op">=</span>'
      + '<div class="term total"><div class="v">' + fmtUsd(r.implied_value_usd) + '</div><div class="k">Implied value</div>'
      + '<div class="s">' + fmtMult(r.tvl_usd > 0 ? r.implied_value_usd / r.tvl_usd : 0) + ' of TVL</div></div>'
      + '</div>'
      + '<h3>Farm plan</h3><ol class="steps">' + steps + '</ol></section>';
  }

  function calibrationView() {
    var cats = DATA.calibration.categories.map(function (c) {
      var used = c.peers >= DATA.model.min_peers;
      return '<tr><td class="l">' + esc(c.category) + '</td><td>' + c.peers + '</td><td>' + fmtMult(c.median_multiple) + '</td>'
        + '<td class="l">' + (used ? 'prices its category' : 'below ' + DATA.model.min_peers + ' peers: fallback applies') + '</td></tr>';
    }).join('');
    var live = DATA.live.map(function (r) {
      return '<tr><td class="name l">' + esc(r.name) + '<span class="sub">' + esc(r.category || 'Uncategorized') + '</span></td>'
        + '<td>' + fmtUsd(r.tvl_usd) + '</td><td>' + fmtUsd(r.mcap_usd) + '</td>'
        + '<td>' + (r.multiple === null ? 'n/a' : fmtMult(r.multiple)) + '</td>'
        + '<td class="' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td></tr>';
    }).join('');
    return '<div class="prose"><h2>Where the multiples come from</h2>'
      + '<p>The model invents no prices. It takes every protocol in the snapshot whose token already trades, '
      + 'divides market cap by TVL, and uses the median of each category as that category\'s multiple: '
      + DATA.calibration.live_peers + ' live peers in all, snapshot median ' + fmtMult(DATA.calibration.global_multiple) + '. '
      + 'A category with fewer than ' + DATA.model.min_peers + ' live peers is priced at the snapshot median instead.</p></div>'
      + '<div class="tablewrap" style="max-height:46vh"><table><thead><tr><th class="l">Category</th><th>Live peers</th><th>Median mcap / TVL</th><th class="l">Role</th></tr></thead>'
      + '<tbody>' + cats + '</tbody></table></div>'
      + '<div class="prose"><h2>The live set, by market cap</h2>'
      + '<p>These protocols already have a token, so the board never ranks them: it shows the market\'s own value '
      + 'and spends them as the calibration above.</p></div>'
      + '<div class="tablewrap" style="max-height:56vh"><table><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Market cap</th><th>mcap / TVL</th><th>7d</th></tr></thead>'
      + '<tbody>' + live + '</tbody></table></div>';
  }

  function modelView() {
    var m = DATA.model;
    return '<div class="prose"><h2>The model, ' + esc(DATA.model_version) + '</h2>'
      + '<p>For every protocol that records no token, the board states the value a token would carry if the market '
      + 'priced the protocol the way it prices live protocols of the same kind:</p>'
      + '<p><code>implied = TVL x category multiple x growth x maturity x reach</code></p>'
      + '<ul>'
      + '<li><b>Category multiple</b>: the median market-cap / TVL of the category\'s live-token protocols in this '
      + 'snapshot; a category with fewer than ' + m.min_peers + ' live peers falls back to the snapshot median.</li>'
      + '<li><b>Growth</b>: <code>1 + clamp(7d TVL change, ' + m.growth_floor_pct + '%, +' + m.growth_cap_pct + '%) x ' + m.growth_weight + '</code>, '
      + 'never below x' + m.growth_min_factor + ': one hot or cold week moves the price, it does not make it.</li>'
      + '<li><b>Maturity</b>: <code>' + m.maturity_floor + ' + ' + m.maturity_range + ' x min(age, ' + m.maturity_days + ' days) / ' + m.maturity_days + '</code>: '
      + 'a protocol tracked for three years with no token has had time to become one; a three-week one has not.</li>'
      + '<li><b>Reach</b>: <code>1 + ' + m.reach_per_chain + ' x extra chains</code> (capped at ' + m.reach_max_extra + ' extra): '
      + 'a launch lands on every chain the protocol already runs on.</li></ul>'
      + '<h2>What the board sets aside</h2>'
      + '<p>' + DATA.set_aside_size + ' records show no token but are not ranked. Following the watchlist\'s own construction, '
      + 'the board sets aside wrapped, staked and bridged products of tokens that already trade, exchange-operated products, '
      + 'and versioned pools of other protocols: bridge and staking product categories, names carrying the word wrapped, '
      + 'staked or staking, and names beginning with an exchange\'s name. A set-aside record may still have a token the '
      + 'snapshot does not carry, so the board says it records no token of its own, never that it has none.</p>'
      + '<h2>Reading the board</h2>'
      + '<p>Rank is the model\'s claim, not a promise: an implied value says what a token would be worth if this protocol\'s '
      + 'record stayed as it is and the market priced it like its peers. It does not say a token is coming. The farm plans '
      + 'are sized as experiments: small capital, real activity, held across more than one weekly snapshot.</p>'
      + '<div class="note">Every figure on this page is computed from the sealed snapshot dated ' + esc(DATA.as_of) + ' (' + esc(DATA.source) + '). '
      + 'Nothing here is fetched, predicted or endorsed by the snapshot\'s source.</div></div>';
  }

  function render() {
    var view = state.view === 'calibration' ? calibrationView() : state.view === 'model' ? modelView() : boardView();
    app.innerHTML = header() + tabs() + view
      + '<footer>Token Radar, model ' + esc(DATA.model_version) + '. Implied values are model estimates from the snapshot\'s '
      + 'own figures, not predictions and not investment advice. Farm at your own risk.</footer>';
    app.setAttribute('aria-busy', 'false');
    bind();
    if (state.view === 'board' && state.selected) {
      var d = document.getElementById('detail');
      if (d) d.scrollIntoView({ block: 'nearest' });
    }
  }

  function bind() {
    app.querySelectorAll('[data-view]').forEach(function (b) {
      b.addEventListener('click', function () { state.view = b.getAttribute('data-view'); render(); });
    });
    app.querySelectorAll('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { state.view = b.getAttribute('data-goto'); render(); });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; refreshTable(); });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; refreshTable(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; refreshTable(); });
    var sort = document.getElementById('sort');
    if (sort) sort.addEventListener('change', function () { state.sort = sort.value; refreshTable(); });
    var watch = document.getElementById('watch');
    if (watch) watch.addEventListener('change', function () { state.watch = watch.checked; refreshTable(); });
    bindRows();
  }
  function bindRows() {
    app.querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.selected = tr.getAttribute('data-slug');
        render();
      });
    });
  }
  // Re-render only the board section on filter changes, keeping the controls (and the search caret) intact.
  function refreshTable() {
    var wrap = app.querySelector('.tablewrap');
    var count = app.querySelector('.controls .count');
    if (!wrap) { render(); return; }
    var tmp = document.createElement('div');
    tmp.innerHTML = boardView();
    var newWrap = tmp.querySelector('.tablewrap');
    var newCount = tmp.querySelector('.controls .count');
    wrap.replaceWith(newWrap);
    if (count && newCount) count.textContent = newCount.textContent;
    var oldDetail = app.querySelector('.detail');
    var newDetail = tmp.querySelector('.detail');
    if (oldDetail && !newDetail) oldDetail.remove();
    if (!oldDetail && newDetail) newWrap.after(newDetail);
    if (oldDetail && newDetail) oldDetail.replaceWith(newDetail);
    bindRows();
  }

  render();
})();
