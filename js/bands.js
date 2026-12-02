/* NEA 1-hour PM2.5 bands and advice.
 * Source: https://www.haze.gov.sg/ (read 2 Dec 2026). Re-verify before changing.
 * Advice wording follows NEA; activity statuses are derived mechanically (see SPEC.md). */
(function (g) {
  'use strict';

  var BANDS = [
    { id: 1, name: 'Normal',    min: 0,   max: 55 },
    { id: 2, name: 'Elevated',  min: 56,  max: 150 },
    { id: 3, name: 'High',      min: 151, max: 250 },
    { id: 4, name: 'Very High', min: 251, max: Infinity }
  ];

  function bandFor(value) {
    if (typeof value !== 'number' || !isFinite(value) || value < 0) return null;
    for (var i = 0; i < BANDS.length; i++) {
      if (value <= BANDS[i].max) return BANDS[i];
    }
    return null;
  }

  var ADVICE = {
    general: {
      1: 'Continue with normal activities.',
      2: 'Reduce strenuous outdoor activities for the next hour.',
      3: 'Avoid strenuous outdoor activities for the next hour.',
      4: 'Minimise all outdoor activities for the next hour. You may wear a mask to reduce exposure.'
    },
    sensitive: {
      1: 'Continue with normal activities.',
      2: 'Avoid strenuous outdoor activities for the next hour.',
      3: 'Avoid all outdoor activities for the next hour. You may wear a mask to reduce exposure.',
      4: 'Avoid all outdoor activities for the next hour. You may wear a mask to reduce exposure.'
    }
  };

  var ACTIVITIES = [
    { id: 'walk',  label: 'Walking or commuting',          strenuous: false },
    { id: 'dine',  label: 'Outdoor dining',                strenuous: false },
    { id: 'run',   label: 'Jogging or cycling',            strenuous: true },
    { id: 'kids',  label: 'Kids’ outdoor play or PE', strenuous: true },
    { id: 'work',  label: 'Outdoor work',                  strenuous: true }
  ];

  // status by [track][strenuous ? 'hard' : 'light'][band id]
  var STATUS = {
    general: {
      hard:  { 1: 'ok', 2: 'care',  3: 'avoid', 4: 'avoid' },
      light: { 1: 'ok', 2: 'ok',    3: 'ok',    4: 'minimise' }   // NEA: "Minimise all outdoor activities"
    },
    sensitive: {
      hard:  { 1: 'ok', 2: 'avoid', 3: 'avoid', 4: 'avoid' },
      light: { 1: 'ok', 2: 'ok',    3: 'avoid', 4: 'avoid' }
    }
  };

  var STATUS_LABEL = {
    ok:    { text: 'OK',        icon: '✓' },
    care:  { text: 'Take care', icon: '!' },
    minimise: { text: 'Minimise', icon: '!' },
    avoid: { text: 'Avoid',     icon: '✕' }
  };

  function adviceFor(track, bandId) {
    return ADVICE[track][bandId];
  }

  function statusFor(track, bandId, activity) {
    return STATUS[track][activity.strenuous ? 'hard' : 'light'][bandId];
  }

  g.Haze = {
    BANDS: BANDS,
    bandFor: bandFor,
    adviceFor: adviceFor,
    ACTIVITIES: ACTIVITIES,
    statusFor: statusFor,
    STATUS_LABEL: STATUS_LABEL
  };
})(window);
