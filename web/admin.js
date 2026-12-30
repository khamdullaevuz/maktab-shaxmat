import qrcode from '/vendor/qrcode.js';
import { GameView } from './board.js';
import {
  FORMAT, STATUS, action, api, confirmBox, connect, copyText, field, formBox, gamesTable, h, lazy, person, pill, reasonText, resultText, standingsTable, toast,
} from './lib.js';
import { qrSvg } from './qr.js';
import { LiveBoards } from './live.js';
import { toPgn } from './pgn.js';
import { Review } from './review.js';

const app = document.getElementById('app');
let me = null, stop = null, view = null, connected = true;
let online = new Set();
let cameFrom = null;   // o'yindan qaysi ro'yxatga qaytish
const isAdmin = () => me?.role === 'admin';
const input = (name, value = '', props = {}) => h('input', { name, value, autocomplete: 'off', ...props });
const secret = (name, props) => h('input', { name, type: 'password', autocomplete: 'new-password', minlength: 6, ...props });

// ───── Kirish ─────

function showLogin() {
  stop?.(); stop = null; me = null;
  view?.destroy?.(); view = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const error = h('p', { class: 'form-error', role: 'alert' });
  const login = h('input', { name: 'login', autocomplete: 'username', required: true, autocapitalize: 'none' });
  app.replaceChildren(h('main', { class: 'login' }, h('div', { class: 'login-box' },
    h('img', { src: '/icon.svg', alt: '', width: 56, height: 56 }),
    h('h1', null, 'Boshqaruv paneli'),
    h('form', {
      async onsubmit(e) {
        e.preventDefault();
        error.textContent = '';
        try { await api('POST', '/staff/login', Object.fromEntries(new FormData(e.target))); await boot(); } catch (err) { error.textContent = err.message; }
      },
    }, field('Login', login), field('Parol', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    error, h('button', { class: 'btn primary big' }, 'Kirish')),
    h('a', { href: '/', class: 'muted' }, 'O‘yinchi sifatida PIN bilan kirish'))));
  login.focus();
}

async function boot() {
  try { me = await api('GET', '/staff/me'); } catch (e) {
    if (e.status === 401) showLogin();
    else app.replaceChildren(h('main', { class: 'login' }, h('p', null, e.message), action('Qayta urinish', boot, 'primary')));
    return;
  }
  stop?.();
  stop = connect('staff', {
    onOpen: () => api('GET', '/staff/me').then(() => view?.refresh?.()).catch((e) => { if (e.status === 401) showLogin(); }),
    onStatus: (ok) => { connected = ok; document.querySelector('.offline')?.toggleAttribute('hidden', ok); },
    onMessage: (m) => {
      if (m.type === 'online') { online = new Set(m.ids); view?.onOnline?.(); }
      else if (m.type === 'game') view?.onGame?.(m.game);
      else view?.changed?.(m);
    },
  });
  render();
}

function shell(active, ...content) {
  const link = (id, label) => h('a', { href: `#/${id}`, 'aria-current': id === active ? 'page' : null }, label);
  return [
    h('header', { class: 'bar' },
      h('a', { class: 'brand', href: '#/', title: 'Jonli o‘yinlar', 'aria-current': active === '' ? 'page' : null }, h('img', { src: '/icon.svg', alt: '', width: 28, height: 28 }), 'Boshqaruv'),
      h('nav', null, link('tournaments', 'Turnirlar'), link('games', 'O‘yinlar'), isAdmin() && link('players', 'O‘yinchilar'), isAdmin() && link('judges', 'Hakamlar')),
      h('span', { class: 'spacer' }),
      h('span', { class: 'who' }, me.name, h('small', null, isAdmin() ? 'administrator' : 'hakam')),
      h('button', { class: 'btn quiet', onclick: passwordBox }, 'Parol'),
      action('Chiqish', async () => { await api('POST', '/staff/logout'); showLogin(); }, 'quiet')),
    h('div', { class: 'offline', hidden: connected }, 'Server bilan aloqa uzildi. Qayta ulanmoqda…'),
    h('main', { class: 'page wide' }, content),
  ];
}

function passwordBox() {
  formBox('Parolni almashtirish', [
    field('Joriy parol', h('input', { name: 'old', type: 'password', autocomplete: 'current-password', required: true })),
    field('Yangi parol', secret('password', { required: true }), 'Kamida 6 ta belgi. Saqlangach qaytadan kirasiz.'),
  ], 'Saqlash', async (f) => { await api('POST', '/staff/password', Object.fromEntries(f)); toast('Parol almashtirildi', 'good'); setTimeout(showLogin); }, 'small');
}

function render() {
  if (!me) return;
  view?.destroy?.();
  const [, page = '', id, tab] = location.hash.split('/');
  if (page !== 'g') cameFrom = page === 'games' ? { href: '#/games', label: 'Barcha o‘yinlar', tab: 'games' } : page ? null : { href: '#/', label: 'Jonli o‘yinlar', tab: '' };
  if (page === 'games') view = gamesPage();
  else if (page === 't' && id) view = tournamentPage(id, tab);
  else if (page === 'g' && id) view = gamePage(id);
  else if (page === 'players' && isAdmin()) view = playersPage();
  else if (page === 'judges' && isAdmin()) view = judgesPage();
  else if (page === 'tournaments') view = tournamentsPage();
  else view = dashboard();
}
window.addEventListener('hashchange', render);

/** Sahifa: ma'lumotni yuklaydi, o'zgarganda qayta chizadi */
function page(active, load, draw, extra = {}) {
  let alive = true, data = null;
  const paint = () => { if (alive && data) app.replaceChildren(...shell(active, draw(data, refresh))); };
  async function refresh() {
    try { data = await load(); } catch (e) {
      if (!alive) return;
      if (e.status === 401) showLogin();
      else if (!data || e.status) app.replaceChildren(...shell(active, h('p', null, e.message), h('a', { class: 'btn', href: '#/tournaments' }, 'Turnirlar')));
      return;
    }
    paint();
  }
  app.replaceChildren(...shell(active, h('p', { class: 'muted' }, 'Yuklanmoqda…')));
  refresh();
  const soon = lazy(refresh);
  return { refresh, changed: soon, destroy: () => { alive = false; }, ...extra, paint };
}

// ───── Bosh sahifa: jonli o'yinlar ─────

function dashboard() {
  let alive = true;
  const count = h('p', { class: 'muted', role: 'status' }, 'Yuklanmoqda…');
  const empty = h('div', { class: 'empty-box', hidden: true }, h('p', null, 'Hozir o‘ynalayotgan o‘yin yo‘q. Raund boshlangach, doskalar shu yerda chiqadi.'), h('a', { class: 'btn', href: '#/tournaments' }, 'Turnirlarga o‘tish'));
  const boards = new LiveBoards((live, shown) => {
    const text = live ? `${live} ta o‘yin ketmoqda` : '';
    if (count.textContent !== text) count.textContent = text;
    empty.hidden = shown > 0;
  });
  app.replaceChildren(...shell('', h('div', { class: 'head' }, h('h1', null, 'Jonli o‘yinlar'), count), boards.el, empty));
  const refresh = async () => {
    try { const list = await api('GET', '/staff/live'); if (alive) boards.sync(list); } catch (e) {
      if (!alive) return;
      if (e.status === 401) showLogin(); else if (!boards.cards.size) count.textContent = e.message;
    }
  };
  refresh();
  return { refresh, changed: lazy(refresh), onGame: (g) => alive && boards.update(g), destroy: () => { alive = false; boards.destroy(); } };
}

// ───── Turnirlar ─────

function tournamentsPage() {
  return page('tournaments', () => api('GET', '/staff/tournaments'), (list) => [
    h('div', { class: 'head' }, h('h1', null, 'Turnirlar'), isAdmin() && h('button', { class: 'btn primary', onclick: () => tournamentBox() }, 'Yangi turnir')),
    list.length ? list.map((t) => h('a', { class: 'row-card', href: `#/t/${t.id}` },
      h('div', null, h('h3', null, t.name), h('p', { class: 'muted' }, `${FORMAT[t.format]}, ${t.minutes} daqiqa + ${t.increment} soniya, ${t.count} o‘yinchi`)),
      pill(t.status === 'running' ? `${t.round}/${t.total}-raund` : STATUS[t.status], t.status)))
      : h('div', { class: 'empty-box' }, h('p', null, isAdmin()
        ? 'Hali turnir yo‘q. Avval o‘yinchilarni kiriting, keyin turnir yarating.' : 'Sizga hali turnir tayinlanmagan. Administratorga murojaat qiling.'),
      isAdmin() && h('a', { class: 'btn', href: '#/players' }, 'O‘yinchilarni kiritish')),
  ]);
}

async function tournamentBox(t) {
  let judges;
  try { judges = await api('GET', '/staff/judges'); } catch (e) { toast(e.message, 'bad'); return; }
  const locked = t && t.status !== 'draft';
  const rounds = field('Raundlar soni', input('rounds', t?.roundsWanted ?? '', { type: 'number', min: 1, max: 30, placeholder: 'avtomatik' }), 'Bo‘sh qoldirilsa, o‘yinchilar soniga qarab tanlanadi.');
  const format = h('select', { name: 'format', disabled: locked, onchange: () => { rounds.hidden = format.value !== 'swiss'; } },
    Object.entries({ swiss: 'Shveytsariya (ko‘p o‘yinchi uchun)', round: 'Aylanma (hamma hamma bilan, 24 tagacha)', knockout: 'Olimpiya (yutqazgan chiqadi)' })
      .map(([v, l]) => h('option', { value: v, selected: v === (t?.format ?? 'swiss') }, l)));
  rounds.hidden = format.value !== 'swiss';
  formBox(t ? 'Turnirni tahrirlash' : 'Yangi turnir', [
    field('Nomi', input('name', t?.name, { required: true, maxlength: 80, placeholder: 'Masalan: Maktab birinchiligi' })),
    field('Tizim', format), rounds,
    h('div', { class: 'two' },
      field('Har kimga vaqt, daqiqa', input('minutes', t?.minutes ?? 10, { type: 'number', min: 1, max: 180, required: true })),
      field('Har yurishga, soniya', input('increment', t?.increment ?? 5, { type: 'number', min: 0, max: 60, required: true }))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'openReg', checked: t?.openReg ?? true }), 'O‘yinchilar PIN bilan kirib, o‘zlari ro‘yxatdan o‘ta oladi'),
    h('fieldset', null, h('legend', null, 'Hakamlar'),
      judges.length ? judges.map((j) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'judges', value: j.id, checked: t?.judges.includes(j.id) }), j.name))
        : h('p', { class: 'muted' }, 'Hali hakam yo‘q. “Hakamlar” bo‘limida qo‘shing.')),
  ], 'Saqlash', async (f) => {
    const body = { ...Object.fromEntries(f), format: format.value, openReg: f.has('openReg'), judges: f.getAll('judges') };
    if (body.format !== 'swiss') delete body.rounds;
    const { id } = await api(t ? 'PUT' : 'POST', `/staff/tournaments${t ? `/${t.id}` : ''}`, body);
    if (!t) location.hash = `#/t/${id}/players`;
  });
}

