// What the island remembers between launches (userData/settings.json), parsed defensively: a
// missing, corrupt or hand-edited file falls back to defaults field by field.
const { SIZES } = require('./layout');

const defaults = () => ({
  scene: null,
  stationLabels: false, // the name plates are an opt-in aid
  size: 'large',
  onTop: true,
  names: true, // project name under each agent
  notify: true, // a notification when an agent is waiting on the user
  fade: false, // opt-in: fade out while the pointer is over the island so what is underneath can be read
  display: null,
  askedAboutHooks: false,
  agents: [],
});

function parseSettings(text, { sceneNames = [] } = {}) {
  const out = defaults();
  let saved;
  try {
    saved = JSON.parse(text);
  } catch {
    return out; // first launch, or an unreadable file
  }
  if (!saved || typeof saved !== 'object') return out;
  if (sceneNames.includes(saved.scene)) out.scene = saved.scene;
  if (typeof saved.stationLabels === 'boolean') out.stationLabels = saved.stationLabels;
  if (typeof saved.size === 'string' && Object.hasOwn(SIZES, saved.size)) out.size = saved.size;
  if (typeof saved.onTop === 'boolean') out.onTop = saved.onTop;
  if (typeof saved.names === 'boolean') out.names = saved.names;
  if (typeof saved.notify === 'boolean') out.notify = saved.notify;
  if (typeof saved.fade === 'boolean') out.fade = saved.fade;
  if (Number.isInteger(saved.display)) out.display = saved.display;
  if (typeof saved.askedAboutHooks === 'boolean') out.askedAboutHooks = saved.askedAboutHooks;
  if (Array.isArray(saved.agents)) out.agents = saved.agents;
  return out;
}

const serializeSettings = (state) => JSON.stringify({ ...defaults(), ...state });

module.exports = { defaults, parseSettings, serializeSettings };
