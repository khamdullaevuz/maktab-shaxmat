import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { promisify } from 'node:util';
import { Chess } from 'chess.js';
import { Store } from './store.js';
import { defaultRounds, knockoutSlots, roundRobinPair, standings, swissPair } from './pairing.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 7 * 24 * 3600 * 1000;
const FORMATS = ['swiss', 'round', 'knockout'];
const RESULTS = ['1-0', '0-1', '1/2-1/2', '0-0'];

export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (msg, status) => { throw new AppError(msg, status); };
const newId = () => crypto.randomBytes(8).toString('hex');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function text(v, label, { min = 1, max = 60 } = {}) {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (s.length < min) fail(min > 1 ? `${label}: kamida ${min} ta belgi kiriting` : `${label} kiritilmagan`);
  if (s.length > max) fail(`${label}: ko‘pi bilan ${max} ta belgi`);
  return s;
}
function int(v, label, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label} ${min}–${max} oralig‘ida bo‘lsin`);
  return n;
}
function password(v) {
  if (typeof v !== 'string' || v.length < 6 || v.length > 100) fail('Parol kamida 6 ta belgidan iborat bo‘lsin');
  return v;
}
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(pw, salt, 32)).toString('hex')}`;
}
async function checkPassword(pw, stored) {
  const [salt, hash] = (stored ?? `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
  const got = await scrypt(String(pw), salt, 32);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex')) && Boolean(stored);
}
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Butun mantiq shu yerda; tarmoq haqida hech narsa bilmaydi.
 * Hodisalar: 'game' (o'yin), 'tournament' (id), 'players', 'revoked' (sessiya kalitlari).
 */
export class Core extends EventEmitter {
  constructor(file) {
    super();
    this.store = new Store(file);
    this.db = this.store.data;
    this.boards = new Map();
    // Server o'chib qolgan bo'lsa, hech kim vaqt yo'qotmasin: o'yinlar pauzada tiklanadi
    for (const g of Object.values(this.db.games)) {
      if (g.status === 'live') { g.status = 'paused'; g.turnAt = null; }
    }
    this.ticker = setInterval(() => this.#tick(), 200);
  }

  close() {
    clearInterval(this.ticker);
    this.pauseAll();
    this.store.flush();
  }

  // ───── Kirish va sessiyalar ─────

  hasAdmin() { return this.db.users.some((u) => u.role === 'admin'); }
  adminLogin() { return this.db.users.find((u) => u.role === 'admin')?.login ?? null; }

  /** Faqat desktop oynadan yoki serverning o'zidan chaqiriladi. */
  async setAdmin(login, pw) {
    login = text(login, 'Login', { min: 3, max: 30 }).toLowerCase();
    const hash = await hashPassword(password(pw));
    let admin = this.db.users.find((u) => u.role === 'admin');
    if (this.db.users.some((u) => u.login === login && u !== admin)) fail('Bu login hakamga berilgan');
    if (!admin) this.db.users.push(admin = { id: newId(), role: 'admin', name: 'Administrator' });
    Object.assign(admin, { login, hash });
    this.#revoke('staff', admin.id);
    this.store.save();
  }

  #session(kind, ref) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    for (const [k, s] of Object.entries(this.db.sessions)) if (s.expires < now) delete this.db.sessions[k];
    this.db.sessions[sha(token)] = { kind, ref, expires: now + SESSION_MS };
    this.store.save();
    return token;
  }

  #revoke(kind, ref) {
    const keys = Object.entries(this.db.sessions).filter(([, s]) => s.kind === kind && s.ref === ref).map(([k]) => k);
    for (const k of keys) delete this.db.sessions[k];
    if (keys.length) this.emit('revoked', keys);
  }

  /** → {key, user | player} yoki null */
  resolve(kind, token) {
    if (!token) return null;
    const key = sha(token);
    const s = this.db.sessions[key];
    if (!s || s.kind !== kind || s.expires < Date.now()) return null;
    const who = (kind === 'staff' ? this.db.users : this.db.players).find((x) => x.id === s.ref);
    return who ? { key, who } : null;
  }

  logout(key) {
    delete this.db.sessions[key];
    this.store.save();
    this.emit('revoked', [key]);
  }

  async staffLogin(login, pw) {
    const user = this.db.users.find((u) => u.login === String(login ?? '').trim().toLowerCase());
    if (!(await checkPassword(pw ?? '', user?.hash))) fail('Login yoki parol noto‘g‘ri', 401);
    return this.#session('staff', user.id);
  }

  playerLogin(pin) {
    const player = this.db.players.find((p) => p.pin === String(pin ?? '').trim());
    if (!player) fail('Bunday PIN kod topilmadi', 401);
    return this.#session('player', player.id);
  }

  async changePassword(user, oldPw, newPw) {
    if (!(await checkPassword(oldPw ?? '', user.hash))) fail('Joriy parol noto‘g‘ri');
    user.hash = await hashPassword(password(newPw));
    this.#revoke('staff', user.id);
    this.store.save();
  }

  // ───── Hakamlar ─────

  userView = (u) => ({ id: u.id, login: u.login, name: u.name, role: u.role });
  judges() {
    return this.db.users.filter((u) => u.role === 'judge').map((u) => ({
      ...this.userView(u),
      tournaments: this.db.tournaments.filter((t) => t.judges.includes(u.id)).map((t) => ({ id: t.id, name: t.name })),
    }));
  }
  #judge(id) { return this.db.users.find((u) => u.id === id && u.role === 'judge') ?? fail('Hakam topilmadi', 404); }

  async saveJudge(id, body) {
    const u = id ? this.#judge(id) : null;
    const name = text(body.name, 'Ism-familiya');
    const login = text(body.login, 'Login', { min: 3, max: 30 }).toLowerCase();
    const hash = !u || body.password ? await hashPassword(password(body.password)) : u.hash;
    // Tekshiruv await'dan keyin: parallel so'rovlar bir xil login yaratmasin
    if (this.db.users.some((x) => x.login === login && x !== u)) fail('Bu login band');
    if (!u) this.db.users.push({ id: newId(), role: 'judge', name, login, hash });
    else {
      const changed = hash !== u.hash;
      Object.assign(u, { name, login, hash });
      if (changed) this.#revoke('staff', u.id);
    }
    this.store.save();
    this.#allTournamentsChanged();
  }

  deleteJudge(id) {
    const u = this.#judge(id);
    this.db.users.splice(this.db.users.indexOf(u), 1);
    for (const t of this.db.tournaments) t.judges = t.judges.filter((x) => x !== id);
    this.#revoke('staff', id);
    this.store.save();
    this.#allTournamentsChanged();
  }

  #allTournamentsChanged() { for (const t of this.db.tournaments) this.emit('tournament', t.id); }

  // ───── O'yinchilar ─────

  #player(id) { return this.db.players.find((p) => p.id === id) ?? fail('O‘yinchi topilmadi', 404); }
  #pin() {
    for (;;) {
      const pin = String(crypto.randomInt(100000, 1000000));
      if (!this.db.players.some((p) => p.pin === pin)) return pin;
    }
  }
  brief(id) {
    const p = this.db.players.find((x) => x.id === id);
    return p ? { id, name: p.name, cls: p.cls } : { id, name: '—', cls: '' };
  }
  players() {
    return [...this.db.players].sort((a, b) => a.cls.localeCompare(b.cls, undefined, { numeric: true }) || a.name.localeCompare(b.name));
  }

  addPlayers(list) {
    if (!Array.isArray(list) || !list.length) fail('O‘yinchilar ro‘yxati bo‘sh');
    if (list.length > 500) fail('Bir martada ko‘pi bilan 500 ta o‘yinchi');
    const clean = list.map((p) => ({
      name: text(p?.name, 'Ism-familiya'),
      cls: p?.cls ? text(p.cls, 'Sinf', { max: 15 }) : '',
    }));
    const made = clean.map((p) => {
      const player = { id: newId(), ...p, pin: this.#pin() };
      this.db.players.push(player);
      return player;
    });
    this.store.save();
    this.emit('players');
    return made;
  }

  editPlayer(id, body) {
    const p = this.#player(id);
    const name = text(body.name, 'Ism-familiya');
    p.cls = body.cls ? text(body.cls, 'Sinf', { max: 15 }) : '';
    p.name = name;
    this.store.save();
    this.emit('players');
    for (const t of this.db.tournaments) if (t.players.includes(id)) this.emit('tournament', t.id);
  }

  resetPin(id) {
    const p = this.#player(id);
    p.pin = this.#pin();
    this.#revoke('player', id);
    this.store.save();
    this.emit('players');
  }

  deletePlayer(id) {
    const p = this.#player(id);
    const used = this.db.tournaments.find((t) => t.status !== 'draft' && t.players.includes(id));
    if (used) fail(`O‘yinchi “${used.name}” turnirida qatnashgan, o‘chirib bo‘lmaydi`);
    for (const t of this.db.tournaments) {
      if (!t.players.includes(id)) continue;
      t.players = t.players.filter((x) => x !== id);
      this.emit('tournament', t.id);
    }
    this.db.players.splice(this.db.players.indexOf(p), 1);
    this.#revoke('player', id);
    this.store.save();
    this.emit('players');
  }

  // ───── Turnirlar ─────

  tournament(id) { return this.db.tournaments.find((t) => t.id === id) ?? fail('Turnir topilmadi', 404); }
  canJudge = (user, t) => user.role === 'admin' || t.judges.includes(user.id);
  /** Hakam faqat o'ziga tayinlangan turnirni ko'radi. */
  staffTournament(user, id) {
    const t = this.tournament(id);
    if (!this.canJudge(user, t)) fail('Bu turnir sizga tayinlanmagan', 403);
    return t;
  }
  games(t) { return t.rounds.flatMap((r) => r.games.map((id) => this.db.games[id])); }

  saveTournament(id, body) {
    const t = id ? this.tournament(id) : null;
    const next = {
      name: text(body.name, 'Turnir nomi', { max: 80 }),
      minutes: int(body.minutes, 'Vaqt (daqiqa)', 1, 180),
      increment: int(body.increment, 'Qo‘shimcha soniya', 0, 60),
      openReg: Boolean(body.openReg),
      judges: Array.isArray(body.judges) ? [...new Set(body.judges)].filter((j) => this.db.users.some((u) => u.id === j && u.role === 'judge')) : [],
      format: FORMATS.includes(body.format) ? body.format : fail('Turnir tizimini tanlang'),
      // null — ishtirokchilar soniga qarab avtomatik
      roundsWanted: body.rounds ? int(body.rounds, 'Raundlar soni', 1, 30) : null,
    };
    if (t && t.status !== 'draft' && next.format !== t.format) fail('Boshlangan turnirning tizimini o‘zgartirib bo‘lmaydi');
    let saved = t;
    if (!t) {
      saved = { id: newId(), status: 'draft', players: [], withdrawn: [], rounds: [], total: null, createdAt: Date.now(), ...next };
      this.db.tournaments.unshift(saved);
    } else {
      if (t.status === 'running' && t.format === 'swiss' && next.roundsWanted) {
        if (next.roundsWanted < t.rounds.length) fail(`Allaqachon ${t.rounds.length} ta raund o‘tkazilgan`);
        next.total = next.roundsWanted;
      }
      Object.assign(t, next);
    }
    this.#changed(saved);
    return saved.id;
  }

  deleteTournament(id) {
    const t = this.tournament(id);
    for (const g of this.games(t)) { delete this.db.games[g.id]; this.boards.delete(g.id); }
    this.db.tournaments.splice(this.db.tournaments.indexOf(t), 1);
    this.#changed(t);
  }

  #changed(t) {
    this.store.save();
    this.emit('tournament', t.id);
  }

  addEntrants(id, ids) {
    const t = this.tournament(id);
    if (t.status === 'finished') fail('Turnir yakunlangan');
    if (t.status === 'running' && t.format !== 'swiss') fail('Bu tizimda turnir boshlangach o‘yinchi qo‘shib bo‘lmaydi');
    if (!Array.isArray(ids)) fail('O‘yinchilar tanlanmagan');
    for (const pid of new Set(ids)) {
      this.#player(pid);
      if (!t.players.includes(pid)) t.players.push(pid);
      else t.withdrawn = t.withdrawn.filter((x) => x !== pid);
    }
    this.#changed(t);
  }

  removeEntrant(id, pid) {
    const t = this.tournament(id);
    if (!t.players.includes(pid)) fail('O‘yinchi bu turnirda yo‘q', 404);
    if (t.status === 'finished') fail('Turnir yakunlangan');
    if (t.status === 'draft') t.players = t.players.filter((x) => x !== pid);
    else {
      if (t.rounds.at(-1)?.status === 'paired') fail('Avval raundni boshlang yoki juftlikni bekor qiling');
      if (!t.withdrawn.includes(pid)) t.withdrawn.push(pid);
      for (const g of this.games(t)) {
        if (g.status !== 'done' && (g.white === pid || g.black === pid)) this.#finish(g, g.white === pid ? '0-1' : '1-0', 'withdrawn');
      }
    }
    this.#changed(t);
  }

  playerJoin(player, id, join) {
    const t = this.tournament(id);
    if (t.status !== 'draft' || !t.openReg) fail('Ro‘yxatdan o‘tish yopilgan');
    t.players = t.players.filter((x) => x !== player.id);
    if (join) t.players.push(player.id);
    this.#changed(t);
  }

  startTournament(id) {
    const t = this.tournament(id);
    if (t.status !== 'draft') fail('Turnir allaqachon boshlangan');
    const n = t.players.length;
    if (n < 2) fail('Kamida 2 ta o‘yinchi kerak');
    if (t.format === 'round' && n > 24) fail('Aylanma tizim uchun ko‘pi bilan 24 o‘yinchi. Shveytsariya tizimini tanlang');
    t.players = shuffle(t.players);
    const auto = defaultRounds(t.format, n);
    t.total = t.format === 'swiss' ? Math.min(t.roundsWanted ?? auto, defaultRounds('round', n)) : auto;
    t.status = 'running';
    try { this.pairRound(id); } catch (e) { t.status = 'draft'; throw e; }
  }

  #active = (t) => t.players.filter((p) => !t.withdrawn.includes(p));

  /** Keyingi raundni tuzish mumkin bo'lmasa sababi, mumkin bo'lsa null */
  pairBlock(t) {
    if (t.status !== 'running') return 'Turnir davom etmayapti';
    const last = t.rounds.at(-1);
    if (last && last.status !== 'done') return 'Joriy raund tugamagan';
    if (t.format === 'knockout') {
      const slots = last ? this.#advance(t, last) : knockoutSlots(t.players);
      return slots.filter(Boolean).length < 2 ? 'G‘olib aniqlandi' : null;
    }
    if (t.rounds.length >= t.total) return 'Barcha raundlar o‘ynaldi';
    if (this.#active(t).length < 2) return 'O‘yinchilar yetarli emas';
    return null;
  }

  /** Olimpiya: raund g'oliblari keyingi to'r tartibida */
  #advance(t, round) {
    const next = [];
    for (let i = 0; i < round.slots.length; i += 2) {
      const [a, b] = [round.slots[i], round.slots[i + 1]];
      let win = a ?? b;
      if (a && b) {
        const g = round.games.map((id) => this.db.games[id])
          .findLast((x) => [x.white, x.black].includes(a) && [x.white, x.black].includes(b));
        win = g.result === '1-0' ? g.white : g.result === '0-1' ? g.black : null;
      }
      next.push(win && !t.withdrawn.includes(win) ? win : null);
    }
    // Ikkala tomoni ham bo'sh juftlar to'rda qolmasin
    while (next.length > 2 && next.filter(Boolean).length <= next.length / 2) {
      const alive = next.filter(Boolean);
      if (alive.length < 2) break;
      return knockoutSlots(alive);
    }
    return next;
  }

  pairRound(id) {
    const t = this.tournament(id);
    const block = this.pairBlock(t);
    if (block) fail(block);
    const n = t.rounds.length + 1;
    const round = { n, status: 'paired', games: [], byes: [] };
    let pairs = [];
    if (t.format === 'swiss') {
      const active = new Set(this.#active(t));
      const res = swissPair(this.standings(t).filter((r) => active.has(r.id)));
      pairs = res.pairs;
      if (res.bye) round.byes.push(res.bye);
    } else if (t.format === 'round') {
      const res = roundRobinPair(t.players, n);
      const out = (p) => t.withdrawn.includes(p);
      if (res.bye && !out(res.bye)) round.byes.push(res.bye);
      for (const [w, b] of res.pairs) {
        if (!out(w) && !out(b)) pairs.push([w, b]);
        else if (!out(w)) round.byes.push(w);
        else if (!out(b)) round.byes.push(b);
      }
    } else {
      round.slots = t.rounds.length ? this.#advance(t, t.rounds.at(-1)) : knockoutSlots(t.players);
      for (let i = 0; i < round.slots.length; i += 2) {
        const [a, b] = [round.slots[i], round.slots[i + 1]];
        if (a && b) pairs.push(crypto.randomInt(2) ? [a, b] : [b, a]);
        else if (a ?? b) round.byes.push(a ?? b);
      }
    }
    t.rounds.push(round);
    for (const [w, b] of pairs) this.#newGame(t, round, w, b);
    this.#changed(t);
  }

  #newGame(t, round, white, black, board = round.games.length + 1) {
    const ms = t.minutes * 60000;
    const g = {
      id: newId(), tid: t.id, round: round.n, board, white, black, moves: [], fen: new Chess().fen(), last: null,
      status: 'pending', result: null, reason: null, clock: { w: ms, b: ms }, turnAt: null, drawOffer: null,
    };
    this.db.games[g.id] = g;
    round.games.push(g.id);
    return g;
  }

  unpairRound(id) {
    const t = this.tournament(id);
    const last = t.rounds.at(-1);
    if (last?.status !== 'paired') fail('Bekor qilinadigan juftlik yo‘q');
    for (const gid of last.games) delete this.db.games[gid];
    t.rounds.pop();
    if (!t.rounds.length) t.status = 'draft';
    this.#changed(t);
  }

  startRound(id) {
    const t = this.tournament(id);
    const last = t.rounds.at(-1);
    if (last?.status !== 'paired') fail('Boshlanadigan raund yo‘q');
    last.status = 'live';
    const now = Date.now();
    for (const gid of last.games) {
      const g = this.db.games[gid];
      if (g.status !== 'pending') continue;
      Object.assign(g, { status: 'live', turnAt: now, startedAt: now });
      this.emit('game', g);
    }
    this.#checkRound(t);
    this.#changed(t);
  }

  setRoundPaused(id, paused) {
    const t = this.tournament(id);
    for (const g of this.games(t)) if (g.status === (paused ? 'live' : 'paused')) this.#setPaused(g, paused);
    this.#changed(t);
  }

  finishTournament(id) {
    const t = this.tournament(id);
    if (t.status !== 'running') fail('Turnir davom etmayapti');
    if (t.rounds.at(-1).status !== 'done') fail('Joriy raund tugamagan');
    t.status = 'finished';
    this.#changed(t);
  }

  #checkRound(t) {
    const r = t.rounds.at(-1);
    if (r?.status === 'live' && r.games.every((id) => this.db.games[id].status === 'done')) r.status = 'done';
  }

  standings(t) {
    const live = t.rounds.filter((r) => r.status !== 'paired');
    const games = live.flatMap((r) => r.games.map((id) => this.db.games[id]));
    const byes = live.flatMap((r) => r.byes);
    const rows = standings(t.players, games, byes);
    if (t.format === 'knockout' && t.rounds.length) {
      // O'rin nechta raunddan o'tganiga qarab belgilanadi
      const passed = new Map(t.players.map((p) => [p, 0]));
      for (const r of t.rounds) {
        if (r.status !== 'done') continue;
        for (const p of this.#advance(t, r)) if (p) passed.set(p, r.n);
      }
      for (const r of rows) r.points = passed.get(r.id);
      rows.sort((a, b) => b.points - a.points);
      rows.forEach((r, i) => { r.rank = i && rows[i - 1].points === r.points ? rows[i - 1].rank : i + 1; });
    }
    return rows;
  }

  // ───── O'yinlar ─────

  game(id) { return this.db.games[id] ?? fail('O‘yin topilmadi', 404); }
  staffGame(user, id) {
    const g = this.game(id);
    this.staffTournament(user, g.tid);
    return g;
  }
  playerGame(player, id) {
    const g = this.game(id);
    if (g.white !== player.id && g.black !== player.id) fail('Bu sizning o‘yiningiz emas', 403);
    return g;
  }

  #board(g) {
    let c = this.boards.get(g.id);
    if (!c) {
      c = new Chess();
      for (const m of g.moves) c.move(m);
      this.boards.set(g.id, c);
    }
    return c;
  }
  #side = (g) => (g.moves.length % 2 ? 'b' : 'w');

  /** Hozir navbatdagi o'yinchining vaqtini hisobdan chiqaradi */
  #charge(g, now = Date.now()) {
    if (g.status !== 'live') return;
    const s = this.#side(g);
    g.clock[s] = Math.max(0, g.clock[s] - Math.max(0, now - g.turnAt));
    g.turnAt = now;
  }

  #tick() {
    const now = Date.now();
    for (const t of this.db.tournaments) {
      const r = t.rounds.at(-1);
      if (r?.status !== 'live') continue;
      for (const id of [...r.games]) {
        const g = this.db.games[id];
        if (g.status === 'live' && g.clock[this.#side(g)] <= now - g.turnAt) this.#flag(g);
      }
    }
  }

  #flag(g) {
    const s = this.#side(g);
    g.clock[s] = 0;
    // Raqibda yolg'iz shoh qolgan bo'lsa, vaqt tugashi durang
    const enemy = s === 'w' ? /[a-jl-z]/ : /[A-JL-Z]/;
    const canWin = enemy.test(g.fen.split(' ')[0]);
    this.#finish(g, canWin ? (s === 'w' ? '0-1' : '1-0') : '1/2-1/2', 'time');
  }

  move(player, id, { from, to, promotion } = {}) {
    const g = this.playerGame(player, id);
    if (g.status === 'paused') fail('O‘yin hakam tomonidan to‘xtatilgan');
    if (g.status !== 'live') fail('O‘yin davom etmayapti');
    const s = this.#side(g);
    if ((s === 'w' ? g.white : g.black) !== player.id) fail('Hozir raqibning navbati');
    const now = Date.now();
    if (now - g.turnAt >= g.clock[s]) { this.#flag(g); return g; }
    const c = this.#board(g);
    let m;
    try { m = c.move({ from: String(from), to: String(to), promotion: promotion ? String(promotion) : undefined }); }
    catch { fail('Bunday yurish mumkin emas'); }
    this.#charge(g, now);
    g.clock[s] += this.tournament(g.tid).increment * 1000;
    g.moves.push(m.san);
    g.fen = c.fen();
    g.last = [m.from, m.to];
    if (g.drawOffer && g.drawOffer !== s) g.drawOffer = null;
    if (c.isCheckmate()) this.#finish(g, s === 'w' ? '1-0' : '0-1', 'mate');
    else if (c.isStalemate()) this.#finish(g, '1/2-1/2', 'stalemate');
    else if (c.isInsufficientMaterial()) this.#finish(g, '1/2-1/2', 'material');
    else if (c.isThreefoldRepetition()) this.#finish(g, '1/2-1/2', 'repetition');
    else if (c.isDraw()) this.#finish(g, '1/2-1/2', 'fifty');
    else { this.store.save(); this.emit('game', g); }
    return g;
  }

  resign(player, id) {
    const g = this.playerGame(player, id);
    if (g.status !== 'live') fail('O‘yin davom etmayapti');
    this.#charge(g);
    this.#finish(g, g.white === player.id ? '0-1' : '1-0', 'resign');
    return g;
  }

  draw(player, id, action) {
    const g = this.playerGame(player, id);
    if (g.status !== 'live') fail('O‘yin davom etmayapti');
    const me = g.white === player.id ? 'w' : 'b';
    if (action === 'offer') {
      if (g.drawOffer && g.drawOffer !== me) return this.draw(player, id, 'accept');
      g.drawOffer = me;
    } else {
      if (!g.drawOffer || g.drawOffer === me) fail('Durang taklifi yo‘q');
      if (action === 'accept') {
        this.#charge(g);
        this.#finish(g, '1/2-1/2', 'agreement');
        return g;
      }
      g.drawOffer = null;
    }
    this.store.save();
    this.emit('game', g);
    return g;
  }

  #finish(g, result, reason) {
    Object.assign(g, { status: 'done', result, reason, turnAt: null, drawOffer: null });
    this.boards.delete(g.id);
    const t = this.tournament(g.tid);
    const r = t.rounds.find((x) => x.n === g.round);
    if (t.format === 'knockout' && result === '1/2-1/2') {
      // Durangda g'olib aniqlanmaydi: ranglar almashib qayta o'ynaladi, hakam boshlab beradi
      this.emit('game', this.#newGame(t, r, g.black, g.white, g.board));
    }
    this.#checkRound(t);
    this.emit('game', g);
    this.#changed(t);
  }

  #setPaused(g, paused) {
    if (paused) this.#charge(g);
    else g.startedAt ??= Date.now();
    Object.assign(g, { status: paused ? 'paused' : 'live', turnAt: paused ? null : Date.now() });
    this.emit('game', g);
  }

  pauseAll() {
    let n = 0;
    for (const g of Object.values(this.db.games)) if (g.status === 'live') { this.#setPaused(g, true); n++; }
    if (n) { this.store.save(); this.#allTournamentsChanged(); }
    return n;
  }
  liveCount() { return Object.values(this.db.games).filter((g) => g.status === 'live').length; }

  /** Hakam amallari: pause, resume (start), result, time */
  judgeAction(user, id, body) {
    const g = this.staffGame(user, id);
    const t = this.tournament(g.tid);
    const round = t.rounds.find((r) => r.n === g.round);
    if (round.status === 'paired') fail('Raund hali boshlanmagan');
    if (body.action === 'pause') {
      if (g.status !== 'live') fail('O‘yin davom etmayapti');
      this.#setPaused(g, true);
    } else if (body.action === 'resume') {
      if (g.status !== 'paused' && g.status !== 'pending') fail('O‘yin to‘xtatilmagan');
      this.#setPaused(g, false);
    } else if (body.action === 'time') {
      if (g.status === 'done') fail('O‘yin tugagan');
      const side = body.side === 'w' || body.side === 'b' ? body.side : fail('Tomon ko‘rsatilmagan');
      const sec = int(body.seconds, 'Soniya', -3600, 3600);
      this.#charge(g);
      g.clock[side] = Math.max(1000, g.clock[side] + sec * 1000);
      this.emit('game', g);
    } else if (body.action === 'result') {
      if (!RESULTS.includes(body.result)) fail('Natija noto‘g‘ri');
      if (t.status === 'finished' && user.role !== 'admin') fail('Yakunlangan turnir natijasini faqat administrator o‘zgartiradi', 403);
      if (g.status === 'done') {
        if (t.format === 'knockout') fail('Olimpiya tizimida tugagan o‘yin natijasini o‘zgartirib bo‘lmaydi');
        Object.assign(g, { result: body.result, reason: 'judge' });
        this.emit('game', g);
      } else {
        this.#charge(g);
        this.#finish(g, body.result, 'judge');
      }
    } else fail('Noma’lum amal');
    this.#changed(t);
    return g;
  }

  // ───── Ko'rinishlar (mijozga yuboriladigan) ─────

  gameView(g) {
    const clock = { ...g.clock };
    const turn = this.#side(g);
    if (g.status === 'live') clock[turn] = Math.max(0, clock[turn] - Math.max(0, Date.now() - g.turnAt));
    const t = this.tournament(g.tid);
    return {
      id: g.id, tid: g.tid, tournament: t.name, round: g.round, board: g.board, increment: t.increment,
      white: this.brief(g.white), black: this.brief(g.black),
      fen: g.fen, moves: g.moves, last: g.last, turn, clock,
      status: g.status, result: g.result, reason: g.reason, drawOffer: g.drawOffer, startedAt: g.startedAt ?? null,
    };
  }

  #rowView(g) {
    return {
      id: g.id, board: g.board, white: this.brief(g.white), black: this.brief(g.black),
      status: g.status, result: g.result, reason: g.reason, moves: g.moves.length,
    };
  }

  /** Hozir o'ynalayotgan (yoki to'xtatib turilgan) o'yinlar, taxtasi bilan */
  liveGames(user) {
    return this.db.tournaments.filter((t) => this.canJudge(user, t))
      .flatMap((t) => this.games(t).filter((g) => g.status === 'live' || g.status === 'paused').map((g) => this.gameView(g)));
  }

  /** Barcha turnirlardagi o'yinlar: avval ketayotganlari, keyin yangilari */
  allGames(user) {
    const order = { live: 0, paused: 0, pending: 1, done: 2 };
    return this.db.tournaments.filter((t) => this.canJudge(user, t))
      .flatMap((t) => this.games(t).map((g) => ({ ...this.#rowView(g), tid: t.id, tournament: t.name, round: g.round, startedAt: g.startedAt ?? null })))
      .sort((a, b) => order[a.status] - order[b.status] || (b.startedAt ?? 0) - (a.startedAt ?? 0) || a.board - b.board);
  }

  tournamentSummary(t) {
    return {
      id: t.id, name: t.name, format: t.format, status: t.status, minutes: t.minutes, increment: t.increment,
      openReg: t.openReg, count: t.players.length, round: t.rounds.length, total: t.total,
    };
  }

  tournamentView(t) {
    return {
      ...this.tournamentSummary(t),
      players: t.players.map((id) => ({ ...this.brief(id), withdrawn: t.withdrawn.includes(id) })),
      rounds: t.rounds.map((r) => ({
        n: r.n, status: r.status, byes: r.byes.map((id) => this.brief(id)),
        games: r.games.map((id) => this.#rowView(this.db.games[id])),
      })),
      standings: this.standings(t).map(({ id, rank, points, wins, draws, losses, byes, buchholz, sb }) => ({
        ...this.brief(id), rank, points, wins, draws, losses, byes, buchholz, sb, withdrawn: t.withdrawn.includes(id),
      })),
    };
  }

  staffTournamentView(t) {
    return {
      ...this.tournamentView(t), judges: t.judges, roundsWanted: t.roundsWanted,
      judgeNames: t.judges.map((id) => this.db.users.find((u) => u.id === id)?.name).filter(Boolean),
      pairBlock: this.pairBlock(t),
    };
  }

  playerState(player) {
    const visible = this.db.tournaments.filter((t) => t.players.includes(player.id) || (t.status === 'draft' && t.openReg));
    return {
      player: this.brief(player.id),
      tournaments: visible.map((t) => ({ ...this.tournamentSummary(t), joined: t.players.includes(player.id) })),
      games: Object.values(this.db.games)
        .filter((g) => g.status !== 'done' && (g.white === player.id || g.black === player.id))
        .map((g) => this.gameView(g)),
    };
  }

  playerTournament(player, id) {
    const t = this.tournament(id);
    if (!t.players.includes(player.id) && !(t.status === 'draft' && t.openReg)) fail('Turnir sizga ochiq emas', 403);
    return this.tournamentView(t);
  }
}
