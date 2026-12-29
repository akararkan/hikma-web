import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFor, clampFeedColumn, chatPanes, BREAKPOINTS_PX, FEED_COLUMN } from './layout.js';

test('shell changes exactly at 600, 900, 1200 and 1536', () => {
  const at = (w: number) => layoutFor(w).shell;
  assert.equal(at(320), 'phone'); assert.equal(at(599), 'phone');
  assert.equal(at(600), 'tablet'); assert.equal(at(899), 'tablet');
  assert.equal(at(900), 'compact-desktop'); assert.equal(at(1199), 'compact-desktop');
  assert.equal(at(1200), 'desktop'); assert.equal(at(1535), 'desktop');
  assert.equal(at(1536), 'wide'); assert.equal(at(3840), 'wide');
});
test('navigation: bottom tabs on a phone, icon rail on tablet and compact desktop, full labels from 1200', () => {
  assert.equal(layoutFor(390).nav, 'bottom-tabs');
  assert.equal(layoutFor(700).nav, 'icon-rail');
  assert.equal(layoutFor(1000).nav, 'icon-rail');
  assert.equal(layoutFor(1300).nav, 'full');
  assert.equal(layoutFor(1800).nav, 'full');
});
test('right rail only from 1200', () => {
  assert.deepEqual([390, 700, 1000, 1199].map(w => layoutFor(w).rightRail), [false, false, false, false]);
  assert.deepEqual([1200, 1500, 2000].map(w => layoutFor(w).rightRail), [true, true, true]);
});
test('feed column is clamped to 38–44 rem and never follows the window', () => {
  assert.equal(layoutFor(1400).feedColumnRem, 40);
  assert.equal(layoutFor(3000).feedColumnRem, 40);
  assert.equal(clampFeedColumn(30), 38); assert.equal(clampFeedColumn(38), 38); assert.equal(clampFeedColumn(44), 44); assert.equal(clampFeedColumn(60), 44);
  assert.equal(clampFeedColumn(NaN), 40); assert.equal(clampFeedColumn(Infinity), 40);
  assert.equal(layoutFor(1400, 43).feedColumnRem, 43);
  assert.deepEqual(FEED_COLUMN, { min: 38, default: 40, max: 44 });
});
test('bad widths fall back to the phone shell', () => {
  assert.equal(layoutFor(NaN).shell, 'phone'); assert.equal(layoutFor(-5).shell, 'phone'); assert.equal(layoutFor(Infinity).shell, 'phone');
});
test('breakpoint numbers equal the generated CSS (in rem: 37.5, 56.25, 75, 96)', () => {
  assert.deepEqual(Object.values(BREAKPOINTS_PX).map(p => p / 16), [37.5, 56.25, 75, 96]);
});
test('chat: one pane on a phone, two panes from 600 up', () => {
  assert.equal(chatPanes(390), 1); assert.equal(chatPanes(599), 1); assert.equal(chatPanes(600), 2); assert.equal(chatPanes(1400), 2);
});
