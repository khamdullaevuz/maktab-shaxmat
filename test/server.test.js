import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { WebSocket } from 'ws';
import { Core } from '../server/core.js';
import { ChessServer } from '../server/server.js';
import { roundRobinPair, swissPair, standings } from '../server/pairing.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shaxmat-'));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
const T = { name: 'Kubok', minutes: 10, increment: 5, openReg: true, judges: [] };

function setup(t, n, extra) {
  const core = new Core(path.join(tmp(), 'baza.json'));
  t.after(() => core.close());
  const players = core.addPlayers(Array.from({ length: n }, (_, i) => ({ name: `O'yinchi ${i + 1}`, cls: '7-A' })));
  const id = core.saveTournament(null, { ...T, ...extra });
  core.addEntrants(id, players.map((p) => p.id));
  return { core, players, id, t: core.tournament(id) };
}
const ADMIN = { id: 'a', role: 'admin' };
const P = (id) => ({ id });
function playAll(core, id, pick) {
  const t = core.tournament(id);
  core.startTournament(id);
  for (;;) {
    core.startRound(id);
    const r = t.rounds.at(-1);
    for (let i = 0; i < r.games.length; i++) {
      const g = core.game(r.games[i]);
      if (g.status === 'pending') core.judgeAction(ADMIN, g.id, { action: 'resume' });
      core.judgeAction(ADMIN, g.id, { action: 'result', result: pick(g) });
    }
    assert.equal(r.status, 'done');
    if (core.pairBlock(t)) break;
    core.pairRound(id);
  }
  core.finishTournament(id);
  return t;
}
const rnd = () => ['1-0', '0-1', '1/2-1/2'][Math.floor(Math.random() * 3)];

test('shveytsariya: takror uchrashuv yo\'q, ranglar muvozanatda, bye bir martadan', (t) => {
  for (const n of [8, 13, 30, 101]) {
    const { core, id } = setup(t, n, { format: 'swiss' });
    const tr = playAll(core, id, rnd);
    const seen = new Set();
    for (const g of core.games(tr)) {
      const k = [g.white, g.black].sort().join();
      assert.ok(!seen.has(k), `takror n=${n}`);
      seen.add(k);
    }
    const byes = tr.rounds.flatMap((r) => r.byes);
    assert.equal(new Set(byes).size, byes.length);
    for (const r of tr.rounds) assert.equal(r.games.length * 2 + r.byes.length, n);
    for (const row of core.standings(tr)) {
      const diff = row.colors.reduce((s, c) => s + (c === 'w' ? 1 : -1), 0);
      assert.ok(Math.abs(diff) <= 3, `rang farqi ${diff}`);
    }
  }
});

test('shveytsariya: raundlar ko\'p bo\'lsa ham juftlash osilib qolmaydi', () => {
  for (const [n, rounds] of [[4, 3], [6, 5], [7, 7], [10, 9], [200, 11]]) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const games = [], byes = [];
    const t0 = Date.now();
    for (let r = 0; r < rounds; r++) {
      const { pairs, bye } = swissPair(standings(ids, games, byes));
      assert.equal(pairs.length, Math.floor(n / 2));
      if (bye) byes.push(bye);
      for (const [white, black] of pairs) games.push({ white, black, result: rnd() });
    }
    assert.ok(Date.now() - t0 < 10000, `${n}: ${Date.now() - t0} ms`);
  }
});

test('aylanma: har kim har kim bilan bir marta', () => {
  for (const n of [2, 3, 6, 9]) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const seen = new Set();
    for (let r = 1; r <= (n % 2 ? n : n - 1); r++) for (const p of roundRobinPair(ids, r).pairs) seen.add(p.sort().join());
    assert.equal(seen.size, n * (n - 1) / 2);
  }
});

test('olimpiya: durangda qayta o\'yin, yagona g\'olib', (t) => {
  for (const n of [2, 5, 8, 11]) {
    const { core, id } = setup(t, n, { format: 'knockout' });
    const tr = playAll(core, id, rnd);
    const decisive = core.games(tr).filter((g) => g.result !== '1/2-1/2').length;
    assert.equal(decisive, n - 1);
    const table = core.standings(tr);
    assert.equal(table.filter((r) => r.rank === 1).length, 1);
    assert.equal(table[0].points, tr.rounds.length);
  }
});

