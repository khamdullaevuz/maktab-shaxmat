import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { AppError, Core } from './core.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
const SF = 'stockfish-19-lite-single';
const VENDOR = {
  '/vendor/chess.js': 'chess.js/dist/esm/chess.js',
  '/vendor/qrcode.js': 'qrcode-generator/dist/qrcode.mjs',
  [`/vendor/${SF}.js`]: `stockfish/bin/${SF}.js`,
  [`/vendor/${SF}.wasm`]: `stockfish/bin/${SF}.wasm`,
};
const PAGES = { '/': 'index.html', '/admin': 'admin.html' };
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' ws:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};
const COOKIE = { staff: 'sh_staff', player: 'sh_player' };

export const DEFAULT_PORT = 8080;
export function validPort(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null;
}

/** Tarmoqdagi IPv4 manzillar; haqiqiy adapterlar virtual adapterlardan oldin. */
export function lanAddresses() {
  const virtual = /^(utun|tun|tap|bridge|docker|br-|veth|vmnet|vEthernet|virbr|vbox|zt|tailscale)|virtual|vmware|wsl/i;
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).map((a) => ({ name, ...a })))
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => ({ name: a.name, address: a.address, virtual: virtual.test(a.name) }))
    .sort((a, b) => a.virtual - b.virtual);
}

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

async function readBody(req) {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new AppError('JSON kutilgan edi', 415);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > 256 * 1024) throw new AppError('So‘rov juda katta', 413);
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new AppError('JSON noto‘g‘ri'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('JSON noto‘g‘ri');
  return body;
}

export class ChessServer {
  constructor(dataDir) {
    this.core = new Core(path.join(dataDir, 'baza.json'));
    this.port = null;
    this.http = null;
    this.sockets = new Set();
    this.fails = new Map();
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    this.routes = this.#routes();

    const { core } = this;
    core.on('game', (g) => {
      const msg = JSON.stringify({ type: 'game', game: core.gameView(g) });
      this.#send(msg, (s) => (s.kind === 'player' ? [g.white, g.black].includes(s.who.id) : core.canJudge(s.who, core.tournament(g.tid))));
    });
    core.on('tournament', (id) => this.#send(JSON.stringify({ type: 'tournament', id }), () => true));
    core.on('players', () => this.#send(JSON.stringify({ type: 'players' }), (s) => s.kind === 'staff'));
    core.on('revoked', (keys) => { for (const s of this.sockets) if (keys.includes(s.key)) s.close(4001); });
    this.pinger = setInterval(() => {
      for (const s of this.sockets) {
        if (!s.alive) { s.terminate(); continue; }
        s.alive = false;
        s.ping();
      }
    }, 10000);
  }

  // ───── Ishga tushirish, port ─────

  get running() { return this.http !== null; }
  online() { return new Set([...this.sockets].filter((s) => s.kind === 'player').map((s) => s.who.id)); }

  /** Yangi portda ochadi; muvaffaqiyatli bo'lsagina eskisini yopadi. */
  async start(port) {
    port = validPort(port);
    if (!port) throw new AppError('Port 1024 dan 65535 gacha bo‘lgan son bo‘lsin');
    if (this.running && port === this.port) return;
    const next = http.createServer((req, res) => this.#handle(req, res));
    next.on('upgrade', (req, socket, head) => this.#upgrade(req, socket, head));
    await new Promise((resolve, reject) => {
      next.once('error', (e) => reject(e.code === 'EADDRINUSE'
        ? new AppError(`${port}-port band. Boshqa port tanlang`)
        : new AppError(`Serverni ochib bo‘lmadi: ${e.message}`)));
      next.listen(port, '0.0.0.0', resolve);
    });
    next.on('error', (e) => console.error(e));
    await this.stop();
    this.http = next;
    this.port = port;
  }

  async stop() {
    const old = this.http;
    if (!old) return;
    this.http = null;
    this.port = null;
    this.core.pauseAll();
    for (const s of this.sockets) s.terminate();
    await new Promise((resolve) => { old.close(resolve); old.closeAllConnections(); });
  }

  async close() {
    clearInterval(this.pinger);
    await this.stop();
    this.core.close();
  }

  // ───── WebSocket ─────

  #send(msg, filter) { for (const s of this.sockets) if (s.readyState === 1 && filter(s)) s.send(msg); }

  #upgrade(req, socket, head) {
    socket.on('error', () => {});
    const url = new URL(req.url, 'http://x');
    const kind = url.searchParams.get('as') === 'staff' ? 'staff' : 'player';
    const auth = this.core.resolve(kind, cookies(req)[COOKIE[kind]]);
    let origin = null;
    try { origin = new URL(req.headers.origin).host; } catch { /* origin yo'q */ }
    if (url.pathname !== '/ws' || !auth || origin !== req.headers.host) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      Object.assign(ws, { kind, key: auth.key, who: auth.who, alive: true });
      this.sockets.add(ws);
      const presence = () => {
        if (kind === 'player') this.#send(JSON.stringify({ type: 'online', ids: [...this.online()] }), (s) => s.kind === 'staff');
      };
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {});
      ws.on('close', () => { this.sockets.delete(ws); presence(); });
      if (kind === 'staff') ws.send(JSON.stringify({ type: 'online', ids: [...this.online()] }));
      presence();
    });
  }

