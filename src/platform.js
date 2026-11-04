// Everything that differs by operating system, in one place. Every function takes the platform as an
// argument (a `process.platform` string) instead of reading it, so tests can run the macOS, Linux and
// Windows paths on any machine. macOS and Linux behave exactly as they did before this module existed.

const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish']);
// Shells a hook can run under on Windows: Git Bash, PowerShell (Windows or 7+) and cmd.
const WINDOWS_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'cmd', 'powershell', 'pwsh']);

const isWindows = (platform) => platform === 'win32';

// The command that reports a process's parent pid and name. macOS and Linux have `ps`; Windows has
// no `ps`, so it asks PowerShell (wmic is gone from current Windows). `pid` must be an integer.
function lookupCommand(platform, pid) {
  if (!Number.isInteger(pid)) throw new TypeError('pid must be an integer');
  if (isWindows(platform)) {
    return {
      file: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | Select-Object ParentProcessId,Name | ConvertTo-Json -Compress`,
      ],
    };
  }
  return { file: 'ps', args: ['-o', 'ppid=,comm=', '-p', String(pid)] };
}

// Turns the lookup's output into { ppid, name } with the shell-name clean-up applied, or null when the
// process is not there (Windows prints nothing for a missing pid) or the output cannot be read.
function parseLookup(platform, out) {
  const text = String(out == null ? '' : out).trim();
  if (isWindows(platform)) {
    if (!text) return null;
    try {
      const row = JSON.parse(text);
      const one = Array.isArray(row) ? row[0] : row;
      const ppid = Number(one && one.ParentProcessId);
      const name = String((one && one.Name) || '').replace(/\.exe$/i, '').toLowerCase();
      if (!Number.isInteger(ppid) || !name) return null;
      return { ppid, name };
    } catch {
      return null;
    }
  }
  const [ppid, ...rest] = text.split(/\s+/);
  const name = rest.join(' ').split('/').pop().replace(/^-/, '');
  return { ppid: Number(ppid), name };
}

const isShell = (platform, name) => (isWindows(platform) ? WINDOWS_SHELLS : POSIX_SHELLS).has(name);

// The hook, as a single command string. macOS and Linux pipe the payload to the bridge with curl and
// pass `$PPID`; the strings match what hooks.js writes today. Windows runs the app itself in hook mode,
// since there is no curl-with-$PPID that works in cmd, PowerShell and Git Bash alike.
function hookCommand({ platform, kind = 'claude', port, exePath }) {
  if (!Number.isInteger(port)) throw new TypeError('port must be an integer');
  if (isWindows(platform)) {
    if (!exePath) throw new TypeError('exePath is required on Windows');
    const exe = windowsExe(exePath);
    return `${exe.includes(' ') ? `"${exe}"` : exe} --hook ${kind}`;
  }
  const base = `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID"${
    kind === 'claude' ? '' : ` -H 'X-Agent-Kind: ${kind}'`
  } --data-binary @- http://127.0.0.1:${port}/event >/dev/null 2>&1 || true`;
  return kind === 'gemini' ? `${base}; echo '{}'` : base;
}

// Claude Code's shell-free hook form: an executable and its arguments, run without any shell. Only
// Windows needs it. Returns null elsewhere, where the command string above is used.
function hookExec({ platform, kind = 'claude', exePath }) {
  if (!isWindows(platform)) return null;
  if (!exePath) throw new TypeError('exePath is required on Windows');
  return { command: windowsExe(exePath), args: ['--hook', kind] };
}

// Forward slashes keep the path safe in Git Bash, where a backslash would be eaten.
const windowsExe = (exePath) => String(exePath).replace(/\\/g, '/');

// The tray icon. macOS draws a "template" image that follows the menu bar's light and dark colors;
// Windows and Linux trays need an ordinary colored icon.
function trayIcon(platform) {
  return platform === 'darwin'
    ? { file: 'trayTemplate.png', template: true }
    : { file: 'tray.png', template: false };
}

module.exports = { lookupCommand, parseLookup, isShell, hookCommand, hookExec, trayIcon };
