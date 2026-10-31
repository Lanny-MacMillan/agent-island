const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Every source file must at least parse, so a typo in code only the Electron app runs (the
// renderer, tray, main process) still fails CI.
const roots = ['src', 'scripts'];
for (const dir of roots) {
  for (const file of fs.readdirSync(path.join(__dirname, '..', dir)).filter((f) => f.endsWith('.js'))) {
    test(`${dir}/${file} parses`, () => {
      const code = fs.readFileSync(path.join(__dirname, '..', dir, file), 'utf8').replace(/^#!.*\n/, '');
      assert.doesNotThrow(() => new vm.Script(`(function(){${code}\n})`, { filename: file }));
    });
  }
}

test('index.html loads slots.js before the renderer uses it', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.ok(html.indexOf('slots.js') > -1);
  assert.ok(html.indexOf('slots.js') < html.indexOf('renderer.js'));
});

test('every page script exists', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', src)), `missing ${src}`);
  }
});

test('the art pack and its license stay out of git', () => {
  const ignore = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8');
  assert.match(ignore, /^assets\/$/m);
});
