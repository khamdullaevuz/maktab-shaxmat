import { Chess } from '/vendor/chess.js';
import { Board, GameView, movesList, tookView } from './board.js';
import { LEVELS } from './engine.js';
import { FORMAT, STATUS, action, api, confirmBox, connect, copyText, gamesTable, h, lazy, pill, standingsTable, toast } from './lib.js';
import { toPgn } from './pgn.js';

const app = document.getElementById('app');
let state = null;      // /player/state javobi
let stop = null;       // WebSocket ulanishini yopish
let view = null;       // { name, destroy?, onGame?, refresh? }
let online = true;

const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

// ───── Kirish ─────

function showLogin(message = '') {
  stop?.(); stop = null; state = null;
  view?.destroy?.(); view = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const error = h('p', { class: 'form-error', role: 'alert' });
  const pin = h('input', {
    class: 'pin', name: 'pin', inputmode: 'numeric', autocomplete: 'off', maxlength: 6, pattern: '[0-9]{6}', required: true,
    'aria-label': 'PIN kod', placeholder: '••••••', oninput: () => { pin.value = pin.value.replace(/\D/g, ''); },
  });
  app.replaceChildren(h('main', { class: 'login' },
    h('div', { class: 'login-box' },
      h('img', { src: '/icon.svg', alt: '', width: 56, height: 56 }),
      h('h1', null, 'Maktab shaxmat turniri'),
      h('p', { class: 'muted' }, 'O‘qituvchingiz bergan 6 xonali PIN kodni kiriting.'),
      h('form', {
        async onsubmit(e) {
          e.preventDefault();
          error.textContent = '';
          try { await api('POST', '/player/login', { pin: pin.value }); await boot(); } catch (err) { error.textContent = err.message; pin.select(); }
        },
      }, pin, error, h('button', { class: 'btn primary big' }, 'Kirish')),
      h('a', { href: '/admin', class: 'muted' }, 'Administrator yoki hakam sifatida kirish'))));
  error.textContent = message;
  pin.focus();
}

/** QR koddan kirish: manzil oxirida #pin=123456 keladi */
async function loginFromLink() {
  const pin = /^#pin=(\d{6})$/.exec(location.hash)?.[1];
  if (!pin) return false;
  history.replaceState(null, '', '/'); // PIN brauzer tarixida qolmasin
  try { await api('POST', '/player/login', { pin }); } catch (e) { showLogin(e.message); return true; }
  await boot();
  return true;
}

async function boot() {
  try { state = await api('GET', '/player/state'); } catch (e) {
    if (e.status === 401) showLogin();
    else { app.replaceChildren(h('main', { class: 'login' }, h('p', null, e.message), action('Qayta urinish', boot, 'primary'))); }
    return;
  }
  stop?.();
  stop = connect('player', {
    onOpen: refresh,
    onStatus: (ok) => { online = ok; document.querySelector('.offline')?.toggleAttribute('hidden', ok); },
    onMessage: (m) => {
      if (m.type === 'game') onGame(m.game);
      else refreshSoon();
    },
  });
  render();
}

async function refresh() {
  try { state = await api('GET', '/player/state'); } catch (e) { if (e.status === 401) showLogin(); return; }
  view?.refresh?.();
}
const refreshSoon = lazy(refresh);

function onGame(g) {
  if (!state) return;
  const known = state.games.find((x) => x.id === g.id);
  state.games = state.games.filter((x) => x.id !== g.id);
  if (g.status !== 'done') state.games.push(g);
  view?.onGame?.(g);
  // Raund boshlansa, o'yinchi qayerda bo'lsa ham o'yiniga o'tadi
  if (g.status === 'live' && g.moves.length === 0 && (!known || known.status === 'pending') && view?.gameId !== g.id) {
    toast(`O‘yin boshlandi: ${g.tournament}, ${g.round}-raund`, 'good');
    go(`#/game/${g.id}`);
  }
}

// ───── Sahifalar ─────

function shell(back, ...content) {
  return [
    h('header', { class: 'bar' },
      back ? h('a', { class: 'btn quiet', href: '#/' }, '← Bosh sahifa') : h('span', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '', width: 28, height: 28 }), 'Maktab shaxmat'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'who' }, state.player.name, state.player.cls && h('small', null, state.player.cls)),
      action('Chiqish', async () => { await api('POST', '/player/logout'); showLogin(); }, 'quiet')),
    h('div', { class: 'offline', hidden: online }, 'Server bilan aloqa uzildi. Qayta ulanmoqda…'),
    h('main', { class: 'page' }, content),
  ];
}