test('o\'yin: navbat, qonunsiz yurish, soat, mot, durang taklifi', (t) => {
  const { core, id, t: tr } = setup(t, 2, { format: 'round' });
  core.startTournament(id);
  const g = core.game(tr.rounds[0].games[0]);
  const [w, b] = [P(g.white), P(g.black)];
  assert.throws(() => core.move(w, g.id, { from: 'f2', to: 'f3' }), /davom etmayapti/);
  core.startRound(id);
  assert.throws(() => core.move(b, g.id, { from: 'e7', to: 'e5' }), /navbat/);
  assert.throws(() => core.move(w, g.id, { from: 'e2', to: 'e5' }), /mumkin emas/);
  assert.throws(() => core.move(P('x'), g.id, {}), /Bu sizning/);
  g.turnAt -= 5000;
  core.move(w, g.id, { from: 'f2', to: 'f3' });
  assert.ok(Math.abs(g.clock.w - 600000) < 100, String(g.clock.w));
  core.draw(b, g.id, 'offer');
  assert.throws(() => core.draw(b, g.id, 'accept'), /taklifi/);
  core.draw(w, g.id, 'decline');
  core.judgeAction(ADMIN, g.id, { action: 'pause' });
  assert.throws(() => core.move(b, g.id, { from: 'e7', to: 'e5' }), /to‘xtatilgan/);
  core.judgeAction(ADMIN, g.id, { action: 'resume' });
  core.move(b, g.id, { from: 'e7', to: 'e5' });
  core.move(w, g.id, { from: 'g2', to: 'g4' });
  core.move(b, g.id, { from: 'd8', to: 'h4' });
  assert.deepEqual([g.status, g.result, g.reason], ['done', '0-1', 'mate']);
  assert.equal(tr.rounds[0].status, 'done');
});

test('vaqt tugasa mag\'lubiyat, yolg\'iz shohga qarshi — durang', async (t) => {
  for (const [fen, want] of [[null, '0-1'], ['4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1', '1/2-1/2']]) {
    const { core, id, t: tr } = setup(t, 2, { format: 'round' });
    core.startTournament(id); core.startRound(id);
    const g = core.game(tr.rounds[0].games[0]);
    if (fen) g.fen = fen;
    g.clock.w = 50;
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual([g.result, g.reason], [want, 'time']);
  }
});

test('qayta ishga tushganda o\'yin pauzada tiklanadi', (t) => {
  const { core, id, t: tr } = setup(t, 2, { format: 'round' });
  core.startTournament(id); core.startRound(id);
  const g = core.game(tr.rounds[0].games[0]);
  core.move(P(g.white), g.id, { from: 'e2', to: 'e4' });
  core.store.flush(); // to'satdan o'chish: close() chaqirilmaydi
  const again = new Core(core.store.file);
  t.after(() => again.close());
  const g2 = again.game(g.id);
  assert.equal(g2.status, 'paused');
  again.judgeAction(ADMIN, g.id, { action: 'resume' });
  again.move(P(g.black), g.id, { from: 'e7', to: 'e5' });
  assert.deepEqual(g2.moves, ['e4', 'e5']);
});

test('chiqib ketgan o\'yinchi: joriy o\'yin boy beriladi, keyin juftlanmaydi', (t) => {
  for (const format of ['swiss', 'round', 'knockout']) {
    const { core, id, t: tr } = setup(t, 6, { format });
    core.startTournament(id); core.startRound(id);
    const out = core.game(tr.rounds[0].games[0]).white;
    core.removeEntrant(id, out);
    for (const gid of [...tr.rounds[0].games]) if (core.game(gid).status !== 'done') core.judgeAction(ADMIN, gid, { action: 'result', result: '1-0' });
    core.pairRound(id);
    assert.ok(!core.games(tr).filter((g) => g.round === 2).some((g) => [g.white, g.black].includes(out)));
    assert.ok(!tr.rounds[1].byes.includes(out));
  }
});