function tournamentPage(id, tab) {
  const post = (step) => api('POST', `/staff/tournaments/${id}/${step}`);
  let shownRound = null;
  const v = page('tournaments', () => api('GET', `/staff/tournaments/${id}`), (t) => {
    const last = t.rounds.at(-1);
    const current = tab ?? (t.status === 'draft' ? 'players' : 'rounds');
    const round = t.rounds.find((r) => r.n === shownRound) ?? last;
    const tabs = { rounds: 'Raundlar', table: 'Jadval', players: `O‘yinchilar (${t.players.length})` };
    return [
      h('div', { class: 'head' },
        h('div', null, h('h1', null, t.name),
          h('p', { class: 'muted' }, `${FORMAT[t.format]}, ${t.minutes} daqiqa + ${t.increment} soniya. Hakamlar: ${t.judgeNames.join(', ') || 'tayinlanmagan'}`)),
        pill(t.status === 'running' ? `${t.rounds.length}/${t.total}-raund` : STATUS[t.status], t.status),
        isAdmin() && h('div', { class: 'tools' },
          h('button', { class: 'btn quiet', onclick: () => tournamentBox(t) }, 'Tahrirlash'),
          action('O‘chirish', async () => {
            if (!(await confirmBox('Turnir o‘chirilsinmi?', `“${t.name}” turniri barcha o‘yinlari bilan butunlay o‘chadi.`, 'O‘chirish', true))) return;
            await api('DELETE', `/staff/tournaments/${id}`);
            location.hash = '#/tournaments';
          }, 'danger-quiet'))),
      steps(t, last),
      h('nav', { class: 'tabs' }, Object.entries(tabs).map(([k, l]) => h('a', { href: `#/t/${id}/${k}`, 'aria-current': k === current ? 'page' : null }, l))),
      current === 'rounds' && (round ? [
        t.rounds.length > 1 && h('div', { class: 'rounds' }, t.rounds.map((r) => h('button', {
          class: 'btn quiet', 'aria-pressed': String(r === round), onclick: () => { shownRound = r.n === last.n ? null : r.n; v.paint(); },
        }, `${r.n}-raund`))),
        gamesTable(round, { online, onOpen: (g) => { location.hash = `#/g/${g.id}`; } }),
      ] : h('p', { class: 'muted' }, 'Turnir boshlangach juftliklar shu yerda chiqadi.')),
      current === 'table' && standingsTable(t),
      current === 'players' && entrants(t),
    ];
  }, { onOnline: () => v.paint() });

  function steps(t, last) {
    if (t.status === 'finished') {
      const first = t.standings.filter((r) => r.rank === 1).map((r) => r.name).join(', ');
      return h('div', { class: 'steps done' }, h('p', null, h('strong', null, `G‘olib: ${first}`)));
    }
    const box = (text, ...buttons) => h('div', { class: 'steps' }, h('p', null, text), h('div', { class: 'tools' }, buttons));
    if (last?.status === 'live') {
      const has = (s) => last.games.some((g) => g.status === s), left = last.games.filter((g) => g.status !== 'done').length;
      return box(`${last.n}-raund: ${left} ta o‘yin tugamagan`,
        has('live') && action('Hammasini to‘xtatish', () => post('pause')), has('paused') && action('Hammasini davom ettirish', () => post('resume'), 'primary'));
    }
    if (!isAdmin()) return box(t.status === 'draft' ? 'Turnir hali boshlanmagan.' : last.status === 'paired' ? `${last.n}-raund juftliklari tayyor, administrator boshlaydi.` : `${last.n}-raund tugadi.`);
    if (t.status === 'draft') return box(t.players.length < 2 ? 'Boshlash uchun kamida 2 ta o‘yinchi qo‘shing.' : `${t.players.length} o‘yinchi tayyor.`, t.players.length > 1 && action('Turnirni boshlash', () => post('start').then(() => { location.hash = `#/t/${id}/rounds`; }), 'primary'));
    if (last.status === 'paired') {
      return box(`${last.n}-raund juftliklari tayyor. Boshlasangiz, barcha soatlar birga yuradi.`,
        action('Juftlikni bekor qilish', () => post('unpair')), action(`${last.n}-raundni boshlash`, () => post('start-round'), 'primary'));
    }
    const finish = action('Turnirni yakunlash', async () => {
      if (!t.pairBlock && !(await confirmBox('Turnir hozir yakunlansinmi?', 'Hali o‘ynalmagan raundlar bor.', 'Yakunlash'))) return;
      await post('finish');
    }, t.pairBlock ? 'primary' : '');
    return box(`${last.n}-raund tugadi. ${t.pairBlock ? `${t.pairBlock}.` : ''}`, finish, !t.pairBlock && action('Keyingi raund juftliklari', () => post('pair'), 'primary'));
  }

  function entrants(t) {
    const canAdd = isAdmin() && (t.status === 'draft' || (t.status === 'running' && t.format === 'swiss'));
    return [
      canAdd && h('div', { class: 'tools left' }, h('button', { class: 'btn', onclick: () => entrantsBox(t) }, 'O‘yinchi qo‘shish')),
      t.players.length ? h('div', { class: 'scroll' }, h('table', null, h('tbody', null, t.players.map((p) => h('tr', { class: p.withdrawn ? 'out' : '' },
        h('td', null, h('i', { class: `dot ${online.has(p.id) ? 'on' : ''}` }), person(p), p.withdrawn && pill('chiqqan')),
        h('td', { class: 'end' }, isAdmin() && t.status !== 'finished' && !p.withdrawn && action(t.status === 'draft' ? 'Olib tashlash' : 'Turnirdan chiqarish', async () => {
          if (t.status !== 'draft' && !(await confirmBox('Turnirdan chiqarilsinmi?', `${p.name} joriy o‘yinini boy beradi va keyingi raundlarga juftlanmaydi.`, 'Chiqarish', true))) return;
          await api('DELETE', `/staff/tournaments/${id}/entrants/${p.id}`);
        }, 'danger-quiet'))))))) : h('p', { class: 'muted' }, 'Hali o‘yinchi yo‘q.'),
    ];
  }
  return v;
}

