const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readTitle } = require('../src/title');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'island-title-'));
const proj = path.join(root, 'projects', '-Users-x-app');
fs.mkdirSync(proj, { recursive: true });
const projects = path.join(root, 'projects');
const write = (name, text) => {
  const f = path.join(proj, name);
  fs.writeFileSync(f, text);
  return f;
};
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('the last ai-title in the transcript wins', async () => {
  const f = write('a.jsonl', '{"type":"user"}\n{"type":"ai-title","aiTitle":"First idea"}\n{"type":"x"}\n{"type":"ai-title","aiTitle":"Better name"}\n');
  assert.equal(await readTitle(f, projects), 'Better name');
});

test('escapes decode, and long titles are cut', async () => {
  const f = write('b.jsonl', `{"type":"ai-title","aiTitle":"Say \\"hi\\" \\u2014 ok ${'x'.repeat(200)}"}\n`);
  const t = await readTitle(f, projects);
  assert.ok(t.startsWith('Say "hi" — ok'));
  assert.equal(t.length, 80);
});

test('only the tail is read, so a huge transcript still finds a recent title', async () => {
  const f = write('c.jsonl', `${'{"type":"filler","pad":"' + 'z'.repeat(1000) + '"}\n'.repeat(1)}`.repeat(600) + '{"type":"ai-title","aiTitle":"Near the end"}\n');
  assert.ok(fs.statSync(f).size > 256 * 1024);
  assert.equal(await readTitle(f, projects), 'Near the end');
});

test('no title, a blank title, or a missing file give null', async () => {
  assert.equal(await readTitle(write('d.jsonl', '{"type":"user"}\n'), projects), null);
  assert.equal(await readTitle(write('e.jsonl', '{"aiTitle":"   "}\n'), projects), null);
  assert.equal(await readTitle(path.join(proj, 'nope.jsonl'), projects), null);
  assert.equal(await readTitle(undefined, projects), null);
});

test('files outside the projects folder, non-jsonl files and symlink escapes are never read', async () => {
  const outside = path.join(root, 'secret.jsonl');
  fs.writeFileSync(outside, '{"aiTitle":"leaked"}\n');
  assert.equal(await readTitle(outside, projects), null);
  assert.equal(await readTitle(write('f.txt', '{"aiTitle":"x"}'), projects), null);
  const link = path.join(proj, 'link.jsonl');
  fs.symlinkSync(outside, link);
  assert.equal(await readTitle(link, projects), null);
});
