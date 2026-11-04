const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stage, sceneNeeds, wantedAccessory, DEFAULT_ACCESSORIES } = require('../scripts/stage-art');

const ROOT = path.join(__dirname, '..');
const touch = (dir, rel) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), 'x');
};

test('the staging script uses the same default accessories as the renderer', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'characters.js'), 'utf8');
  const match = source.match(/const ACCESSORY = (\/.*\/);/);
  assert.ok(match, 'ACCESSORY not found in characters.js');
  assert.equal(match[1], String(DEFAULT_ACCESSORIES));
});

test('sceneNeeds finds every image and accessory style named by the scenes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenes-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ furniture: [{ sprite: [{ img: 'x/one.png' }] }], background: { wallArt: { img: 'x/two.png' } }, accessoryStyles: ['09_Zombie'] }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ emotes: { img: 'x/one.png' } }));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
  assert.deepEqual(sceneNeeds(dir), { images: ['x/one.png', 'x/two.png'], styles: ['09_Zombie'] });
});

test('wantedAccessory keeps the defaults and the styles scenes ask for, nothing else', () => {
  assert.ok(wantedAccessory('Accessory_15_Glasses_01.png', []));
  assert.ok(wantedAccessory('Accessory_09_Zombie_01.png', ['09_Zombie']));
  assert.ok(!wantedAccessory('Accessory_09_Zombie_01.png', []));
  assert.ok(!wantedAccessory('Accessory_01_Ladybug_01.png', ['09_Zombie']));
});

test('stage copies only what is used and reports a missing image', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-'));
  const source = path.join(tmp, 'pack');
  const scenes = path.join(tmp, 'scenes');
  const target = path.join(tmp, 'out');
  const gen = '2_Characters/Character_Generator';
  for (const f of ['1_Interiors/used.png', '1_Interiors/unused.png', 'LICENSE.txt', 'READ_ME.txt',
    `${gen}/Bodies/16x16/b.png`, `${gen}/Bodies/48x48/b.png`, `${gen}/Eyes/16x16/e.png`,
    `${gen}/Outfits/16x16/o.png`, `${gen}/Hairstyles/16x16/h.png`,
    `${gen}/Accessories/16x16/Accessory_15_Glasses_01.png`, `${gen}/Accessories/16x16/Accessory_01_Ladybug_01.png`]) touch(source, f);
  fs.mkdirSync(scenes);
  fs.writeFileSync(path.join(scenes, 's.json'), JSON.stringify({ furniture: [{ sprite: { img: '1_Interiors/used.png' } }, { sprite: { img: '1_Interiors/gone.png' } }] }));

  const result = stage({ source, target, sceneDir: scenes });
  assert.deepEqual(result.missing, ['1_Interiors/gone.png']);
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : out.push(path.relative(target, path.join(d, e.name)).split(path.sep).join('/'));
  })(target);
  assert.deepEqual(out.sort(), [
    '1_Interiors/used.png', `${gen}/Accessories/16x16/Accessory_15_Glasses_01.png`, `${gen}/Bodies/16x16/b.png`,
    `${gen}/Eyes/16x16/e.png`, `${gen}/Hairstyles/16x16/h.png`, `${gen}/Outfits/16x16/o.png`,
  ]);
});

test('stage returns null and leaves nothing behind when the pack is absent', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-'));
  const target = path.join(tmp, 'out');
  fs.mkdirSync(target);
  assert.equal(stage({ source: path.join(tmp, 'none'), target }), null);
  assert.equal(fs.existsSync(target), false);
});

test('the build config only ships source, scenes and staged art, and signing is off by default', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const files = pkg.build.files.map((f) => (typeof f === 'string' ? f : `${f.from}->${f.to}`));
  assert.deepEqual(files, ['package.json', 'src/**/*', 'scenes->scenes', 'build-art->assets', '!**/.DS_Store']);
  assert.equal(pkg.build.mac.notarize, false);
  assert.match(pkg.scripts['dist:mac'], /--require-art/);
  assert.match(pkg.scripts['dist:mac'], /identity=-/);
  assert.match(pkg.scripts['dist:mac:signed'], /notarize=true/);
});

test('the signed build refuses to run without a certificate and notarization credentials', () => {
  const { problems } = require('../scripts/require-signing');
  const none = () => 'no identities';
  assert.equal(problems({}, none).length, 2);
  assert.equal(problems({ CSC_NAME: 'Name', APPLE_ID: 'a', APPLE_APP_SPECIFIC_PASSWORD: 'b', APPLE_TEAM_ID: 'c' }, none).length, 0);
  assert.equal(problems({ APPLE_API_KEY: 'k', APPLE_API_KEY_ID: 'i', APPLE_API_ISSUER: 's' }, () => '1) ABC "Developer ID Application: X (T)"').length, 0);
  assert.equal(problems({ APPLE_ID: 'a' }, () => '1) ABC "Developer ID Application: X (T)"').length, 1);
});

test('the art guard flags the pack, staged art and built apps but not our own files', () => {
  const { offenders } = require('../scripts/art-guard');
  assert.deepEqual(offenders([
    'assets/modern-interiors/LICENSE.txt', 'build-art/x.png', 'dist/Agent-Island-0.1.0-arm64.zip', 'tools/Character_Generator/a.png',
    'x/Agent Island.app/Contents/Info.plist', 'art.aseprite', 'scenes/office.json', 'docs/images/cover.png', 'build-resources/icon.icns', '',
  ]).sort(), [
    'art.aseprite', 'assets/modern-interiors/LICENSE.txt', 'build-art/x.png', 'dist/Agent-Island-0.1.0-arm64.zip',
    'tools/Character_Generator/a.png', 'x/Agent Island.app/Contents/Info.plist',
  ].sort());
  assert.deepEqual(offenders(['scenes/office.json', 'src/assets.js', 'build-resources/icon.icns', 'build-resources/icon.png', 'src/icons/tray.png']), []);
});

test('the art guard also flags Windows and Linux builds', () => {
  const { offenders } = require('../scripts/art-guard');
  const builds = [
    'Agent Island Setup 0.1.0.exe', 'out/Agent-Island-0.1.0.msi', 'Agent-Island-0.1.0-linux-x64.AppImage', 'Agent-Island-0.1.0-linux-x64.tar.gz',
    'x/agent-island_0.1.0_amd64.deb', 'dist/win-unpacked/resources/app.asar', 'linux-unpacked/agent-island',
  ];
  assert.deepEqual(offenders(builds).sort(), builds.slice().sort());
});
