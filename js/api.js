/* Fetches PM2.5 readings straight from the open data.gov.sg API (no key, no backend).
 * Kept separate so a caching proxy could replace it later without touching the UI. */
(function (g) {
  'use strict';

  var ENDPOINT = 'https://api-open.data.gov.sg/v2/real-time/api/pm25';
  var REGIONS = ['north', 'west', 'central', 'east', 'south'];
  var HOUR = 3600 * 1000;

  // Singapore calendar date (YYYY-MM-DD) for a timestamp, independent of the device's timezone.
  function sgtDate(ms) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(ms));
  }

  function fetchDay(date) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 10000);
    return fetch(ENDPOINT + '?date=' + date, { signal: ctrl.signal, cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (body) {
        var items = body && body.data && body.data.items;
        if (!Array.isArray(items)) throw new Error('Unexpected response');
        return items;
      })
      .then(function (items) { clearTimeout(timer); return items; },
            function (err) { clearTimeout(timer); throw err; });
  }

  function normalise(item) {
    var r = item && item.readings && item.readings.pm25_one_hourly;
    if (!r || !item.timestamp || !item.updatedTimestamp) return null;
    var t = Date.parse(item.timestamp);
    var u = Date.parse(item.updatedTimestamp);
    if (isNaN(t) || isNaN(u)) return null;
    var readings = {};
    REGIONS.forEach(function (name) {       // look up by name: key order is not stable
      var v = r[name];
      readings[name] = (typeof v === 'number' && isFinite(v)) ? v : null;
    });
    return { timestamp: t, updated: u, readings: readings };
  }

  // One entry per hourly timestamp, keeping the most recently updated copy.
  function merge(rawLists) {
    var byHour = new Map();
    rawLists.forEach(function (list) {
      list.forEach(function (raw) {
        var it = normalise(raw);
        if (!it) return;
        var prev = byHour.get(it.timestamp);
        if (!prev || it.updated > prev.updated) byHour.set(it.timestamp, it);
      });
    });
    return Array.from(byHour.values()).sort(function (a, b) { return a.timestamp - b.timestamp; });
  }

  function loadReadings() {
    var now = Date.now();
    var raws = [];
    return fetchDay(sgtDate(now)).then(function (today) {
      raws.push(today);
      var items = merge(raws);
      var needYesterday = items.length === 0 ||
        items[0].timestamp > items[items.length - 1].timestamp - 3 * HOUR;
      if (!needYesterday) return items;
      // Early in the day the "3 hours ago" reading is on yesterday's date. Trend is optional.
      return fetchDay(sgtDate(now - 24 * HOUR)).then(function (yesterday) {
        raws.push(yesterday);
        return merge(raws);
      }, function () { return merge(raws); });
    }).then(function (items) {
      if (!items.length) throw new Error('No readings');
      var latest = items[items.length - 1];
      var target = latest.timestamp - 3 * HOUR;
      var earlier = null;
      items.forEach(function (it) {
        if (it.timestamp >= latest.timestamp) return;
        var d = Math.abs(it.timestamp - target);
        if (d <= HOUR && (earlier === null || d < Math.abs(earlier.timestamp - target))) earlier = it;
      });
      return { latest: latest, earlier: earlier, fetchedAt: now };
    });
  }

  // Our own heuristic (not NEA's): "steady" unless the change is both >= 5 and >= 15%.
  // While both readings are in the Normal band the bar is higher (>= 15), so small wobbles in
  // clean air (e.g. 2 to 8) are not called "Worsening".
  var NORMAL_MAX = 55;
  function trendFor(data, region) {
    if (!data || !data.earlier) return null;
    var now = data.latest.readings[region];
    var then = data.earlier.readings[region];
    if (now === null || then === null || now === undefined || then === undefined) return null;
    var diff = now - then;
    var threshold = Math.max(5, 0.15 * then);
    if (now <= NORMAL_MAX && then <= NORMAL_MAX) threshold = Math.max(threshold, 15);
    if (diff >= threshold) return 'worse';
    if (diff <= -threshold) return 'better';
    return 'steady';
  }

  g.HazeApi = { REGIONS: REGIONS, loadReadings: loadReadings, trendFor: trendFor, sgtDate: sgtDate };
})(window);
