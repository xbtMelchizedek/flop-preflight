import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

test('page: vendors free Arc empty-state with the MIT notice', () => {
  const html = read('index.html');
  assert.match(html, /arc\/empty-state\.css/);
  const css = read('arc/empty-state.css');
  assert.match(css, /Adapted from Arc's free empty-state/);
  assert.match(css, /MIT/);
  assert.match(read('arc/LICENSE'), /Elia Kuratli/);
  assert.match(read('app.js'), /class: "empty-state"/);
});

test('page: restrained scroll treatment has a reduced-motion fallback', () => {
  const html = read('index.html');
  const css = read('styles.css');
  const js = read('app.js');
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
  assert.match(html, /js-motion/);
  assert.match(html, /id="verdictSentinel"/);
  assert.match(html, /class="[^"]*\breveal\b/);
  assert.match(css, /position:\s*sticky/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /html\.js-motion \.reveal/);
  assert.match(css, /a:focus-visible/);
  const reduceBlock = css.split('@media (prefers-reduced-motion: reduce)')[1];
  assert.ok(reduceBlock, 'missing reduced-motion block');
  assert.match(reduceBlock, /transform:\s*none/);
  assert.match(reduceBlock, /transition:\s*none/);
  assert.match(js, /function setupMotion/);
  assert.match(js, /prefersReducedMotion/);
  assert.doesNotMatch(js, /preventDefault/);
  assert.doesNotMatch(js, /wheel|touchmove/);
  assert.doesNotMatch(css, /scroll-snap|scroll-behavior:\s*smooth/);
});

test('page: content stays visible if the motion script never runs', () => {
  const css = read('styles.css');
  // Hidden state is gated on html.js-motion, which is only added by a script.
  assert.match(css, /html\.js-motion \.reveal\s*\{[^}]*opacity:\s*0/s);
  assert.doesNotMatch(css, /(?<!html\.js-motion )\.reveal\s*\{[^}]*opacity:\s*0/s);
});

test('page: refreshing the verdict keeps reveal and sticky classes', () => {
  const js = read('app.js');
  assert.match(js, /function keptVerdictClasses/);
  assert.doesNotMatch(js, /className = `verdict \$\{tone\}`/);
  assert.doesNotMatch(js, /className = "verdict unknown"/);
});
