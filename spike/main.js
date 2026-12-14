const { app, BrowserWindow, session } = require('electron');
const path = require('path');

const ALLOWED = new Set(['midi', 'midiSysex', 'media', 'speaker-selection']);

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));

  const win = new BrowserWindow({
    width: 1200,
    height: 900,
    title: 'FLX4 hardware check',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'index.html'));
});

app.on('window-all-closed', () => app.quit());
