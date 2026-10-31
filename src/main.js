const { app, BrowserWindow, screen, globalShortcut, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { startBridge } = require('./bridge');
const { loadScene, listScenes } = require('./scene');
const { characterParts, artBase } = require('./assets');
const { createTray } = require('./tray');
const { hooksInstalled, installHooks, removeHooks } = require('./hooks');

// Only scenes that load and validate are offered; a broken scene file is logged, not fatal.
const sceneNames = listScenes().filter((name) => {
  try {
    loadScene(name);
    return true;
  } catch (err) {
    console.error(`[scene] skipping: ${err.message}`);
    return false;
  }
});
let sceneIndex = Math.max(sceneNames.indexOf('office'), 0);

// The chosen scene is remembered between launches in the app's user-data folder.
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

// Off by default; the plates are an opt-in aid from the tray menu.
let showLabels = false;

// How big the island is, where it sits, and whether other windows can cover it. Sizes are zoom
// factors (1, 5/6, 2/3 keep every art pixel a whole number of screen pixels on a retina display).
const SIZES = { large: 1, medium: 5 / 6, small: 2 / 3 };
const layout = { size: 'large', onTop: true, display: null };

// Agents seen last run (session id + pid), restored on launch if their process is still alive.
let savedAgents = [];
let askedAboutHooks = false;

function restoreSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    if (sceneNames.indexOf(saved.scene) >= 0) sceneIndex = sceneNames.indexOf(saved.scene);
    if (typeof saved.stationLabels === 'boolean') showLabels = saved.stationLabels;
    if (saved.size in SIZES) layout.size = saved.size;
    if (typeof saved.onTop === 'boolean') layout.onTop = saved.onTop;
    if (Number.isInteger(saved.display)) layout.display = saved.display;
    if (Array.isArray(saved.agents)) savedAgents = saved.agents;
    if (typeof saved.askedAboutHooks === 'boolean') askedAboutHooks = saved.askedAboutHooks;
  } catch {
    // First launch, or an unreadable settings file: keep the defaults.
  }
}

function rememberSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify({ scene: sceneNames[sceneIndex], stationLabels: showLabels, ...layout, askedAboutHooks, agents: [...watched].map(([id, pid]) => ({ id, pid })) }));
  } catch (err) {
    console.error(`[settings] could not save: ${err.message}`);
  }
}

// The strip is the same height on every monitor: the scene art is drawn for this size, and a tall
// or very large display would otherwise stretch it.
const DOCK_HEIGHT = 170;

// The chosen monitor, or the primary one when none is chosen or it has been unplugged.
function targetDisplay() {
  return screen.getAllDisplays().find((d) => d.id === layout.display) || screen.getPrimaryDisplay();
}

let mainWindow = null;
// Collapsed: the island shrinks to a small "Show Island" pill instead of vanishing.
let collapsed = false;
const PILL = { width: 230, height: 34 };
// Agents whose process we can watch (session id -> pid): when it exits without a SessionEnd
// (terminal closed, process killed), the worker is removed.
const watched = new Map();
let tray = null;

// Used by both the menu-bar menu and the keyboard shortcut.
function setScene(index) {
  sceneIndex = index;
  rememberSettings();
  mainWindow.webContents.send('scene:set', loadScene(sceneNames[sceneIndex]));
  if (tray) tray.rebuild();
}

function setLabels(on) {
  showLabels = on;
  rememberSettings();
  mainWindow.webContents.send('labels:set', showLabels);
  if (tray) tray.rebuild();
}

// The strip always spans the screen; smaller sizes shrink it (zoom) so it is shorter and holds more art.
function applyLayout() {
  if (!mainWindow) return;
  const { workArea } = targetDisplay();
  if (collapsed) {
    mainWindow.webContents.setZoomFactor(1);
    mainWindow.setBounds({
      x: workArea.x + workArea.width - PILL.width - 12,
      y: workArea.y + workArea.height - PILL.height - 8,
      width: PILL.width,
      height: PILL.height,
    });
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    return;
  }
  const zoom = SIZES[layout.size];
  const width = workArea.width;
  const height = Math.round(DOCK_HEIGHT * zoom);
  mainWindow.webContents.setZoomFactor(zoom);
  mainWindow.setBounds({ x: workArea.x, y: workArea.y + workArea.height - height, width, height });
  // Behind-windows mode: ordinary stacking, so any app window you click covers the island.
  if (layout.onTop) mainWindow.setAlwaysOnTop(true, 'screen-saver');
  else mainWindow.setAlwaysOnTop(false);
}

function setCollapsed(on) {
  collapsed = on;
  // Tell the page first so it swaps views before the window changes size.
  mainWindow.webContents.send('island:collapsed', on);
  applyLayout();
  if (tray) tray.rebuild();
}

function setLayout(patch) {
  Object.assign(layout, patch);
  rememberSettings();
  applyLayout();
  if (tray) tray.rebuild();
}

function reapDeadAgents() {
  for (const [id, pid] of watched) {
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err.code === 'EPERM') continue; // alive, just not ours to signal
      watched.delete(id);
      rememberSettings();
      console.log(`[bridge] process ${pid} gone, removing ${id}`);
      mainWindow.webContents.send('agent:event', { id, event: 'SessionEnd', tool: null });
    }
  }
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};