function render() {
  if (!state) return;
  view?.destroy?.();
  const [, page, id] = location.hash.split('/');
  if (page === 'game' && id) view = gamePage(id);
  else if (page === 't' && id) view = tournamentPage(id);
  else if (page === 'bot') view = botPage();
  else view = homePage();
}
window.addEventListener('hashchange', async () => { if (!(await loginFromLink())) render(); });

function homePage() {
  const draw = () => {
    const mine = state.tournaments.filter((t) => t.joined), open = state.tournaments.filter((t) => !t.joined);
    const card = (t) => h('article', { class: 'row-card' },
      h('div', null, h('h3', null, t.name),
        h('p', { class: 'muted' }, `${FORMAT[t.format]}, ${t.minutes} daqiqa${t.increment ? ` + ${t.increment} soniya` : ''}, ${t.count} o‘yinchi`)),
      pill(t.status === 'running' ? `${t.round}/${t.total}-raund` : STATUS[t.status], t.status),
      t.joined && t.status !== 'draft' && h('a', { class: 'btn', href: `#/t/${t.id}` }, 'Jadval'),
      t.status === 'draft' && t.openReg && (t.joined
        ? action('Ishtirokni bekor qilish', () => api('POST', `/player/tournaments/${t.id}/leave`).then(refresh), 'quiet')
        : action('Qatnashaman', () => api('POST', `/player/tournaments/${t.id}/join`).then(refresh), 'primary')));
    app.replaceChildren(...shell(false,
      h('h1', null, `Salom, ${state.player.name}!`),
      state.games.map((g) => {
        const white = g.white.id === state.player.id;
        return h('a', { class: `now ${g.status}`, href: `#/game/${g.id}` },
          h('div', null, h('strong', null, g.status === 'pending' ? 'Keyingi raqibingiz' : 'O‘yiningiz davom etmoqda'),
            h('span', null, `${(white ? g.black : g.white).name}, siz ${white ? 'oq' : 'qora'} bilan o‘ynaysiz, ${g.board}-taxta`)),
          h('span', { class: 'btn' }, g.status === 'pending' ? 'Taxtaga o‘tish' : 'O‘yinga qaytish'));
      }),
      h('section', null, h('h2', null, 'Turnirlarim'),
        mine.length ? mine.map(card) : h('p', { class: 'muted' }, 'Siz hali turnirga qo‘shilmagansiz.')),
      open.length > 0 && h('section', null, h('h2', null, 'Ro‘yxatdan o‘tish ochiq'), open.map(card)),
      h('section', { class: 'bot-invite' },
        h('div', null, h('h2', null, 'Kompyuterga qarshi mashq'), h('p', { class: 'muted' }, 'To‘rtta daraja bor. Mashq natijasi turnirga ta’sir qilmaydi.')),
        h('a', { class: 'btn primary', href: '#/bot' }, 'O‘ynash'))));
  };
  draw();
  return { refresh: draw, onGame: draw };
}

function tournamentPage(id) {
  let alive = true;
  const load = async () => {
    try {
      const t = await api('GET', `/player/tournaments/${id}`);
      if (!alive) return;
      const r = t.rounds.at(-1);
      app.replaceChildren(...shell(true,
        h('h1', null, t.name), h('p', { class: 'muted' }, `${FORMAT[t.format]} tizimi, ${STATUS[t.status].toLowerCase()}`),
        r && h('section', null, h('h2', null, `${r.n}-raund`), gamesTable(r, { me: state.player.id })),
        h('section', null, h('h2', null, 'Jadval'), standingsTable(t, state.player.id))));
    } catch (e) { if (alive) app.replaceChildren(...shell(true, h('p', null, e.message))); }
  };
  app.replaceChildren(...shell(true, h('p', { class: 'muted' }, 'Yuklanmoqda…')));
  load();
  return { refresh: load, destroy: () => { alive = false; } };
}

