// Feel test for the native low-latency output, running the way the real app will:
// an engine worker inside the Electron window feeding the native module.
const { app, BrowserWindow, session } = require('electron');
const path = require('path');

const AUTOTEST = !!process.env.AUTOTEST;

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(true));
  ses.setPermissionCheckHandler(() => true);
  const win = new BrowserWindow({
    width: 760,
    height: 640,
    show: !AUTOTEST,
    title: 'FLX4 low-latency feel test',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: true,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.on('console-message', (event) => {
    const msg = event.message;
    if (typeof msg === 'string' && msg.startsWith('NATIVE ')) {
      console.log(msg);
      if (AUTOTEST && msg.startsWith('NATIVE done')) app.quit();
    }
  });
  const addon = path.join(__dirname, '..', 'native', 'dj-audio.node');
  win.loadFile(path.join(__dirname, 'native.html'), { query: { addon, autotest: AUTOTEST ? '1' : '' } });
  if (AUTOTEST) setTimeout(() => { console.log('NATIVE timeout'); app.quit(); }, 20000);
});

app.on('window-all-closed', () => app.quit());
