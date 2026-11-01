// A closed window throws "Object has been destroyed" on every call, and timers, tray clicks and late
// hook events all outlive it (quitting, restarting in development). Everything that touches the
// window goes through these.
const alive = (win) => Boolean(win) && !win.isDestroyed();

// `fn` runs only while the window still exists.
const whenAlive = (win, fn) => (...args) => (alive(win) ? fn(...args) : undefined);

module.exports = { alive, whenAlive };
