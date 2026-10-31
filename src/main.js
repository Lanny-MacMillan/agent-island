const { app, BrowserWindow, screen, globalShortcut, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { startBridge } = require('./bridge');
const { loadScene, listScenes } = require('./scene');
const { characterParts, artBase } = require('./assets');
const { createTray } = require('./tray');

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

function restoreSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    if (sceneNames.indexOf(saved.scene) >= 0) sceneIndex = sceneNames.indexOf(saved.scene);
    if (typeof saved.stationLabels === 'boolean') showLabels = saved.stationLabels;
  } catch {
    // First launch, or an unreadable settings file: keep the defaults.
  }
}

function rememberSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify({ scene: sceneNames[sceneIndex], stationLabels: showLabels }));
  } catch (err) {
    console.error(`[settings] could not save: ${err.message}`);
  }
}

// Share of the usable screen height the island occupies.
const DOCK_HEIGHT_RATIO = 0.18;

let mainWindow = null;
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

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const dockHeight = Math.round(workArea.height * DOCK_HEIGHT_RATIO);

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
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // The island is decorative: let every click fall through to the apps underneath.
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'index.html'));

  startBridge((evt) => {
    console.log(`[bridge] ${evt.event} ${evt.tool || ''} ${evt.id}`);
    win.webContents.send('agent:event', evt);
  });

  // Manual spawning for testing without a live agent.
  globalShortcut.register('CommandOrControl+Shift+=', () => win.webContents.send('npc:add'));
  globalShortcut.register('CommandOrControl+Shift+-', () => win.webContents.send('npc:remove'));
  globalShortcut.register('CommandOrControl+Shift+]', () => setScene((sceneIndex + 1) % sceneNames.length));
  globalShortcut.register('CommandOrControl+Shift+M', () => tray && tray.popUp());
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
    getSceneName: () => sceneNames[sceneIndex],
    getWindow: () => mainWindow,
  });
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
