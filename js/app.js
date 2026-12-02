(function () {
  'use strict';

  var Haze = window.Haze, Api = window.HazeApi;
  var STALE_MS = 2 * 3600 * 1000;      // past this, no verdict is shown
  var REFRESH_MS = 5 * 60 * 1000;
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
      return d && d.latest && d.latest.readings ? d : null;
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

  // Derive everything the UI needs from state, so render() is a pure projection.
  function derive() {
    var now = Date.now();
    var d = state.data;
    var out = { stale: false, hasData: !!d, regions: [], worst: null, age: null };
    if (!d) return out;
    out.age = now - d.latest.updated;
    out.stale = out.age > STALE_MS;
    Api.REGIONS.forEach(function (name) {
      var v = d.latest.readings[name];
      var band = Haze.bandFor(v);
      out.regions.push({
        name: name, value: v, band: band,
        trend: band ? Api.trendFor(d, name) : null
      });
    });
    out.regions.forEach(function (r) {
      if (r.band && (!out.worst || r.value > out.worst.value)) out.worst = r;
    });
    return out;
  }

  function zoneClass(r, stale) {
    if (!r.band) return 'zone nodata';
    return 'zone ' + (stale ? 'stale' : 'band-' + r.band.id);
  }

  function renderStatus(v) {
    var s = $('#status');
    s.className = 'status';
    if (!v.hasData) {
      if (state.loading) { s.textContent = 'Loading latest readings…'; return; }
      s.className = 'status warn';
      s.textContent = 'Air quality data is unavailable right now. Please check haze.gov.sg.';
      return;
    }
    var when = 'Updated ' + ageText(v.age) + ' · reading for ' + hourText(state.data.latest.timestamp);
    if (v.stale) {
      s.className = 'status warn';
      s.textContent = 'Data may be out of date. ' + when + '. Please check haze.gov.sg.';
    } else if (state.failed) {
      s.className = 'status warn';
      s.textContent = 'Couldn’t refresh just now; showing the last reading. ' + when + '.';
    } else {
      s.textContent = when + '.';
    }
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
      l.appendChild(document.createTextNode('Latest figures are too old to advise on. '));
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
      var selected = state.selected === r.name;
      g.setAttribute('class', zoneClass(r, v.stale) + (selected ? ' selected' : ''));
      $('.zn', g).textContent = r.name === 'central' ? 'Central' : cap(r.name);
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
    var name = state.selected || (v.worst && v.worst.name) || Api.REGIONS[0];
    var r = v.regions.filter(function (x) { return x.name === name; })[0];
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
        ? 'This reading is too old to give advice. ' : 'No advice available. '));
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

  function renderList(v) {
    var ul = $('#list');
    ul.textContent = '';
    var rows = v.regions.slice().sort(function (a, b) {
      return (b.value === null ? -1 : b.value) - (a.value === null ? -1 : a.value);
    });
    rows.forEach(function (r) {
      var li = el('li');
      var btn = el('button');
      btn.type = 'button';
      btn.className = (!r.band) ? 'nodata' : (v.stale ? 'stale' : 'band-' + r.band.id);
      var chosen = (state.selected || (v.worst && v.worst.name)) === r.name;
      btn.setAttribute('aria-pressed', chosen ? 'true' : 'false');
      btn.appendChild(el('span', 'nm', cap(r.name)));
      btn.appendChild(el('span', 'val', r.value === null ? 'n/a' : r.value + ' µg/m³'));
      btn.appendChild(el('span', 'sub', !r.band ? 'No data' : (v.stale ? 'Out of date' : r.band.name)));
      var tr = (r.trend && !v.stale) ? TREND[r.trend].icon + ' ' + TREND[r.trend].text : '';
      btn.appendChild(el('span', 'tr', tr));
      btn.addEventListener('click', function () { select(r.name); });
      li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  function render() {
    var v = derive();
    renderStatus(v);
    renderSummary(v);
    renderMap(v);
    renderDetail(v);
    renderList(v);
  }

  function select(name) { state.selected = name; render(); }

  // The keyless API allows about 6 calls per 10 s, so never refresh more than once per 30 s.
  var MIN_GAP_MS = 30 * 1000;
  var lastAttempt = 0;
  var inFlight = null;

  function setAccessDate(ms) {
    var p = $('#attrib');
    if (!p) return;
    var old = $('.accessed', p);
    if (old) old.remove();
    var s = el('span', 'accessed', ' Data accessed ' + Api.sgtDate(ms) + '.');
    p.appendChild(s);
  }

  function refresh() {
    if (inFlight) return inFlight;
    if (Date.now() - lastAttempt < MIN_GAP_MS) return Promise.resolve();
    lastAttempt = Date.now();
    state.loading = true;
    inFlight = Api.loadReadings().then(function (data) {
      state.data = data; state.failed = false; saveCache(data);
      setAccessDate(data.fetchedAt);
    }, function () {
      state.failed = true;
    }).then(function () {
      state.loading = false; inFlight = null; render();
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
  setInterval(render, 60 * 1000);   // keep "x min ago" and the 2-hour cutoff current

  render();
  refresh();

  // Test hook so stale/error states can be exercised without waiting 2 hours.
  window.__haze = { state: state, render: render };
})();
