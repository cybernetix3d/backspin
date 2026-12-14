// Latency probe: opens the FLX4 output silently and prints what Chromium reports.
// Usage: PROBE_SWITCHES="enable-exclusive-audio" PROBE_HINT=0 electron probe-main.js
const { app, BrowserWindow, session } = require('electron');
const path = require('path');

for (const sw of (process.env.PROBE_SWITCHES || '').split(',').filter(Boolean)) {
  const [name, value] = sw.split('=');
  app.commandLine.appendSwitch(name, value);
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(true));
  ses.setPermissionCheckHandler(() => true);
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  win.webContents.on('console-message', (event) => {
    const msg = event.message;
    if (typeof msg === 'string' && msg.startsWith('PROBE ')) {
      console.log(msg);
      if (msg.startsWith('PROBE done')) app.quit();
    }
  });
  win.loadFile(path.join(__dirname, 'probe.html'), { query: { hint: process.env.PROBE_HINT || 'interactive' } });
  setTimeout(() => { console.log('PROBE timeout'); app.quit(); }, 15000);
});
