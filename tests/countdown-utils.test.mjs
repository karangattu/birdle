import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

import {
  CRITICAL_COUNTDOWN_SECONDS,
  URGENT_COUNTDOWN_SECONDS,
  getCountdownTickTone,
  getCountdownUrgency,
  shouldTriggerTimeUpTone,
  shouldTriggerUrgentTick,
} from '../js/countdown-utils.js';

test('getCountdownUrgency classifies normal, urgent, and critical windows', () => {
  assert.equal(URGENT_COUNTDOWN_SECONDS, 10);
  assert.equal(CRITICAL_COUNTDOWN_SECONDS, 3);

  assert.equal(getCountdownUrgency(60), 'none');
  assert.equal(getCountdownUrgency(11), 'none');
  assert.equal(getCountdownUrgency(10), 'urgent');
  assert.equal(getCountdownUrgency(4), 'urgent');
  assert.equal(getCountdownUrgency(3), 'critical');
  assert.equal(getCountdownUrgency(1), 'critical');
  assert.equal(getCountdownUrgency(0), 'none');
  assert.equal(getCountdownUrgency(-1), 'none');
  assert.equal(getCountdownUrgency(Number.NaN), 'none');
});

test('shouldTriggerUrgentTick fires once per second inside the final 10 seconds', () => {
  assert.equal(shouldTriggerUrgentTick(11, 10), true);
  assert.equal(shouldTriggerUrgentTick(10, 9), true);
  assert.equal(shouldTriggerUrgentTick(4, 3), true);
  assert.equal(shouldTriggerUrgentTick(2, 1), true);

  assert.equal(shouldTriggerUrgentTick(10, 10), false);
  assert.equal(shouldTriggerUrgentTick(12, 11), false);
  assert.equal(shouldTriggerUrgentTick(1, 0), false);
  assert.equal(shouldTriggerUrgentTick(0, 0), false);
});

test('shouldTriggerTimeUpTone fires only when transitioning from positive time to zero', () => {
  assert.equal(shouldTriggerTimeUpTone(1, 0), true);
  assert.equal(shouldTriggerTimeUpTone(0, 0), false);
  assert.equal(shouldTriggerTimeUpTone(2, 1), false);
});

test('getCountdownTickTone escalates frequency from 10s down to 1s and returns finish tone at 0s', () => {
  assert.equal(getCountdownTickTone(11), null);
  assert.equal(getCountdownTickTone(-1), null);

  const tone10 = getCountdownTickTone(10);
  const tone4 = getCountdownTickTone(4);
  const tone3 = getCountdownTickTone(3);
  const tone1 = getCountdownTickTone(1);
  const tone0 = getCountdownTickTone(0);

  assert.ok(tone10 && tone4 && tone3 && tone1 && tone0);
  assert.ok(tone4.freq > tone10.freq);
  assert.ok(tone3.freq > tone4.freq);
  assert.ok(tone1.freq > tone3.freq);
  assert.ok(tone3.volume >= tone10.volume);
  assert.ok(tone0.dur > tone1.dur);
});

test('index.html and sw.js include final countdown UI and utility module', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.ok(html.includes('id="final-countdown"'));
  assert.ok(html.includes('id="final-countdown-num"'));

  const sw = fs.readFileSync('sw.js', 'utf8');
  assert.ok(sw.includes('./js/countdown-utils.js'));
});
