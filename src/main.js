// Hook mode (`--hook <kind>`, used by Windows hooks) forwards one event and exits; it must not start the app.
if (require('./hook-runner').maybeRunHook(process.argv)) return;

const { app, BrowserWindow, Notification, screen, globalShortcut, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { startBridge } = require('./bridge');
const { loadScene, listScenes } = require('./scene');
const { characterParts, artBase } = require('./assets');
const { createTray } = require('./tray');
const { hooksInstalled, installHooks, removeHooks, codex, gemini } = require('./hooks');
const { createAgentWatch } = require('./agents');
const { DOCK_HEIGHT, pickDisplay, dockLayout } = require('./layout');
const { parseSettings, serializeSettings } = require('./settings');
const { registerAll } = require('./shortcuts');
const { alive, whenAlive } = require('./alive');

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

let showLabels = false; // off by default; the plates are an opt-in aid from the tray menu

// How big the island is, where it sits, and whether other windows can cover it.
const layout = { size: 'large', onTop: true, fade: false, names: true, notify: true, display: null };

// Agents seen last run (session id + pid), restored on launch if their process is still alive.
let savedAgents = [];
let askedAboutHooks = false;

function restoreSettings() {
  let text = '';
  try {
    text = fs.readFileSync(settingsFile(), 'utf8');
  } catch {
    // First launch: keep the defaults.
  }
  const saved = parseSettings(text, { sceneNames });
  if (saved.scene) sceneIndex = sceneNames.indexOf(saved.scene);
  showLabels = saved.stationLabels;
  Object.assign(layout, { size: saved.size, onTop: saved.onTop, fade: saved.fade, names: saved.names, notify: saved.notify, display: saved.display });
  savedAgents = saved.agents;
  askedAboutHooks = saved.askedAboutHooks;
}

function rememberSettings() {
  try {
    fs.writeFileSync(
      settingsFile(),
      serializeSettings({ scene: sceneNames[sceneIndex], stationLabels: showLabels, ...layout, askedAboutHooks, agents: agentWatch.entries() })
    );
  } catch (err) {
    console.error(`[settings] could not save: ${err.message}`);
  }
}

// The chosen monitor, or the primary one when none is chosen or it has been unplugged.
const targetDisplay = () => pickDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), layout.display);

let mainWindow = null;
// Sends to the page unless the window is already gone.
const send = (channel, ...args) => alive(mainWindow) && mainWindow.webContents.send(channel, ...args);
// Collapsed: the island shrinks to a small "Show Island" pill instead of vanishing.
let collapsed = false;
// Agents whose process we can watch: when it exits without a SessionEnd (terminal closed, process
// killed), the worker is removed.
const agentWatch = createAgentWatch();
let tray = null;
let shortcutsFailed = []; // shortcuts another app or macOS already owns

// Used by both the menu-bar menu and the keyboard shortcut.
function setScene(index) {
  sceneIndex = index;
  rememberSettings();
  send('scene:set', loadScene(sceneNames[sceneIndex]));
  if (tray) tray.rebuild();
}

function setLabels(on) {
  showLabels = on;
  rememberSettings();
  send('labels:set', showLabels);
  if (tray) tray.rebuild();
}

function applyLayout() {
  if (!alive(mainWindow)) return;
  const { zoom, bounds, alwaysOnTop } = dockLayout(targetDisplay().workArea, { ...layout, collapsed });
  mainWindow.webContents.setZoomFactor(zoom);
  mainWindow.setBounds(bounds);
  if (alwaysOnTop) mainWindow.setAlwaysOnTop(true, 'screen-saver');
  else mainWindow.setAlwaysOnTop(false);
}

// One alert per agent per half minute, so a chatty session cannot spam the notification center.
const lastAlert = new Map();
function alertIfWaiting(evt) {
  if (evt.event !== 'Notification' || !layout.notify || !Notification.isSupported()) return;
  const now = Date.now();
  if (now - (lastAlert.get(evt.id) || 0) < 30000) return;
  lastAlert.set(evt.id, now);
  new Notification({ title: 'An agent needs you', body: evt.label ? `Waiting: ${evt.label}` : 'An agent is waiting for your input' }).show();
}

function setCollapsed(on) {
  collapsed = on;
  // Tell the page first so it swaps views before the window changes size.
  send('island:collapsed', on);
  applyLayout();
  if (tray) tray.rebuild();
}

function setLayout(patch) {
  Object.assign(layout, patch);
  send('names:set', layout.names);
  send('size:set', layout.size);
  rememberSettings();
  applyLayout();
  if (tray) tray.rebuild();
}

function reapDeadAgents() {
  if (!alive(mainWindow)) return;
  const gone = agentWatch.reap();
  if (!gone.length) return;
  rememberSettings();
  for (const { id, pid } of gone) {
    console.log(`[bridge] process ${pid} gone, removing ${id}`);
    send('agent:event', { id, event: 'SessionEnd', tool: null });
  }
}