  // ───── HTTP ─────

  #throttle(ip) {
    const f = this.fails.get(ip);
    if (f && f.until > Date.now()) throw new AppError('Juda ko‘p urinish. Bir daqiqadan so‘ng qayta urining', 429);
  }
  #failed(ip) {
    const now = Date.now();
    if (this.fails.size > 5000) this.fails.clear();
    const f = this.fails.get(ip);
    const next = f && now - f.first < 60000 ? f : { first: now, n: 0, until: 0 };
    if (++next.n >= 10) Object.assign(next, { until: now + 60000, n: 0 });
    this.fails.set(ip, next);
  }

  async #login(ctx, kind, attempt) {
    this.#throttle(ctx.ip);
    let token;
    try { token = await attempt(); } catch (e) { if (e.status === 401) this.#failed(ctx.ip); throw e; }
    ctx.res.setHeader('set-cookie', `${COOKIE[kind]}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`);
  }
  #logout(ctx, kind) {
    this.core.logout(ctx.key);
    ctx.res.setHeader('set-cookie', `${COOKIE[kind]}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }

  /** access: null — ochiq, 'player', 'staff' (admin+hakam), 'admin' */
  #routes() {
    const c = this.core;
    const list = [];
    const on = (access, method, pattern, fn) => list.push({
      access, method, fn, re: new RegExp(`^/api${pattern.replace(/:(\w+)/g, '(?<$1>[\\w-]+)')}$`),
    });

    on(null, 'POST', '/player/login', (x) => this.#login(x, 'player', () => c.playerLogin(x.body.pin)));
    on('player', 'POST', '/player/logout', (x) => this.#logout(x, 'player'));
    on('player', 'GET', '/player/state', (x) => c.playerState(x.who));
    on('player', 'GET', '/player/tournaments/:id', (x) => c.playerTournament(x.who, x.p.id));
    on('player', 'POST', '/player/tournaments/:id/join', (x) => c.playerJoin(x.who, x.p.id, true));
    on('player', 'POST', '/player/tournaments/:id/leave', (x) => c.playerJoin(x.who, x.p.id, false));
    on('player', 'GET', '/player/games/:id', (x) => c.gameView(c.playerGame(x.who, x.p.id)));
    on('player', 'POST', '/player/games/:id/move', (x) => c.gameView(c.move(x.who, x.p.id, x.body)));
    on('player', 'POST', '/player/games/:id/resign', (x) => c.gameView(c.resign(x.who, x.p.id)));
    on('player', 'POST', '/player/games/:id/draw', (x) => c.gameView(c.draw(x.who, x.p.id, x.body.action)));

    on(null, 'POST', '/staff/login', (x) => this.#login(x, 'staff', () => c.staffLogin(x.body.login, x.body.password)));
    on('staff', 'POST', '/staff/logout', (x) => this.#logout(x, 'staff'));
    on('staff', 'GET', '/staff/me', (x) => c.userView(x.who));
    on('staff', 'POST', '/staff/password', (x) => c.changePassword(x.who, x.body.old, x.body.password));
    on('staff', 'GET', '/staff/tournaments', (x) => c.db.tournaments.filter((t) => c.canJudge(x.who, t)).map((t) => c.tournamentSummary(t)));
    on('staff', 'GET', '/staff/tournaments/:id', (x) => c.staffTournamentView(c.staffTournament(x.who, x.p.id)));
    on('staff', 'GET', '/staff/live', (x) => c.liveGames(x.who));
    on('staff', 'GET', '/staff/games', (x) => c.allGames(x.who));
    on('staff', 'GET', '/staff/games/:id', (x) => c.gameView(c.staffGame(x.who, x.p.id)));
    on('staff', 'POST', '/staff/games/:id', (x) => c.gameView(c.judgeAction(x.who, x.p.id, x.body)));

    on('admin', 'GET', '/staff/addresses', () => lanAddresses().map((a) => `http://${a.address}:${this.port}`));
    on('admin', 'GET', '/staff/judges', () => c.judges());
    on('admin', 'POST', '/staff/judges', (x) => c.saveJudge(null, x.body));
    on('admin', 'PUT', '/staff/judges/:id', (x) => c.saveJudge(x.p.id, x.body));
    on('admin', 'DELETE', '/staff/judges/:id', (x) => c.deleteJudge(x.p.id));
    on('admin', 'GET', '/staff/players', () => c.players());
    on('admin', 'POST', '/staff/players', (x) => c.addPlayers(x.body.players));
    on('admin', 'PUT', '/staff/players/:id', (x) => c.editPlayer(x.p.id, x.body));
    on('admin', 'POST', '/staff/players/:id/pin', (x) => c.resetPin(x.p.id));
    on('admin', 'DELETE', '/staff/players/:id', (x) => c.deletePlayer(x.p.id));
    on('admin', 'POST', '/staff/tournaments', (x) => ({ id: c.saveTournament(null, x.body) }));
    on('admin', 'PUT', '/staff/tournaments/:id', (x) => ({ id: c.saveTournament(x.p.id, x.body) }));
    on('admin', 'DELETE', '/staff/tournaments/:id', (x) => c.deleteTournament(x.p.id));
    on('admin', 'POST', '/staff/tournaments/:id/entrants', (x) => c.addEntrants(x.p.id, x.body.ids));
    on('admin', 'DELETE', '/staff/tournaments/:id/entrants/:pid', (x) => c.removeEntrant(x.p.id, x.p.pid));
    const steps = {
      start: (id) => c.startTournament(id), pair: (id) => c.pairRound(id), unpair: (id) => c.unpairRound(id),
      'start-round': (id) => c.startRound(id), finish: (id) => c.finishTournament(id),
    };
    on('staff', 'POST', '/staff/tournaments/:id/pause', (x) => c.setRoundPaused(c.staffTournament(x.who, x.p.id).id, true));
    on('staff', 'POST', '/staff/tournaments/:id/resume', (x) => c.setRoundPaused(c.staffTournament(x.who, x.p.id).id, false));
    for (const [name, fn] of Object.entries(steps)) on('admin', 'POST', `/staff/tournaments/:id/${name}`, (x) => fn(x.p.id));
    return list;
  }

  async #handle(req, res) {
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (pathname.startsWith('/api/')) await this.#api(req, res, pathname);
      else this.#static(req, res, pathname);
    } catch (e) {
      const known = e instanceof AppError;
      if (!known) console.error(e);
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(known ? e.status : 500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: known ? e.message : 'Serverda xatolik yuz berdi' }));
    }
  }

  async #api(req, res, pathname) {
    for (const r of this.routes) {
      const m = r.method === req.method && r.re.exec(pathname);
      if (!m) continue;
      const ctx = { res, p: m.groups ?? {}, ip: req.socket.remoteAddress, body: {} };
      if (r.access) {
        const kind = r.access === 'player' ? 'player' : 'staff';
        const auth = this.core.resolve(kind, cookies(req)[COOKIE[kind]]);
        if (!auth) throw new AppError('Qaytadan kiring', 401);
        if (r.access === 'admin' && auth.who.role !== 'admin') throw new AppError('Bu amal faqat administrator uchun', 403);
        Object.assign(ctx, auth);
      }
      if (req.method !== 'GET') ctx.body = await readBody(req);
      const out = await r.fn(ctx);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(out ?? { ok: true }));
      return;
    }
    throw new AppError('Topilmadi', 404);
  }

  #static(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError('Ruxsat etilmagan', 405);
    const vendor = Object.hasOwn(VENDOR, pathname);
    const file = vendor
      ? path.join(ROOT, 'node_modules', VENDOR[pathname])
      : path.join(WEB, PAGES[pathname] ?? path.normalize(pathname));
    const type = TYPES[path.extname(pathname in PAGES ? file : pathname)];
    if (!type || !(file.startsWith(WEB + path.sep) || vendor) || !fs.existsSync(file)) throw new AppError('Topilmadi', 404);
    const cache = vendor || pathname === '/pieces.svg' || pathname === '/openings.json' ? 'max-age=86400' : 'no-cache';
    res.writeHead(200, { 'content-type': type, 'cache-control': cache });
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
  }
}
