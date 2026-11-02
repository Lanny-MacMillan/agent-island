const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('island', {
  onAdd: (cb) => ipcRenderer.on('npc:add', cb),
  onPeek: (cb) => ipcRenderer.on('island:peek', (_e, on) => cb(on)),
  onNames: (cb) => ipcRenderer.on('names:set', (_e, on) => cb(on)),
  onSize: (cb) => ipcRenderer.on('size:set', (_e, size) => cb(size)),
  onCollapsed: (cb) => ipcRenderer.on('island:collapsed', (_e, on) => cb(on)),
  showIsland: () => ipcRenderer.send('island:show'),
  onRemove: (cb) => ipcRenderer.on('npc:remove', cb),
  onAgentEvent: (cb) => ipcRenderer.on('agent:event', (_e, evt) => cb(evt)),
  getScene: () => ipcRenderer.invoke('scene:current'),
  getCharacterParts: () => ipcRenderer.invoke('assets:character-parts'),
  getArtBase: () => ipcRenderer.invoke('assets:art-base'),
  setClickable: (on) => ipcRenderer.send('window:clickable', on),
  openMenu: () => ipcRenderer.send('menu:open'),
  getLabels: () => ipcRenderer.invoke('labels:current'),
  onLabels: (cb) => ipcRenderer.on('labels:set', (_e, on) => cb(on)),
  onScene: (cb) => ipcRenderer.on('scene:set', (_e, scene) => cb(scene)),
});