// Bring back agents from the last run that are still open, resting until they next act.
function restoreAgents(win) {
  for (const id of agentWatch.restore(savedAgents)) {
    win.webContents.send('agent:event', { id, event: 'Stop', tool: null, label: agentWatch.labelOf(id), kind: agentWatch.kindOf(id) });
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

function connectCodex() {
  try {
    codex.installHooks();
    dialog.showMessageBox({
      type: 'info',
      message: 'Connected to Codex',
      detail: 'Experimental: not yet run against a live Codex session. Codex only runs hooks you have reviewed: in Codex, type /hooks and trust the Agent Island hooks, then restart any open session.',
    });
  } catch (err) {
    dialog.showErrorBox('Could not update Codex hooks', err.message);
  }
  if (tray) tray.rebuild();
}

function disconnectCodex() {
  try {
    codex.removeHooks();
  } catch (err) {
    dialog.showErrorBox('Could not update Codex hooks', err.message);
  }
  if (tray) tray.rebuild();
}

function connectGemini() {
  try {
    gemini.installHooks();
    dialog.showMessageBox({
      type: 'info',
      message: 'Connected to Gemini CLI',
      detail: 'Experimental: not yet run against a live Gemini CLI session. Restart any open Gemini session. If workers do not appear, type /hooks in Gemini to check the hooks are enabled.',
    });
  } catch (err) {
    dialog.showErrorBox('Could not update Gemini CLI settings', err.message);
  }
  if (tray) tray.rebuild();
}

function disconnectGemini() {
  try {
    gemini.removeHooks();
  } catch (err) {
    dialog.showErrorBox('Could not update Gemini CLI settings', err.message);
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
    win.webContents.send('names:set', layout.names);
    win.webContents.send('size:set', layout.size);
    applyLayout();
    if (savedAgents.length) restoreAgents(win);
  });
  const reapTimer = setInterval(reapDeadAgents, 5000);
  // The window ignores the mouse, so poll the cursor: over the island it fades out to show what is under it.
  let peeking = false;
  const peekTimer = setInterval(whenAlive(win, () => {
    const b = win.getBounds();
    const p = screen.getCursorScreenPoint();
    const over = layout.fade && !collapsed && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (over !== peeking) {
      peeking = over;
      win.webContents.send('island:peek', over);
    }
  }), 120);
  win.on('closed', () => {
    clearInterval(reapTimer);
    clearInterval(peekTimer);
  });
  // Follow monitors being plugged in, unplugged or rearranged.
  const onDisplaysChanged = () => {
    applyLayout();
    if (tray) tray.rebuild();
  };
  for (const evt of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(evt, onDisplaysChanged);
  win.loadFile(path.join(__dirname, 'index.html'));

  startBridge((evt) => {
    console.log(`[bridge] ${evt.event} ${evt.tool || ''} ${evt.id}`);
    if (agentWatch.note(evt)) rememberSettings();
    evt.kind = agentWatch.kindOf(evt.id);
    evt.label = agentWatch.labelOf(evt.id); // session title, else the folder the session started in (not wherever it is now)
    alertIfWaiting(evt);
    send('agent:event', evt);
  }, Number(process.env.AGENT_ISLAND_PORT) || undefined); // the override lets tests run beside a real island

  // Manual spawning for testing without a live agent.
  shortcutsFailed = registerAll((accel, fn) => globalShortcut.register(accel, fn), {
    add: () => send('npc:add'),
    remove: () => send('npc:remove'),
    scene: () => setScene((sceneIndex + 1) % sceneNames.length),
    menu: () => tray && tray.popUp(),
    // The way back when the island is hidden and the menu-bar icon is off-screen.
    collapse: () => setCollapsed(!collapsed),
    quit: () => app.quit(),
  });
  if (shortcutsFailed.length) console.error(`[shortcuts] not available: ${shortcutsFailed.join(' ')}`);
}

app.whenReady().then(() => {
  restoreSettings();
  ipcMain.handle('scene:current', () => loadScene(sceneNames[sceneIndex]));
  ipcMain.handle('assets:character-parts', () => characterParts());
  ipcMain.handle('labels:current', () => showLabels);
  ipcMain.on('window:clickable', (_e, on) => {
    if (alive(mainWindow)) mainWindow.setIgnoreMouseEvents(!on, { forward: true });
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
    codexInstalled: codex.hooksInstalled,
    connectCodex,
    disconnectCodex,
    geminiInstalled: gemini.hooksInstalled,
    connectGemini,
    disconnectGemini,
    isCollapsed: () => collapsed,
    setCollapsed,
    getLayout: () => layout,
    setLayout,
    getSceneName: () => sceneNames[sceneIndex],
    getShortcutsFailed: () => shortcutsFailed,
    loginItem: {
      // Only meaningful for the installed app: in development it would register the bare Electron binary.
      available: app.isPackaged,
      get: () => app.getLoginItemSettings().openAtLogin,
      set: (on) => app.setLoginItemSettings({ openAtLogin: on }),
    },
    getWindow: () => mainWindow,
  });
  offerConnect();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