async function entrantsBox(t) {
  let all;
  try { all = await api('GET', '/staff/players'); } catch (e) { toast(e.message, 'bad'); return; }
  const inside = new Set(t.players.filter((p) => !p.withdrawn).map((p) => p.id));
  const free = all.filter((p) => !inside.has(p.id));
  const rows = free.map((p) => h('label', { class: 'check', 'data-text': `${p.name} ${p.cls}`.toLowerCase() }, h('input', { type: 'checkbox', name: 'ids', value: p.id }), person(p)));
  const search = h('input', {
    type: 'search', placeholder: 'Ism yoki sinf bo‘yicha qidirish', 'aria-label': 'Qidirish',
    oninput: () => { for (const r of rows) r.hidden = !r.dataset.text.includes(search.value.trim().toLowerCase()); },
  });
  formBox('O‘yinchi qo‘shish', free.length ? [
    h('div', { class: 'tools left' }, search, h('button', {
      type: 'button', class: 'btn', onclick: () => {
        const boxes = rows.filter((r) => !r.hidden).map((r) => r.firstChild), on = boxes.some((b) => !b.checked);
        for (const b of boxes) b.checked = on;
      },
    }, 'Ko‘ringanlarni belgilash')),
    h('div', { class: 'picklist' }, rows),
  ] : h('p', null, 'Qo‘shiladigan o‘yinchi qolmadi. Avval “O‘yinchilar” bo‘limida ro‘yxat kiriting.'), 'Qo‘shish', async (f) => {
    const ids = f.getAll('ids');
    if (!ids.length) throw new Error('Hech kim belgilanmadi');
    await api('POST', `/staff/tournaments/${t.id}/entrants`, { ids });
  });
}

