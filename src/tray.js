const { Tray, Menu, nativeImage, dialog, shell, app } = require('electron');
const path = require('path');
const { loadScene } = require('./scene');

// A one-color "template" image: macOS tints it for light and dark menu bars. The @2x file beside
// it is picked up automatically on retina displays.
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

// The menu as plain data so it can be rebuilt whenever the scene or visibility changes.
function buildTemplate({ sceneNames, getSceneIndex, setScene, getLabels, setLabels, getSceneName, getWindow, rebuild }) {
  const win = getWindow();
  const visible = Boolean(win && win.isVisible());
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
    { label: 'Show Station Labels', type: 'checkbox', checked: getLabels(), click: (item) => setLabels(item.checked) },
    { label: 'Station Guide…', click: () => showGuide(getSceneName()) },
    {
      label: visible ? 'Hide Island' : 'Show Island',
      click: () => {
        if (visible) win.hide();
        else win.showInactive();
        rebuild();
      },
    },
    { type: 'separator' },
    { label: 'About Agent Island…', click: showAbout },
    { label: 'Quit Agent Island', click: () => app.quit() },
  ];
}

function createTray(options) {
  const image = nativeImage.createFromPath(ICON);
  image.setTemplateImage(true);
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