function gamePage(id) {
  let gv = null, alive = true;
  const send = async (path, body) => update(await api('POST', `/player/games/${id}/${path}`, body));
  const load = async () => {
    try { update(await api('GET', `/player/games/${id}`)); } catch (e) {
      if (alive && !gv) app.replaceChildren(...shell(true, h('p', null, e.message)));
    }
  };

  function update(g) {
    if (!alive) return;
    if (gv && gv.game.moves.length > g.moves.length) return; // eskirgan javob
    if (!gv) {
      gv = new GameView({
        side: g.white.id === state.player.id ? 'w' : 'b',
        onMove: (m) => send('move', m).catch((e) => { toast(e.message, 'bad'); load(); }),
      });
      app.replaceChildren(...shell(true, h('p', { class: 'muted game-title' }, `${g.tournament}, ${g.round}-raund, ${g.board}-taxta`), gv.el));
    }
    gv.update(g);
    const enemy = gv.side === 'w' ? 'b' : 'w';
    gv.controls.replaceChildren(...(g.status === 'live' ? [
      g.drawOffer === enemy
        ? h('div', { class: 'offer' }, h('span', null, 'Raqib durang taklif qildi'),
          action('Roziman', () => send('draw', { action: 'accept' }), 'primary'), action('Rad etish', () => send('draw', { action: 'decline' })))
        : g.drawOffer ? h('span', { class: 'muted' }, 'Durang taklifi yuborildi') : action('Durang taklif qilish', () => send('draw', { action: 'offer' })),
      action('Taslim bo‘lish', async () => {
        if (await confirmBox('Taslim bo‘lasizmi?', 'O‘yin mag‘lubiyat bilan tugaydi.', 'Taslim bo‘lish', true)) await send('resign');
      }, 'danger-quiet'),
    ] : g.status === 'done' ? [h('a', { class: 'btn primary', href: `#/t/${g.tid}` }, 'Turnir jadvalini ko‘rish'),
      action('PGN nusxalash', () => copyText(toPgn(g), 'PGN nusxalandi'))] : []));
  }

  app.replaceChildren(...shell(true, h('p', { class: 'muted' }, 'Yuklanmoqda…')));
  load();
  return { gameId: id, refresh: load, onGame: (g) => g.id === id && update(g), destroy: () => { alive = false; gv?.destroy(); } };
}

// ───── Kompyuterga qarshi ─────