// ───── Barcha o'yinlar ─────

const LIMIT = 200;
const filter = { text: '', status: '', tid: '' };

function gamesPage() {
  const tbody = h('tbody'), count = h('p', { class: 'muted', role: 'status' });
  let list = [];
  const LABEL = { live: 'O‘ynalmoqda', paused: 'To‘xtatilgan', pending: 'Kutilmoqda' };
  const fill = () => {
    const q = filter.text.trim().toLowerCase();
    const found = list.filter((g) => (!filter.tid || g.tid === filter.tid)
      && (!filter.status || (filter.status === 'done' ? g.status === 'done' : g.status !== 'done'))
      && (!q || `${g.white.name} ${g.white.cls} ${g.black.name} ${g.black.cls}`.toLowerCase().includes(q)));
    count.textContent = found.length > LIMIT ? `${found.length} ta o‘yin, dastlabki ${LIMIT} tasi ko‘rsatildi. Qidiruvni aniqlashtiring.` : `${found.length} ta o‘yin`;
    tbody.replaceChildren(...found.slice(0, LIMIT).map((g) => h('tr', null,
      h('td', null, g.tournament, h('small', { class: 'sub' }, `${g.round}-raund, ${g.board}-taxta`)),
      h('td', null, person(g.white)),
      h('td', { class: 'mid' }, g.result ? h('span', { class: 'strong' }, resultText(g.result), h('small', { class: 'sub' }, reasonText(g.reason))) : pill(LABEL[g.status], g.status)),
      h('td', null, person(g.black)),
      h('td', { class: 'num' }, Math.ceil(g.moves / 2)),
      h('td', { class: 'num' }, g.startedAt ? new Date(g.startedAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–'),
      h('td', { class: 'end' }, h('a', { class: 'btn quiet', href: `#/g/${g.id}` }, g.status === 'done' && g.moves ? 'Tahlil' : 'Ko‘rish')))));
  };
  const search = h('input', { type: 'search', value: filter.text, placeholder: 'O‘yinchi yoki sinf', 'aria-label': 'O‘yinchi bo‘yicha qidirish', oninput: () => { filter.text = search.value; fill(); } });
  const status = h('select', { 'aria-label': 'Holati', onchange: () => { filter.status = status.value; fill(); } },
    [['', 'Barcha holatlar'], ['active', 'Tugamaganlar'], ['done', 'Tugaganlar']].map(([v, l]) => h('option', { value: v, selected: v === filter.status }, l)));
  const tour = h('select', { 'aria-label': 'Turnir', onchange: () => { filter.tid = tour.value; fill(); } });
  const v = page('games', () => api('GET', '/staff/games'), (data) => {
    list = data;
    const names = new Map(list.map((g) => [g.tid, g.tournament]));
    if (!names.has(filter.tid)) filter.tid = '';
    tour.replaceChildren(h('option', { value: '' }, 'Barcha turnirlar'), ...[...names].map(([id, n]) => h('option', { value: id, selected: id === filter.tid }, n)));
    fill();
    // Qayta chizilganda yozilayotgan qidiruv fokusi yo'qolmasin
    const focused = [search, status, tour].find((x) => x === document.activeElement);
    if (focused) queueMicrotask(() => focused.focus());
    return [
      h('h1', null, 'Barcha o‘yinlar'),
      list.length ? [h('div', { class: 'filters' }, search, tour, status), count,
        h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Turnir'), h('th', null, 'Oq'), h('th', { class: 'mid' }, 'Natija'), h('th', null, 'Qora'), h('th', { class: 'num' }, 'Yurish'), h('th', { class: 'num' }, 'Boshlangan'), h('th', null))), tbody))]
        : h('div', { class: 'empty-box' }, h('p', null, 'Hali o‘yin yo‘q. Turnir boshlangach, o‘yinlar shu yerda chiqadi.')),
    ];
  });
  return v;
}

// ───── Hakam: o'yin nazorati ─────

function gamePage(id) {
  let gv = null, alive = true, controlsKey = null, review = null;
  const act = async (body) => update(await api('POST', `/staff/games/${id}`, body));
  const load = async () => {
    try { update(await api('GET', `/staff/games/${id}`)); } catch (e) { if (alive && !gv) app.replaceChildren(...shell(cameFrom?.tab ?? 'tournaments', h('p', null, e.message))); }
  };
  function update(g) {
    if (!alive) return;
    if (gv && gv.game.moves.length > g.moves.length) return;
    if (!gv) {
      gv = new GameView({});
      app.replaceChildren(...shell(cameFrom?.tab ?? 'tournaments', h('p', { class: 'game-title' }, h('a', { href: cameFrom?.href ?? `#/t/${g.tid}/rounds` }, `← ${cameFrom?.label ?? g.tournament}`), h('span', { class: 'muted' }, `${cameFrom ? `${g.tournament}, ` : ''}${g.round}-raund, ${g.board}-taxta`)), gv.el));
    }
    gv.update(g);
    if (review) review.update();
    else if (g.status === 'live' || g.status === 'paused' || g.moves.length) review = new Review(gv);
    if (controlsKey === g.status) return;
    controlsKey = g.status;
    const result = (label, r) => action(label, async () => {
      if (await confirmBox('Natija belgilansinmi?', `Hakam qarori: ${label}.`, 'Belgilash')) await act({ action: 'result', result: r });
    });
    const time = (side, sec, label) => action(label, () => act({ action: 'time', side, seconds: sec }));
    gv.controls.replaceChildren(
      ...[g.status === 'live' && action('O‘yinni to‘xtatish', () => act({ action: 'pause' }), 'primary'),
        g.status === 'paused' && action('Davom ettirish', () => act({ action: 'resume' }), 'primary'),
        g.status === 'pending' && action('Shu o‘yinni boshlash', () => act({ action: 'resume' }), 'primary'),
        h('button', { class: 'btn', onclick: () => gv.turnAround() }, 'Taxtani aylantirish'),
        action('PGN nusxalash', () => copyText(toPgn(gv.game), 'PGN nusxalandi')),
        g.status !== 'done' && h('fieldset', null, h('legend', null, 'Vaqt'), h('div', { class: 'tools left' },
          time('w', 60, 'Oq +1 daq'), time('w', -60, 'Oq −1 daq'), time('b', 60, 'Qora +1 daq'), time('b', -60, 'Qora −1 daq'))),
        h('fieldset', null, h('legend', null, g.status === 'done' ? 'Natijani tuzatish' : 'Natijani belgilash'), h('div', { class: 'tools left' },
          result('Oq yutdi', '1-0'), result('Durang', '1/2-1/2'), result('Qora yutdi', '0-1'), result('Ikkalasiga 0', '0-0')))].filter(Boolean));
  }
  app.replaceChildren(...shell(cameFrom?.tab ?? 'tournaments', h('p', { class: 'muted' }, 'Yuklanmoqda…')));
  load();
  return { refresh: load, onGame: (g) => g.id === id && update(g), destroy: () => { alive = false; review?.destroy(); gv?.destroy(); } };
}

// ───── O'yinchilar ─────

/** QR ichidagi manzil: panel shu kompyuterda ochilgan bo'lsa, localhost o'rniga tarmoq manzili */
let base = location.origin;
async function loadBase() {
  if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) base = (await api('GET', '/staff/addresses'))[0] ?? location.origin;
}
// PIN # dan keyin turadi: u serverga so'rovda yuborilmaydi va jurnallarga tushmaydi
const loginQr = (p) => qrSvg(qrcode, `${base}/#pin=${p.pin}`);

function qrBox(p) {
  const dlg = h('dialog', { class: 'dialog small qr-dialog', 'aria-label': `${p.name} QR kodi` },
    h('h2', null, p.name), loginQr(p), h('p', { class: 'pin-cell' }, p.pin), h('p', { class: 'muted' }, `Telefon kamerasi bilan skanerlang. Telefon shu tarmoqda bo‘lsin: ${base}`),
    h('form', { method: 'dialog', class: 'dialog-actions' }, h('button', { class: 'btn primary' }, 'Yopish')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

function playersPage() {
  let query = '';
  const v = page('players', async () => { await loadBase(); return api('GET', '/staff/players'); }, (list) => {
    const match = (p) => `${p.name} ${p.cls}`.toLowerCase().includes(query.trim().toLowerCase());
    const rows = list.map((p) => [p, h('tr', { hidden: !match(p) },
      h('td', null, h('i', { class: `dot ${online.has(p.id) ? 'on' : ''}` }), p.name), h('td', null, p.cls), h('td', { class: 'pin-cell' }, p.pin),
      h('td', { class: 'end' },
        h('button', { class: 'btn quiet', onclick: () => qrBox(p) }, 'QR kod'),
        h('button', { class: 'btn quiet', onclick: () => playerBox(p) }, 'Tahrirlash'),
        action('Yangi PIN', async () => { if (await confirmBox('Yangi PIN berilsinmi?', `${p.name} eski PIN bilan kira olmaydi.`, 'Yangi PIN')) await api('POST', `/staff/players/${p.id}/pin`); }, 'quiet'),
        action('O‘chirish', async () => { if (await confirmBox('O‘yinchi o‘chirilsinmi?', p.name, 'O‘chirish', true)) await api('DELETE', `/staff/players/${p.id}`); }, 'danger-quiet')))]);
    const cards = list.map((p) => [p, h('div', { class: 'card', hidden: !match(p) }, h('b', null, p.name), h('span', null, p.cls), loginQr(p), h('strong', null, p.pin), h('small', null, base.replace('http://', '')))]);
    const search = h('input', {
      type: 'search', value: query, placeholder: 'Ism yoki sinf', 'aria-label': 'Qidirish',
      oninput: () => { query = search.value; for (const [p, el] of [...rows, ...cards]) el.hidden = !match(p); },
    });
    return [
      h('div', { class: 'head' }, h('h1', null, `O‘yinchilar (${list.length})`), h('div', { class: 'tools' },
        list.length > 0 && h('button', { class: 'btn', onclick: () => print() }, 'QR va PIN kartalarini chop etish'),
        h('button', { class: 'btn', onclick: importBox }, 'Ro‘yxat kiritish'), h('button', { class: 'btn primary', onclick: () => playerBox() }, 'O‘yinchi qo‘shish'))),
      list.length ? [search, h('div', { class: 'scroll' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Ism-familiya'), h('th', null, 'Sinf'), h('th', null, 'PIN'), h('th', null))), h('tbody', null, rows.map((r) => r[1])))),
      h('div', { class: 'cards' }, cards.map((c) => c[1]))]
        : h('div', { class: 'empty-box' }, h('p', null, 'Hali o‘yinchi yo‘q. Sinf ro‘yxatini birdaniga kiritish mumkin.')),
    ];
  }, { onOnline: () => { if (document.activeElement?.type !== 'search') v.paint(); } });
  return v;
}

function playerBox(p) {
  formBox(p ? 'O‘yinchini tahrirlash' : 'O‘yinchi qo‘shish', [
    field('Ism-familiya', input('name', p?.name, { required: true, maxlength: 60 })), field('Sinf', input('cls', p?.cls, { maxlength: 15, placeholder: '7-A' })),
  ], 'Saqlash', async (f) => {
    const body = Object.fromEntries(f);
    if (p) await api('PUT', `/staff/players/${p.id}`, body);
    else { const [made] = await api('POST', '/staff/players', { players: [body] }); toast(`${made.name}: PIN ${made.pin}`, 'good'); }
  }, 'small');
}

function importBox() {
  formBox('Ro‘yxat kiritish', field('Har qatorda bitta o‘yinchi: ism-familiya, sinf',
    h('textarea', { name: 'list', rows: 12, required: true, placeholder: 'Aliyev Anvar, 7-A\nKarimova Nilufar, 7-B' }), 'Exceldan ikki ustunni nusxalab qo‘yish ham mumkin. PIN kodlar avtomatik beriladi.'),
  'Qo‘shish', async (f) => {
    const players = f.get('list').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [name, cls = ''] = l.split(/\t|;|,/); return { name, cls }; });
    const made = await api('POST', '/staff/players', { players });
    toast(`${made.length} o‘yinchi qo‘shildi`, 'good');
  });
}

// ───── Hakamlar ─────

function judgesPage() {
  const v = page('judges', () => api('GET', '/staff/judges'), (list) => [
    h('div', { class: 'head' }, h('h1', null, 'Hakamlar'), h('button', { class: 'btn primary', onclick: () => judgeBox(null, v) }, 'Hakam qo‘shish')),
    list.length ? h('div', { class: 'scroll' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Ism-familiya'), h('th', null, 'Login'), h('th', null, 'Turnirlari'), h('th', null))),
      h('tbody', null, list.map((j) => h('tr', null, h('td', null, j.name), h('td', null, j.login), h('td', null, j.tournaments.map((t) => t.name).join(', ') || h('span', { class: 'muted' }, 'tayinlanmagan')),
        h('td', { class: 'end' }, h('button', { class: 'btn quiet', onclick: () => judgeBox(j, v) }, 'Tahrirlash'),
          action('O‘chirish', async () => {
            if (!(await confirmBox('Hakam o‘chirilsinmi?', `${j.name} barcha turnirlardan olinadi va tizimga kira olmaydi.`, 'O‘chirish', true))) return;
            await api('DELETE', `/staff/judges/${j.id}`);
            v.refresh();
          }, 'danger-quiet'))))))) : h('div', { class: 'empty-box' }, h('p', null, 'Hali hakam yo‘q. Hakam qo‘shing, keyin uni turnir sozlamalarida tayinlang.')),
  ]);
  return v;
}

function judgeBox(j, v) {
  formBox(j ? 'Hakamni tahrirlash' : 'Hakam qo‘shish', [
    field('Ism-familiya', input('name', j?.name, { required: true, maxlength: 60 })),
    field('Login', input('login', j?.login, { required: true, minlength: 3, maxlength: 30, autocapitalize: 'none' })),
    field(j ? 'Yangi parol' : 'Parol', secret('password', { required: !j }), j ? 'Bo‘sh qoldirilsa, parol o‘zgarmaydi.' : 'Kamida 6 ta belgi.'),
  ], 'Saqlash', async (f) => { await api(j ? 'PUT' : 'POST', `/staff/judges${j ? `/${j.id}` : ''}`, Object.fromEntries(f)); v.refresh(); }, 'small');
}

boot();
