const { Tray, Menu, nativeImage, dialog, shell, app, screen } = require('electron');
const path = require('path');
const { loadScene } = require('./scene');
const platform = require('./platform');

// macOS uses a one-color "template" image that it tints for light and dark menu bars; Windows and Linux
// get an ordinary colored icon (platform.trayIcon decides). The @2x file beside each is picked up
// automatically on high-density displays. ICON is the macOS file, kept as it always was.
const ICON = path.join(__dirname, 'icons', 'trayTemplate.png');
const CREDIT_URL = 'https://limezu.itch.io/moderninteriors';

function sceneTitle(name) {
  try {
    return loadScene(name).title || name;
  } catch {
    return name;
  }
}

function showAbout() {
  dialog
    .showMessageBox({
      type: 'info',
      title: 'About Agent Island',
      message: `Agent Island ${app.getVersion()}`,
      detail:
        'A pixel office docked to the bottom of your screen, with one worker per running agent.\n\n' +
        'Pixel art: Modern Interiors by LimeZu\nlimezu.itch.io/moderninteriors',
      buttons: ['OK', "Open LimeZu's page"],
      defaultId: 0,
    })
    .then(({ response }) => {
      if (response === 1) shell.openExternal(CREDIT_URL);
    });
}

function showGuide(sceneName) {
  const scene = loadScene(sceneName);
  const lines = Object.values(scene.labels || {}).map(([title, what]) => `${title}: ${what}`);
  dialog.showMessageBox({
    type: 'info',
    title: 'Station Guide',
    message: `${scene.title || sceneName}: where agents go`,
    detail: lines.length ? lines.join('\n') : 'This scene has no station labels.',
    buttons: ['OK'],
  });
}

// One radio item per connected monitor. Electron gives no friendly names on every platform, so
// each is described by its size and position (left of / right of the primary).
function displayItems(getLayout, setLayout) {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const chosen = displays.find((d) => d.id === getLayout().display) || primary;
  return displays
    .slice()
    .sort((a, b) => a.bounds.x - b.bounds.x)
    .map((d, i) => ({
      label: `${d.label || `Display ${i + 1}`} · ${d.size.width}×${d.size.height}${d.id === primary.id ? ' (main)' : ''}`,
      type: 'radio',
      checked: d.id === chosen.id,
      click: () => setLayout({ display: d.id }),
    }));
}

// The menu as plain data so it can be rebuilt whenever the scene or visibility changes.
function buildTemplate({ sceneNames, getSceneIndex, setScene, getLabels, setLabels, getSceneName, getLayout, setLayout, isCollapsed, setCollapsed, hooksInstalled, connectClaude, disconnectClaude, codexInstalled, connectCodex, disconnectCodex, geminiInstalled, connectGemini, disconnectGemini, getWindow, getShortcutsFailed, loginItem, rebuild }) {
  return [
    { label: 'Agent Island', enabled: false },
    { type: 'separator' },
    {
      label: 'Scene',
      submenu: sceneNames.map((name, i) => ({
        label: sceneTitle(name),
        type: 'radio',
        checked: i === getSceneIndex(),
        click: () => setScene(i),
      })),
    },
    {
      label: 'Size',
      submenu: [['large', 'Large'], ['medium', 'Medium'], ['small', 'Small']].map(([size, label]) => ({
        label,
        type: 'radio',
        checked: getLayout().size === size,
        click: () => setLayout({ size }),
      })),
    },
    { label: 'Display', submenu: displayItems(getLayout, setLayout) },
    {
      label: 'Stay on Top of Windows',
      type: 'checkbox',
      checked: getLayout().onTop,
      click: (item) => setLayout({ onTop: item.checked }),
    },
    {
      label: 'Fade on Hover',
      type: 'checkbox',
      checked: getLayout().fade,
      click: (item) => setLayout({ fade: item.checked }),
    },
    { label: 'Show Project Names', type: 'checkbox', checked: getLayout().names, click: (item) => setLayout({ names: item.checked }) },
    { label: 'Notify When an Agent Needs Me', type: 'checkbox', checked: getLayout().notify, click: (item) => setLayout({ notify: item.checked }) },
    { label: 'Show Station Labels', type: 'checkbox', checked: getLabels(), click: (item) => setLabels(item.checked) },
    { label: 'Station Guide…', click: () => showGuide(getSceneName()) },
    {
      label: (isCollapsed() ? 'Show Island' : 'Collapse Island') + '  (⇧⌘H)',
      click: () => setCollapsed(!isCollapsed()),
    },
    ...(loginItem && loginItem.available
      ? [{ label: 'Open at Login', type: 'checkbox', checked: loginItem.get(), click: (item) => loginItem.set(item.checked) }]
      : []),
    ...(getShortcutsFailed && getShortcutsFailed().length
      ? [{ label: `Shortcut unavailable (used by another app): ${getShortcutsFailed().join(' ')}`, enabled: false }]
      : []),
    { type: 'separator' },
    hooksInstalled()
      ? { label: 'Disconnect Claude Code', click: disconnectClaude }
      : { label: 'Connect to Claude Code…', click: connectClaude },
    codexInstalled()
      ? { label: 'Disconnect Codex', click: disconnectCodex }
      : { label: 'Connect to Codex…', click: connectCodex },
    geminiInstalled()
      ? { label: 'Disconnect Gemini CLI', click: disconnectGemini }
      : { label: 'Connect to Gemini CLI…', click: connectGemini },
    { label: 'About Agent Island…', click: showAbout },
    { label: 'Quit Agent Island', click: () => app.quit() },
  ];
}

function createTray(options) {
  const { file, template } = platform.trayIcon(process.platform);
  const image = nativeImage.createFromPath(path.join(__dirname, 'icons', file));
  if (template) image.setTemplateImage(true);
  const tray = new Tray(image);
  tray.setToolTip('Agent Island');

  let menu;
  const rebuild = () => {
    menu = Menu.buildFromTemplate(buildTemplate({ ...options, rebuild }));
    tray.setContextMenu(menu);
  };
  rebuild();
  // A crowded menu bar (especially behind the notch) can push the icon off-screen, so the menu
  // can also be opened at the cursor.
  const popUp = () => menu.popup();
  return { rebuild, popUp };
}

module.exports = { createTray, buildTemplate, ICON };
