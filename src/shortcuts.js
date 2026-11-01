// The global shortcuts, as data. `registerAll` reports the ones the system refused (another app or
// macOS itself owns the combination), because Electron fails those silently.
const SHORTCUTS = [
  { key: 'add', accelerator: 'CommandOrControl+Shift+=', label: '⇧⌘=' },
  { key: 'remove', accelerator: 'CommandOrControl+Shift+-', label: '⇧⌘−' },
  { key: 'scene', accelerator: 'CommandOrControl+Shift+]', label: '⇧⌘]' },
  { key: 'menu', accelerator: 'CommandOrControl+Shift+M', label: '⇧⌘M' },
  { key: 'collapse', accelerator: 'CommandOrControl+Shift+H', label: '⇧⌘H' },
  { key: 'quit', accelerator: 'CommandOrControl+Shift+Q', label: '⇧⌘Q' },
];

// `register(accelerator, handler)` is Electron's globalShortcut.register; it returns false on failure
// and can throw on a malformed accelerator.
function registerAll(register, handlers) {
  const failed = [];
  for (const { key, accelerator, label } of SHORTCUTS) {
    let ok = false;
    try {
      ok = register(accelerator, handlers[key]) === true;
    } catch {
      ok = false;
    }
    if (!ok) failed.push(label);
  }
  return failed;
}

module.exports = { SHORTCUTS, registerAll };
