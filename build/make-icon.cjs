// web/icon.svg dan 1024px PNG yasaydi: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<p>');
  const svg = fs.readFileSync(path.join(__dirname, '../web/icon.svg')).toString('base64');
  const url = await win.webContents.executeJavaScript(`new Promise((ok, no) => {
    const img = new Image();
    img.onerror = no;
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 1024; c.getContext('2d').drawImage(img, 0, 0, 1024, 1024); ok(c.toDataURL('image/png')); };
    img.src = 'data:image/svg+xml;base64,${svg}';
  })`);
  const png = Buffer.from(url.split(',')[1], 'base64');
  fs.writeFileSync(path.join(__dirname, 'icon.png'), png);
  fs.writeFileSync(path.join(__dirname, '../desktop/icon.png'), png);
  app.quit();
});
