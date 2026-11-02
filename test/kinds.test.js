const test = require('node:test');
const assert = require('node:assert/strict');
const { KINDS, DEFAULT, isKind, kindOf, showBadges } = require('../src/kinds');

test('the three agents have a letter badge and a color each, and Claude Code is the default', () => {
  assert.deepEqual(Object.keys(KINDS), ['claude', 'codex', 'gemini']);
  assert.deepEqual(Object.values(KINDS).map((k) => k.badge), ['C', 'X', 'G']);
  assert.equal(new Set(Object.values(KINDS).map((k) => k.color)).size, 3, 'colors differ');
  assert.equal(DEFAULT, 'claude');
});

test('only known kinds are kinds; inherited keys and odd values are not', () => {
  for (const ok of ['claude', 'codex', 'gemini']) assert.equal(isKind(ok), true);
  for (const bad of ['', 'Claude', 'cursor', 'constructor', '__proto__', 'toString', null, undefined, 7, {}, []]) assert.equal(isKind(bad), false, String(bad));
});

test('anything unknown becomes Claude Code', () => {
  assert.equal(kindOf('codex'), 'codex');
  for (const bad of [undefined, null, '', 'cursor', 'constructor', ['codex'], 3]) assert.equal(kindOf(bad), 'claude');
});

test('badges show only when two or more different kinds are on the island', () => {
  assert.equal(showBadges([]), false, 'empty island');
  assert.equal(showBadges(['claude']), false);
  assert.equal(showBadges(['claude', 'claude', 'claude']), false, 'many of one kind');
  assert.equal(showBadges(['codex', 'codex']), false, 'a Codex-only island needs no badge either');
  assert.equal(showBadges(['claude', 'codex']), true);
  assert.equal(showBadges(['gemini', 'codex', 'gemini']), true);
  assert.equal(showBadges(['claude', 'claude', 'gemini']), true);
});

test('workers with no kind (the placeholder, test workers) do not count as a second kind', () => {
  assert.equal(showBadges(['claude', undefined, null]), false);
  assert.equal(showBadges(['claude', 'cursor']), false);
  assert.equal(showBadges(new Set(['claude', 'codex'])), true, 'a Set works too');
});
