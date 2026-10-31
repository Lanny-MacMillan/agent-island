// Dev tool: renders a scene offscreen with agents in a spread of states and saves a PNG.
// Usage: npx electron scripts/snapshot.js <outDir> [scene]
// One scene per run: opening a second window in the same process fails to load.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadScene } = require('../src/scene');
const { characterParts, artBase } = require('../src/assets');

const [outDir, requested = 'office'] = process.argv.slice(2);
const names = [requested];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One agent per interesting state, then everyone is placed straight onto their target.
const MIXED = [
  { id: 'a', event: 'PreToolUse', tool: 'Edit' },
  { id: 'b', event: 'PreToolUse', tool: 'Write' },
  { id: 'c', event: 'PreToolUse', tool: 'Read' },
  { id: 'd', event: 'PreToolUse', tool: 'Bash' },
  { id: 'e', event: 'PreToolUse', tool: 'WebSearch' },
  { id: 'f', event: 'PreToolUse', tool: 'Task' },
  { id: 'g', event: 'Stop' },
  { id: 'h', event: 'Stop' },
  { id: 'i', event: 'Notification' },
];
// `crowd` as the third argument puts seven agents on desk work, to check they don't stack.
const CROWD = Array.from({ length: 7 }, (_, i) => ({ id: `c${i}`, event: 'PreToolUse', tool: 'Edit' }));
const EVENTS = process.argv[4] === 'crowd' ? CROWD : MIXED;

async function snap(name) {
  const scene = loadScene(name);
  ipcMain.removeHandler('scene:current');
  ipcMain.handle('scene:current', () => scene);
  ipcMain.removeHandler('assets:character-parts');
  ipcMain.handle('assets:character-parts', () => characterParts());
  ipcMain.removeHandler('labels:current');
  ipcMain.handle('labels:current', () => false);
  ipcMain.removeHandler('assets:art-base');
  ipcMain.handle('assets:art-base', () => artBase());

  const win = new BrowserWindow({
    width: Number(process.env.SNAP_WIDTH) || 1512,
    height: 170,
    show: false,
    frame: false,
    useContentSize: true,
    backgroundColor: '#c8ccd4',
    webPreferences: { preload: path.join(__dirname, '../src/preload.js'), backgroundThrottling: false },
  });
  await win.loadFile(path.join(__dirname, '../src/index.html'));
  await sleep(600);
  await win.webContents.executeJavaScript(`
    npcs.length = 0;
    ${JSON.stringify(EVENTS)}.forEach(onAgentEvent);
    npcs.forEach((n) => { n.x = targetX(n); });
    const sleeper = npcs.find((n) => n.sessionId === 'h');
    if (sleeper) sleeper.restSince = 0; // long enough ago to be asleep
  `);
  await sleep(1500); // character layers load asynchronously
  const image = await win.webContents.capturePage();
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${name}.png`);
  fs.writeFileSync(file, image.toPNG());
  console.log(`wrote ${file}`);
  win.destroy();
}

app.whenReady().then(async () => {
  for (const name of names) await snap(name);
  app.quit();
});
