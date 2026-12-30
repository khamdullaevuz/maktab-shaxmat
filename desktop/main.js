import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerSaveBlocker, shell } from 'electron';
import { ChessServer, DEFAULT_PORT, lanAddresses, validPort } from '../server/server.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(DIR, 'index.html');
let win = null, server = null, settingsFile = null, wantedPort = DEFAULT_PORT, lastError = null, quitting = false, sleepLock = null;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(main).catch((e) => { dialog.showErrorBox('Dastur ishga tushmadi', String(e.message ?? e)); app.exit(1); });
}

function status() {
  const port = server.port;
  const list = lanAddresses();
  return {
    running: server.running, port: port ?? wantedPort, error: lastError,
    addresses: port ? (list.length ? list : [{ name: 'faqat shu kompyuter', address: '127.0.0.1' }]).map((a) => ({ ...a, url: `http://${a.address}:${port}` })) : [],
    online: server.online().size, live: server.core.liveCount(), admin: server.core.adminLogin(), version: app.getVersion(),
  };
}

async function start(port) {
  lastError = null;
  try {
    await server.start(port);
    wantedPort = server.port;
    fs.writeFileSync(settingsFile, JSON.stringify({ port: wantedPort }));
    sleepLock ??= powerSaveBlocker.start('prevent-app-suspension');
  } catch (e) { lastError = e.message; }
}

/** O'yinlar ketayotgan bo'lsa, to'xtatishdan oldin so'raydi */
async function agree(what) {
  const live = server.core.liveCount();
  if (!live) return true;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Bekor qilish', 'Davom etish'], defaultId: 0, cancelId: 0, noLink: true,
    message: `Hozir ${live} ta o‘yin ketmoqda`,
    detail: `${what} O‘yinlar to‘xtatib qo‘yiladi va saqlanadi. Keyin boshqaruv panelida “Hammasini davom ettirish” tugmasini bosing.`,
  });
  return response === 1;
}

async function main() {
  const dataDir = app.getPath('userData');
  settingsFile = path.join(dataDir, 'sozlama.json');
  try { wantedPort = validPort(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).port) ?? DEFAULT_PORT; } catch { /* birinchi ishga tushirish */ }
  server = new ChessServer(path.join(dataDir, 'data'));
  await start(wantedPort);

  const handle = (name, fn) => ipcMain.handle(name, async (e, ...args) => {
    if (e.senderFrame !== win?.webContents.mainFrame) return null;
    await fn(...args);
    return status();
  });
  handle('status', () => {});
  handle('port', async (value) => {
    const port = validPort(value);
    if (!port) { lastError = 'Port 1024 dan 65535 gacha bo‘lgan son bo‘lsin'; return; }
    if (server.running && port === server.port) { lastError = null; return; }
    if (server.running && !(await agree('Port almashsa, server manzili o‘zgaradi va hamma yangi manzilga qaytadan kiradi.'))) return;
    await start(port);
  });
  handle('toggle', async () => {
    if (!server.running) return start(wantedPort);
    if (await agree('Server to‘xtasa, hamma uziladi.')) {
      await server.stop();
      lastError = null;
      if (sleepLock !== null) { powerSaveBlocker.stop(sleepLock); sleepLock = null; }
    }
  });
  handle('copy', (i) => { const a = status().addresses[i]; if (a) clipboard.writeText(a.url); });
  handle('open', (i, page) => { const a = status().addresses[i]; if (a) return shell.openExternal(a.url + (page === 'admin' ? '/admin' : '/')); });
  ipcMain.handle('admin', async (e, login, password) => {
    if (e.senderFrame !== win?.webContents.mainFrame) return null;
    try { await server.core.setAdmin(login, password); return { status: status() }; } catch (err) { return { error: err.message }; }
  });

  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
}

function createWindow() {
  win = new BrowserWindow({
    width: 620, height: 760, minWidth: 460, minHeight: 520, title: 'Maktab Shaxmat — server', backgroundColor: '#edf2ef', show: false,
    icon: process.platform === 'linux' ? path.join(DIR, 'icon.png') : undefined,
    webPreferences: { preload: path.join(DIR, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    agree('Dastur yopilsa, server ham to‘xtaydi.').then((ok) => { if (ok) shutdown(); });
  });
  win.on('closed', () => { win = null; });
  win.loadFile(PAGE);
}

async function shutdown() {
  if (quitting) return;
  quitting = true;
  try { await server.close(); } finally { app.quit(); }
}
app.on('before-quit', (e) => {
  if (quitting || !server) return;
  e.preventDefault();
  if (win) win.close(); else shutdown();
});
app.on('window-all-closed', () => app.quit());