// Bring back agents from the last run that are still open, resting until they next act.
function restoreAgents(win) {
  for (const { id, pid } of savedAgents) {
    if (typeof id !== 'string' || !Number.isInteger(pid) || !isAlive(pid)) continue;
    watched.set(id, pid);
    win.webContents.send('agent:event', { id, event: 'Stop', tool: null });
  }
  savedAgents = [];
  rememberSettings();
}

function connectClaude() {
  try {
    installHooks();
    dialog.showMessageBox({
      type: 'info',
      message: 'Connected to Claude Code',
      detail: 'Agents appear once they next act. Sessions that were already open may need a restart to pick up the new hooks.',
    });
  } catch (err) {
    dialog.showErrorBox('Could not update Claude Code settings', err.message);
  }
  if (tray) tray.rebuild();
}

function disconnectClaude() {
  try {
    removeHooks();
  } catch (err) {
    dialog.showErrorBox('Could not update Claude Code settings', err.message);
  }
  if (tray) tray.rebuild();
}

// First launch: offer to add the hooks instead of asking the user to edit a config file.
function offerConnect() {
  if (askedAboutHooks || hooksInstalled()) return;
  dialog
    .showMessageBox({
      type: 'question',
      message: 'Connect Agent Island to Claude Code?',
      detail: 'This adds six small hooks to ~/.claude/settings.json so your agents show up here. Your settings are backed up first, and you can remove the hooks any time from the menu.',
      buttons: ['Connect', 'Not Now', "Don't Ask Again"],
      defaultId: 0,
      cancelId: 1,
    })
    .then(({ response }) => {
      if (response === 0) connectClaude();
      if (response !== 1) {
        askedAboutHooks = true;
        rememberSettings();
      }
    });
}

function createWindow() {
  const { workArea } = targetDisplay();
  const dockHeight = DOCK_HEIGHT;

  const win = new BrowserWindow({
    x: workArea.x,
    y: workArea.y + workArea.height - dockHeight,
    width: workArea.width,
    height: dockHeight,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow = win;
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // The island is decorative: let every click fall through to the apps underneath.
  win.setIgnoreMouseEvents(true, { forward: true });
  // Zoom is reset by a page load, so apply the saved layout once the page is up.
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('island:collapsed', collapsed);
    applyLayout();
    if (savedAgents.length) restoreAgents(win);
  });
  setInterval(reapDeadAgents, 5000);
  // Follow monitors being plugged in, unplugged or rearranged.
  const onDisplaysChanged = () => {
    applyLayout();
    if (tray) tray.rebuild();
  };
  for (const evt of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(evt, onDisplaysChanged);
  win.loadFile(path.join(__dirname, 'index.html'));

  startBridge((evt) => {
    console.log(`[bridge] ${evt.event} ${evt.tool || ''} ${evt.id}`);
    if (evt.event === 'SessionEnd') {
      if (watched.delete(evt.id)) rememberSettings();
    } else if (evt.pid && watched.get(evt.id) !== evt.pid) {
      watched.set(evt.id, evt.pid);
      rememberSettings();
    }
    win.webContents.send('agent:event', evt);
  }, Number(process.env.AGENT_ISLAND_PORT) || undefined); // the override lets tests run beside a real island

  // Manual spawning for testing without a live agent.
  globalShortcut.register('CommandOrControl+Shift+=', () => win.webContents.send('npc:add'));
  globalShortcut.register('CommandOrControl+Shift+-', () => win.webContents.send('npc:remove'));
  globalShortcut.register('CommandOrControl+Shift+]', () => setScene((sceneIndex + 1) % sceneNames.length));
  globalShortcut.register('CommandOrControl+Shift+M', () => tray && tray.popUp());
  // The way back when the island is hidden and the menu-bar icon is off-screen.
  globalShortcut.register('CommandOrControl+Shift+H', () => setCollapsed(!collapsed));
  globalShortcut.register('CommandOrControl+Shift+Q', () => app.quit());
}

app.whenReady().then(() => {
  restoreSettings();
  ipcMain.handle('scene:current', () => loadScene(sceneNames[sceneIndex]));
  ipcMain.handle('assets:character-parts', () => characterParts());
  ipcMain.handle('labels:current', () => showLabels);
  ipcMain.on('window:clickable', (_e, on) => {
    if (mainWindow) mainWindow.setIgnoreMouseEvents(!on, { forward: true });
  });
  ipcMain.on('island:show', () => setCollapsed(false));
  ipcMain.on('menu:open', () => tray && tray.popUp());
  ipcMain.handle('assets:art-base', () => artBase());
  // Menu-bar app: no Dock icon, the tray menu is the way to change scene or quit.
  if (process.platform === 'darwin') app.dock.hide();
  createWindow();
  tray = createTray({
    sceneNames,
    getSceneIndex: () => sceneIndex,
    setScene,
    getLabels: () => showLabels,
    setLabels,
    hooksInstalled,
    connectClaude,
    disconnectClaude,
    isCollapsed: () => collapsed,
    setCollapsed,
    getLayout: () => layout,
    setLayout,
    getSceneName: () => sceneNames[sceneIndex],
    getWindow: () => mainWindow,
  });
  offerConnect();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
