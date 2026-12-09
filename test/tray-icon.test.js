// The tray picks its icon per platform: macOS keeps the one-color template image, Linux and Windows get a
// real colored PNG that exists on disk. (The macOS call order is pinned separately in mac-pins.test.js.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const Module = require('module');
const path = require('path');

const calls = [];
const electronStub = {
  Tray: class { setToolTip() {} setContextMenu() {} on() {} },
  Menu: { buildFromTemplate: (t) => t },
  nativeImage: { createFromPath: (p) => ({ setTemplateImage: (v) => calls.push(['setTemplateImage', v]), path: p, __p: calls.push(['createFromPath', p]) }) },
  dialog: {}, shell: {}, app: { quit() {} }, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({ id: 1 }) },
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? electronStub : realLoad.call(this, request, ...rest);
};
const tray = require('../src/tray');
Module._load = realLoad;

const options = {
  sceneNames: [], getSceneIndex() {}, setScene() {}, getLabels() {}, setLabels() {}, getSceneName() {}, getLayout: () => ({}), setLayout() {},
  isCollapsed() {}, setCollapsed() {}, hooksInstalled() {}, connectClaude() {}, disconnectClaude() {}, codexInstalled() {}, connectCodex() {},
  disconnectCodex() {}, geminiInstalled() {}, connectGemini() {}, disconnectGemini() {}, getWindow() {}, getShortcutsFailed: () => [], loginItem: () => ({}),
};
const icons = path.join(__dirname, '..', 'src', 'icons');

test('the colored tray icons exist, with a @2x beside each', () => {
  for (const f of ['tray.png', 'tray@2x.png', 'trayTemplate.png', 'trayTemplate@2x.png']) assert.ok(fs.existsSync(path.join(icons, f)), f);
});

test('on Linux and Windows the tray loads the colored icon and does not mark it as a template', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    for (const os of ['linux', 'win32']) {
      Object.defineProperty(process, 'platform', { value: os });
      calls.length = 0;
      tray.createTray(options);
      assert.deepEqual(calls, [['createFromPath', path.join(icons, 'tray.png')]], os);
    }
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
});

test('on macOS the tray still loads the template icon and marks it as one', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    calls.length = 0;
    tray.createTray(options);
    assert.deepEqual(calls, [['createFromPath', tray.ICON], ['setTemplateImage', true]]);
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
});