test('HTTP: huquqlar, PIN, WebSocket, port almashtirish', async (t) => {
  const srv = new ChessServer(tmp());
  t.after(() => srv.close());
  await srv.core.setAdmin('Admin', 'maxfiy123');
  const [p1, p2] = [await freePort(), await freePort()];
  await srv.start(p1);
  const call = async (method, url, body, cookie = '') => {
    const r = await fetch(`http://127.0.0.1:${srv.port}/api${url}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  assert.equal((await call('POST', '/staff/login', { login: 'admin', password: 'xato' })).status, 401);
  const admin = (await call('POST', '/staff/login', { login: 'admin', password: 'maxfiy123' })).cookie;
  await call('POST', '/staff/judges', { name: 'Hakam', login: 'hakam', password: 'hakam123' }, admin);
  const [j] = (await call('GET', '/staff/judges', null, admin)).body;
  const made = (await call('POST', '/staff/players', { players: [{ name: 'Ali', cls: '5-A' }, { name: 'Vali', cls: '5-B' }] }, admin)).body;
  assert.match(made[0].pin, /^\d{6}$/);
  const mk = (judges) => call('POST', '/staff/tournaments', { ...T, format: 'swiss', judges }, admin);
  const t1 = (await mk([j.id])).body.id, t2 = (await mk([])).body.id;

  const judge = (await call('POST', '/staff/login', { login: 'hakam', password: 'hakam123' })).cookie;
  assert.deepEqual((await call('GET', '/staff/tournaments', null, judge)).body.map((x) => x.id), [t1]);
  assert.equal((await call('GET', `/staff/tournaments/${t2}`, null, judge)).status, 403);
  for (const [m, u] of [['GET', '/staff/players'], ['GET', '/staff/judges'], ['POST', `/staff/tournaments/${t1}/start`], ['DELETE', `/staff/tournaments/${t1}`]]) {
    assert.equal((await call(m, u, m === 'GET' ? null : {}, judge)).status, 403, u);
  }

  const cookies = [];
  for (const p of made) {
    const c = (await call('POST', '/player/login', { pin: p.pin })).cookie;
    cookies.push(c);
    assert.equal((await call('POST', `/player/tournaments/${t1}/join`, {}, c)).status, 200);
  }
  assert.equal((await call('GET', '/staff/players', null, cookies[0])).status, 401);
  const text = JSON.stringify((await call('GET', `/player/tournaments/${t1}`, null, cookies[0])).body);
  assert.ok(!text.includes(made[1].pin), 'PIN boshqalarga ko\'rinmasin');

  const ws = new WebSocket(`ws://127.0.0.1:${p1}/ws?as=player`, { headers: { cookie: cookies[0], origin: `http://127.0.0.1:${p1}` } });
  const got = [];
  ws.on('message', (d) => got.push(JSON.parse(d)));
  await new Promise((r, x) => { ws.on('open', r); ws.on('error', x); });
  const evil = new WebSocket(`ws://127.0.0.1:${p1}/ws?as=player`, { headers: { cookie: cookies[0], origin: 'http://evil.test' } });
  await new Promise((r) => evil.on('error', r));

  await call('POST', `/staff/tournaments/${t1}/start`, {}, admin);
  await call('POST', `/staff/tournaments/${t1}/start-round`, {}, admin);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(got.some((m) => m.type === 'game' && m.game.status === 'live'));
  const gid = got.find((m) => m.type === 'game').game.id;
  assert.equal((await call('POST', `/staff/games/${gid}`, { action: 'pause' }, judge)).body.status, 'paused');

  assert.deepEqual((await call('GET', '/staff/games', null, judge)).body.map((g) => [g.id, g.tid]), [[gid, t1]]);
  assert.deepEqual((await call('GET', '/staff/live', null, judge)).body.map((g) => [g.id, g.status, g.fen.split(' ')[1]]), [[gid, 'paused', 'w']]);
  await call('PUT', `/staff/tournaments/${t1}`, { ...T, format: 'swiss', judges: [] }, admin);
  assert.deepEqual((await call('GET', '/staff/games', null, judge)).body, [], 'begona turnir o\'yini ko\'rinmasin');
  assert.deepEqual((await call('GET', '/staff/live', null, judge)).body, []);
  for (const p of ['/staff/games', '/staff/live']) assert.equal((await call('GET', p, null, cookies[0])).status, 401);
  for (const [f, type] of [['stockfish-19-lite-single.wasm', 'application/wasm'], ['stockfish-19-lite-single.js', 'text/javascript'], ['qrcode.js', 'text/javascript'], ['chess.js', 'text/javascript']]) {
    const r = await fetch(`http://127.0.0.1:${p1}/vendor/${f}`);
    assert.equal(r.status, 200, f);
    assert.ok(r.headers.get('content-type').startsWith(type), f);
    await r.arrayBuffer();
  }

  // Port band bo'lsa eski server ishlashda davom etadi
  const busy = net.createServer().listen(p2, '0.0.0.0');
  await new Promise((r) => busy.on('listening', r));
  await assert.rejects(srv.start(p2), /band/);
  assert.equal(srv.port, p1);
  await new Promise((r) => busy.close(r));
  await srv.start(p2);
  assert.equal((await call('GET', '/player/state', null, cookies[0])).status, 200);
  await assert.rejects(fetch(`http://127.0.0.1:${p1}/`));
  await assert.rejects(srv.start(80), /1024/);

  for (const bad of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json']) assert.equal((await fetch(`http://127.0.0.1:${p2}${bad}`)).status, 404);
  let last;
  for (let i = 0; i < 11; i++) last = await call('POST', '/player/login', { pin: '000000' });
  assert.equal(last.status, 429);
});
