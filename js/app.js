(function () {
  'use strict';

  var Haze = window.Haze, Api = window.HazeApi;
  var STALE_MS = 2 * 3600 * 1000;       // reading older than this: no verdict is shown
  var REFRESH_MS = 5 * 60 * 1000;
  var MIN_GAP_MS = 30 * 1000;           // keyless API allows about 6 calls per 10 s
  var CLOCK_SLACK_MS = 5 * 60 * 1000;   // tolerated device-clock error
  var HAZE_URL = 'https://www.haze.gov.sg/';
  var TREND = {
    worse:  { icon: '↗', text: 'Worsening' },
    better: { icon: '↘', text: 'Improving' },
    steady: { icon: '→', text: 'Steady' }
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function pref(key, fallback) {
    try { return localStorage.getItem('haze.' + key) || fallback; } catch (e) { return fallback; }
  }
  function setPref(key, val) {
    try { localStorage.setItem('haze.' + key, val); } catch (e) { /* ignore */ }
  }
  function loadCache() {
    try {
      var d = JSON.parse(localStorage.getItem('haze.last'));
      var ok = d && d.latest && d.latest.readings &&
        typeof d.latest.timestamp === 'number' && typeof d.latest.updated === 'number';
      return ok ? d : null;
    } catch (e) { return null; }
  }
  function saveCache(d) {
    try { localStorage.setItem('haze.last', JSON.stringify(d)); } catch (e) { /* ignore */ }
  }

  var state = {
    track: pref('track', 'general') === 'sensitive' ? 'sensitive' : 'general',
    data: loadCache(),
    selected: null,
    failed: false,
    loading: true
  };
  var lastSig = null;
  var lastKind = null;

  function ageText(ms) {
    var min = Math.max(0, Math.round(ms / 60000));
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    var h = Math.floor(min / 60), m = min % 60;
    return h + ' h' + (m ? ' ' + m + ' min' : '') + ' ago';
  }

  function hourText(ms) {
    return new Intl.DateTimeFormat('en-SG', {
      timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit', hour12: true
    }).format(new Date(ms));
  }

  // Derive everything the UI needs from state, so render is a pure projection.
  function derive() {
    var now = Date.now();
    var d = state.data;
    var out = { stale: false, clockSuspect: false, hasData: !!d, regions: [], worst: null, age: null, selected: null };
    if (d) {
      out.age = now - d.latest.updated;
      // The browser cannot read the server's Date header (CORS), so the device clock is the only
      // clock we have. A clock that is behind the data, or has gone backwards since the last
      // fetch, can't be trusted: show no verdict rather than guess the data's age.
      out.clockSuspect = now < d.latest.updated - CLOCK_SLACK_MS ||
        (typeof d.fetchedAt === 'number' && now < d.fetchedAt - CLOCK_SLACK_MS);
      // Age is measured from the reading's own hour, not from the last time NEA re-published it.
      out.stale = out.clockSuspect || (now - d.latest.timestamp) > STALE_MS;
      Api.REGIONS.forEach(function (name) {
        var v = d.latest.readings[name];
        var band = Haze.bandFor(v);
        out.regions.push({ name: name, value: v, band: band, trend: band ? Api.trendFor(d, name) : null });
      });
      out.regions.forEach(function (r) {
        if (r.band && (!out.worst || r.value > out.worst.value)) out.worst = r;
      });
    }
    // One effective selection for the map, the detail panel and the list.
    out.selected = state.selected || (out.worst && out.worst.name) || Api.REGIONS[0];
    return out;
  }

  // Everything the big sections depend on. If it hasn't changed, they are left untouched,
  // so focus and screen-reader live regions are not disturbed by the once-a-minute tick.
  function signature(v) {
    if (!v.hasData) return 'none|' + state.track;
    var d = state.data;
    return [state.track, v.selected, v.stale, d.latest.timestamp, d.latest.updated,
      JSON.stringify(d.latest.readings),
      d.earlier ? d.earlier.timestamp + ':' + JSON.stringify(d.earlier.readings) : ''].join('|');
  }

  function zoneClass(r, stale) {
    if (!r.band) return 'zone nodata';
    return 'zone ' + (stale ? 'stale' : 'band-' + r.band.id);
  }

  var ALERTS = {
    unavailable: 'Air quality data is unavailable.',
    clock: 'Your device clock looks wrong, so the data age cannot be checked. No advice is shown.',
    stale: 'The data may be out of date. No advice is shown.',
    failed: 'Could not refresh. Showing the last reading.',
    recovered: 'Readings updated.'
  };

  function renderStatus(v) {
    var s = $('#status');
    var kind, text, warn = true;
    if (!v.hasData) {
      if (state.loading) { kind = 'loading'; text = 'Loading latest readings…'; warn = false; }
      else { kind = 'unavailable'; text = 'Air quality data is unavailable right now. Please check haze.gov.sg.'; }
    } else {
      var when = 'Updated ' + ageText(v.age) + ' · reading for ' + hourText(state.data.latest.timestamp);
      if (v.clockSuspect) {
        kind = 'clock';
        text = 'Your device clock looks wrong, so we can’t tell how old this data is. Check your date and time, or see haze.gov.sg.';
      } else if (v.stale) {
        kind = 'stale';
        text = 'Data may be out of date. ' + when + '. Please check haze.gov.sg.';
      } else if (state.failed) {
        kind = 'failed';
        text = 'Couldn’t refresh just now; showing the last reading. ' + when + '.';
      } else {
        kind = 'ok'; text = when + '.'; warn = false;
      }
    }
    var cls = warn ? 'status warn' : 'status';
    if (s.className !== cls) s.className = cls;
    setText(s, text);
    // Announce only when the kind of status changes, never for the ticking "x min ago".
    if (kind !== lastKind) {
      var msg = ALERTS[kind] || (kind === 'ok' && lastKind && lastKind !== 'loading' ? ALERTS.recovered : '');
      if (msg) setText($('#alert'), msg);
      lastKind = kind;
    }
  }

  function updateAttribution() {
    var p = $('#attrib');
    if (!p) return;
    var span = $('.accessed', p);
    var ms = state.data && state.data.fetchedAt;
    if (typeof ms !== 'number') { if (span) span.remove(); return; }
    var t = ' Data accessed ' + Api.sgtDate(ms) + '.';
    if (!span) { span = el('span', 'accessed', t); p.appendChild(span); } else { setText(span, t); }
  }

  function renderSummary(v) {
    var box = $('#summary');
    box.textContent = '';
    box.className = 'summary';
    if (!v.hasData) { box.hidden = true; return; }
    box.hidden = false;
    if (v.stale || !v.worst) {
      box.classList.add('nodata');
      box.appendChild(el('p', 'big', v.stale ? 'No current verdict' : 'Unavailable'));
      var l = el('p', 'sub');
      l.appendChild(document.createTextNode('Latest figures can’t be relied on for advice. '));
      var a = el('a', null, 'Check haze.gov.sg');
      a.href = HAZE_URL; a.rel = 'noopener';
      l.appendChild(a);
      box.appendChild(l);
      return;
    }
    var worst = v.worst.band;
    box.classList.add('band-' + worst.id);
    var same = v.regions.every(function (r) { return r.band && r.band.id === worst.id; });
    box.appendChild(el('p', 'big', same
      ? 'Air is ' + worst.name + ' across Singapore'
      : 'Highest: ' + cap(v.worst.name) + ' — ' + worst.name));
    box.appendChild(el('p', 'sub', Haze.adviceFor(state.track, worst.id)));
  }

  function renderMap(v) {
    v.regions.forEach(function (r) {
      var g = $('.zone[data-region="' + r.name + '"]');
      var selected = v.selected === r.name;
      g.setAttribute('class', zoneClass(r, v.stale) + (selected ? ' selected' : ''));
      $('.zn', g).textContent = cap(r.name);
      $('.zv', g).textContent = r.value === null ? 'n/a' : String(r.value);
      var label = cap(r.name) + ': ' + (r.value === null ? 'no data'
        : r.value + ' micrograms per cubic metre' + (v.stale ? ', out of date' : ', ' + r.band.name));
      g.setAttribute('aria-label', label);
      g.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
  }

  function renderDetail(v) {
    var box = $('#detail');
    box.textContent = '';
    if (!v.hasData) { box.hidden = true; return; }
    box.hidden = false;
    var r = v.regions.filter(function (x) { return x.name === v.selected; })[0];
    if (!r) { box.hidden = true; return; }

    box.appendChild(el('h2', null, cap(r.name) + (r.band && !v.stale ? ' — ' + r.band.name : '')));
    var meta = r.value === null ? 'No reading for this region.'
      : r.value + ' µg/m³ (1-hour PM2.5)';
    if (r.trend && !v.stale) {
      meta += ' · ' + TREND[r.trend].icon + ' ' + TREND[r.trend].text + ' vs ~3 hours ago';
    }
    box.appendChild(el('p', 'meta', meta));

    if (v.stale || !r.band) {
      var p = el('p', 'advice');
      p.appendChild(document.createTextNode(v.stale
        ? 'This reading can’t be relied on for advice. ' : 'No advice available. '));
      var a = el('a', null, 'Check haze.gov.sg');
      a.href = HAZE_URL; a.rel = 'noopener';
      p.appendChild(a);
      box.appendChild(p);
      return;
    }

    box.appendChild(el('p', 'advice', Haze.adviceFor(state.track, r.band.id)));
    var ul = el('ul', 'acts');
    Haze.ACTIVITIES.forEach(function (act) {
      var st = Haze.statusFor(state.track, r.band.id, act);
      var lab = Haze.STATUS_LABEL[st];
      var li = el('li');
      li.appendChild(el('span', null, act.label));
      li.appendChild(el('span', 'chip ' + st, lab.icon + ' ' + lab.text));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  // List rows are created once and updated in place, so a focused button survives updates.
  var rowEls = {};
  function ensureRow(name) {
    if (rowEls[name]) return rowEls[name];
    var li = el('li');
    var btn = el('button');
    btn.type = 'button';
    btn.setAttribute('data-region', name);
    var row = { li: li, btn: btn, nm: el('span', 'nm', cap(name)), val: el('span', 'val'), sub: el('span', 'sub'), tr: el('span', 'tr') };
    btn.appendChild(row.nm); btn.appendChild(row.val); btn.appendChild(row.sub); btn.appendChild(row.tr);
    btn.addEventListener('click', function () { select(name); });
    li.appendChild(btn);
    rowEls[name] = row;
    return row;
  }

  function renderList(v) {
    var ul = $('#list');
    var active = document.activeElement;
    var rows = v.regions.slice().sort(function (a, b) {
      return (b.value === null ? -1 : b.value) - (a.value === null ? -1 : a.value);
    });
    rows.forEach(function (r, i) {
      var row = ensureRow(r.name);
      var cls = !r.band ? 'nodata' : (v.stale ? 'stale' : 'band-' + r.band.id);
      if (row.btn.className !== cls) row.btn.className = cls;
      row.btn.setAttribute('aria-pressed', v.selected === r.name ? 'true' : 'false');
      setText(row.val, r.value === null ? 'n/a' : r.value + ' µg/m³');
      setText(row.sub, !r.band ? 'No data' : (v.stale ? 'Out of date' : r.band.name));
      setText(row.tr, (r.trend && !v.stale) ? TREND[r.trend].icon + ' ' + TREND[r.trend].text : '');
      if (ul.children[i] !== row.li) ul.insertBefore(row.li, ul.children[i] || null);
    });
    if (active && active !== document.activeElement && ul.contains(active)) active.focus();
  }

  function render() {
    var v = derive();
    renderStatus(v);
    updateAttribution();
    var sig = signature(v);
    if (sig === lastSig) return;
    lastSig = sig;
    renderSummary(v);
    renderMap(v);
    renderDetail(v);
    renderList(v);
  }

  function select(name) { state.selected = name; render(); }

  var lastAttempt = 0;
  var inFlight = null;

  function refresh() {
    if (inFlight) return inFlight;
    if (Date.now() - lastAttempt < MIN_GAP_MS) return Promise.resolve();
    lastAttempt = Date.now();
    state.loading = true;
    inFlight = Api.loadReadings()
      .then(function (data) { state.data = data; state.failed = false; saveCache(data); },
            function () { state.failed = true; })
      .catch(function () { state.failed = true; })
      .then(function () {
        // Always runs, so a throw above can never leave refreshing stuck.
        state.loading = false;
        inFlight = null;
        try { render(); } catch (e) { /* keep the timers alive */ }
      });
    return inFlight;
  }

  // Wiring
  var radios = document.querySelectorAll('input[name="track"]');
  Array.prototype.forEach.call(radios, function (r) {
    r.checked = r.value === state.track;
    r.addEventListener('change', function () {
      if (!r.checked) return;
      state.track = r.value; setPref('track', r.value); render();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('.zone'), function (g) {
    var name = g.getAttribute('data-region');
    g.addEventListener('click', function () { select(name); });
    g.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(name); }
    });
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });
  setInterval(refresh, REFRESH_MS);
  // Cheap once-a-minute tick: only the status text and the stale cutoff can change.
  setInterval(render, 60 * 1000);

  render();
  refresh();
})();
