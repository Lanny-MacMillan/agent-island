const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('island', {
  onAdd: (cb) => ipcRenderer.on('npc:add', cb),
  onRemove: (cb) => ipcRenderer.on('npc:remove', cb),
  onAgentEvent: (cb) => ipcRenderer.on('agent:event', (_e, evt) => cb(evt)),
  getScene: () => ipcRenderer.invoke('scene:current'),
  getCharacterParts: () => ipcRenderer.invoke('assets:character-parts'),
  onScene: (cb) => ipcRenderer.on('scene:set', (_e, scene) => cb(scene)),
});