function botPage() {
  const busy = () => state.games.find((g) => g.status !== 'pending');
  if (busy()) {
    app.replaceChildren(...shell(true, h('p', null, 'Turnir o‘yini davom etayotganda mashq yopiq.'), h('a', { class: 'btn primary', href: `#/game/${busy().id}` }, 'O‘yinga qaytish')));
    return {};
  }
  const key = `bot-${state.player.id}`;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* buzilgan yozuv */ }
  let worker = null, request = 0, thinking = false;
  const chess = new Chess();
  const fens = [chess.fen()];
  const persist = () => localStorage.setItem(key, JSON.stringify(saved));

  function setup() {
    kill();
    app.replaceChildren(...shell(true, h('form', {
      class: 'bot-setup', onsubmit(e) {
        e.preventDefault();
        const f = new FormData(e.target);
        const color = f.get('color') === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : f.get('color');
        saved = { level: Number(f.get('level')), color, moves: [], over: null };
        persist();
        play();
      },
    },
    h('h1', null, 'Kompyuterga qarshi'),
    h('fieldset', null, h('legend', null, 'Daraja'), h('div', { class: 'choices' }, LEVELS.map((l) => h('label', null, h('input', { type: 'radio', name: 'level', value: l.id, checked: l.id === (saved?.level ?? 1) }), h('span', null, l.title))))),
    h('fieldset', null, h('legend', null, 'Rangingiz'), h('div', { class: 'choices' }, [['w', 'Oq'], ['b', 'Qora'], ['r', 'Tasodifiy']].map(([v, l]) => h('label', null, h('input', { type: 'radio', name: 'color', value: v, checked: v === (saved?.color ?? 'w') }), h('span', null, l))))),
    h('button', { class: 'btn primary big' }, 'O‘yinni boshlash'))));
  }

  function kill() { worker?.terminate(); worker = null; request++; thinking = false; }

  function play() {
    chess.reset();
    fens.length = 1;
    try { for (const m of saved.moves) { chess.move(m); fens.push(chess.fen()); } } catch { saved = null; setup(); return; }
    const board = new Board((m) => { chess.move(m); push(); });
    const status = h('div', { class: 'game-status live', role: 'status' });
    const enemy = saved.color === 'w' ? 'b' : 'w', took = { w: h('div', { class: 'took' }), b: h('div', { class: 'took' }) };
    const seat = (name, c, row) => h('div', { class: 'seat' }, h('div', { class: 'seat-who' }, h('div', { class: 'seat-name' }, h('i', { class: `disc ${c}` }), name), row));
    const moves = h('ol', { class: 'moves' }), controls = h('div', { class: 'controls' });
    app.replaceChildren(...shell(true, h('p', { class: 'muted game-title' }, `Kompyuter: ${LEVELS.find((l) => l.id === saved.level)?.title}`),
      h('section', { class: 'game' }, h('div', { class: 'table-side' }, seat('Kompyuter', enemy, took[enemy]), board.el, seat('Siz', saved.color, took[saved.color])), h('div', { class: 'sheet' }, status, moves, controls))));

    const push = () => {
      saved.moves = chess.history();
      fens.push(chess.fen());
      persist();
      draw();
    };
    const result = () => {
      if (saved.over) return 'Siz taslim bo‘ldingiz';
      if (chess.isCheckmate()) return chess.turn() === saved.color ? 'Mot. Kompyuter yutdi' : 'Mot. Siz yutdingiz!';
      if (chess.isStalemate()) return 'Durang: pat';
      if (chess.isDraw()) return 'Durang';
      return null;
    };
    const undo = () => {
      kill();
      const n = chess.turn() === saved.color ? 2 : 1;
      if (chess.history().length < n) return;
      for (let i = 0; i < n; i++) { chess.undo(); fens.pop(); }
      saved.moves = chess.history();
      saved.over = null;
      persist();
      draw();
    };
    const draw = () => {
      const end = result(), mine = chess.turn() === saved.color;
      const line = chess.history({ verbose: true }), last = line.at(-1);
      for (const c of ['w', 'b']) took[c].replaceChildren(...tookView(c, line, chess.fen()));
      board.set({ fen: chess.fen(), orientation: saved.color, last: last && [last.from, last.to], movable: !end && mine ? saved.color : null });
      status.className = `game-status ${end ? 'done' : 'live'}`;
      status.textContent = end ?? (mine ? 'Sizning navbatingiz' : 'Kompyuter o‘ylamoqda…');
      moves.replaceChildren(...(saved.moves.length ? movesList(saved.moves) : [h('li', { class: 'empty' }, 'Hali yurish qilinmadi')]));
      moves.scrollTop = moves.scrollHeight;
      controls.replaceChildren(
        ...(saved.moves.length > (saved.color === 'b' ? 1 : 0) && !saved.over ? [action('Yurishni qaytarish', undo)] : []),
        ...(end ? [] : [action('Taslim bo‘lish', async () => {
          if (await confirmBox('Taslim bo‘lasizmi?', null, 'Taslim bo‘lish', true)) { kill(); saved.over = 'resign'; persist(); draw(); }
        }, 'danger-quiet')]),
        action('Yangi o‘yin', async () => {
          if (end || !saved.moves.length || await confirmBox('Yangi o‘yin boshlansinmi?', 'Joriy mashq o‘yini o‘chadi.', 'Yangi o‘yin')) setup();
        }, end ? 'primary' : ''));
      if (!end && !mine) think();
    };
    const think = () => {
      if (thinking) return;
      thinking = true;
      worker ??= new Worker('/bot-worker.js', { type: 'module' });
      const id = ++request, t0 = performance.now();
      worker.onerror = () => { kill(); status.textContent = 'Kompyuter raqib ishga tushmadi. Brauzerni yangilang'; };
      worker.onmessage = ({ data }) => {
        if (data.id !== id) return;
        setTimeout(() => {
          if (id !== request) return;
          thinking = false;
          chess.move(data.move);
          push();
        }, Math.max(0, 450 - (performance.now() - t0)));
      };
      worker.postMessage({ id, fen: chess.fen(), level: saved.level, fens });
    };
    draw();
  }

  if (saved?.moves && !saved.over) play(); else setup();
  return { destroy: kill };
}

if (!(await loginFromLink())) boot();
