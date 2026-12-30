/** DOM yaratish. Matnlar doim textContent orqali kiradi, HTML sifatida emas. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('Server bilan aloqa yo‘q');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Xatolik yuz berdi'), { status: res.status });
  return data;
}

export function toast(msg, kind = 'info') {
  let box = document.querySelector('.toasts');
  if (!box) document.body.append(box = h('div', { class: 'toasts', role: 'status' }));
  // Ochiq dialog ustida ham ko'rinsin
  (document.querySelector('dialog[open]') ?? document.body).append(box);
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.remove(), 4000);
}

/** Nusxalash. Tarmoqdagi oddiy http manzilda navigator.clipboard yo'q, shuning uchun zaxira usul bor */
export async function copyText(text, done = 'Nusxalandi') {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const area = h('textarea', { readonly: true, style: 'position:fixed;top:0;left:0;opacity:0' });
    area.value = text;
    document.body.append(area);
    area.select();
    ok = document.execCommand('copy');
    area.remove();
  }
  if (!ok) throw new Error('Brauzer nusxalashga ruxsat bermadi');
  toast(done);
}

/** Tugma amali: bosilganda qulflanadi, xato bo'lsa xabar chiqadi */
export function action(label, fn, cls = '') {
  return h('button', {
    type: 'button', class: `btn ${cls}`, async onclick(e) {
      const b = e.currentTarget;
      b.disabled = true;
      try { await fn(); } catch (err) { toast(err.message, 'bad'); } finally { b.disabled = false; }
    },
  }, label);
}

function openDialog(dlg) {
  document.body.append(dlg);
  dlg.addEventListener('close', () => {
    const box = dlg.querySelector('.toasts');
    if (box) document.body.append(box);
    dlg.remove();
  });
  dlg.showModal();
}

export function confirmBox(title, text, yes, danger = false) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog small', 'aria-label': title },
      h('form', { method: 'dialog' },
        h('h2', null, title), text && h('p', null, text),
        h('div', { class: 'dialog-actions' },
          h('button', { class: 'btn', value: 'no' }, 'Bekor qilish'),
          h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, value: 'yes' }, yes))));
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'));
    openDialog(dlg);
  });
}

/** Forma oynasi: onSubmit(FormData) xato tashlasa, oyna ochiq qoladi */
export function formBox(title, body, submit, onSubmit, cls = '') {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const ok = h('button', { class: 'btn primary', type: 'submit' }, submit);
  const dlg = h('dialog', { class: `dialog ${cls}`, 'aria-label': title },
    h('form', {
      async onsubmit(e) {
        e.preventDefault();
        ok.disabled = true;
        error.textContent = '';
        try { await onSubmit(new FormData(e.target)); dlg.close(); } catch (err) { error.textContent = err.message; } finally { ok.disabled = false; }
      },
    },
    h('h2', null, title), h('div', { class: 'dialog-body' }, body), error,
    h('div', { class: 'dialog-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Bekor qilish'), ok)));
  openDialog(dlg);
}

export const field = (label, input, hint) => h('label', { class: 'field' }, h('span', null, label), input, hint && h('small', null, hint));

/** Server xabarlari. Uzilsa o'zi qayta ulanadi va onOpen orqali holat yangilanadi. */
export function connect(kind, { onMessage, onOpen, onStatus }) {
  let ws, timer, closed = false, delay = 500;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?as=${kind}`);
    ws.onopen = () => { delay = 500; onStatus(true); onOpen(); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      if (closed) return;
      onStatus(false);
      timer = setTimeout(open, delay + Math.random() * 500);
      delay = Math.min(delay * 1.6, 5000);
      // Sessiya bekor qilingan bo'lishi mumkin: API 401 qaytarsa, kirish sahifasi ochiladi
      onOpen();
    };
  };
  open();
  return () => { closed = true; clearTimeout(timer); ws.close(); };
}

/** Ko'p o'yinchi bir vaqtda so'rov yubormasligi uchun kechiktirilgan yangilash */
export function lazy(fn, ms = 150) {
  let timer = null;
  return () => { timer ??= setTimeout(() => { timer = null; fn(); }, ms + Math.random() * ms); };
}

export const FORMAT = { swiss: 'Shveytsariya', round: 'Aylanma', knockout: 'Olimpiya' };
export const STATUS = { draft: 'Tayyorlanmoqda', running: 'Davom etmoqda', finished: 'Yakunlangan' };
const REASON = {
  mate: 'mot', time: 'vaqt tugadi', resign: 'taslim bo‘lish', stalemate: 'pat', material: 'mot qilishga figura yetarli emas',
  repetition: 'uch marta takrorlash', fifty: '50 yurish qoidasi', agreement: 'kelishuv', judge: 'hakam qarori', withdrawn: 'turnirdan chiqish',
};
export const resultText = (r) => ({ '1/2-1/2': '½–½', '1-0': '1–0', '0-1': '0–1', '0-0': '0–0' })[r] ?? '–';
export const reasonText = (r) => REASON[r] ?? '';
export const score = (n) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));
export const person = (p) => h('span', { class: 'person' }, p.name, p.cls && h('small', null, p.cls));
export const pill = (text, cls = '') => h('span', { class: `pill ${cls}` }, text);

export function clockText(ms) {
  const s = Math.max(0, ms);
  if (s < 10000) return `0:0${(Math.floor(s / 100) / 10).toFixed(1)}`;
  const total = Math.ceil(s / 1000);
  const hh = Math.floor(total / 3600), mm = Math.floor(total / 60) % 60, ss = String(total % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

export function standingsTable(t, me) {
  const ko = t.format === 'knockout';
  return h('div', { class: 'scroll' }, h('table', null,
    h('thead', null, h('tr', null, h('th', { class: 'num' }, 'O‘rin'), h('th', null, 'O‘yinchi'),
      h('th', { class: 'num' }, ko ? 'O‘tgan raund' : 'Ochko'),
      h('th', { class: 'num' }, 'G‘ / D / M'),
      !ko && h('th', { class: 'num', title: 'Buxgols: raqiblar ochkolari yig‘indisi' }, 'Buxgols'),
      !ko && h('th', { class: 'num', title: 'Zonneborn-Berger koeffitsiyenti' }, 'Berger'))),
    h('tbody', null, t.standings.map((r) => h('tr', { class: `${r.id === me ? 'me' : ''} ${r.withdrawn ? 'out' : ''}` },
      h('td', { class: 'num rank' }, r.rank), h('td', null, person(r), r.withdrawn && pill('chiqqan')),
      h('td', { class: 'num strong' }, score(r.points)), h('td', { class: 'num' }, `${r.wins} / ${r.draws} / ${r.losses}`),
      !ko && h('td', { class: 'num' }, score(r.buchholz)), !ko && h('td', { class: 'num' }, r.sb.toFixed(2).replace(/\.?0+$/, '')))))));
}

/** onOpen berilsa, qatorlar bosiladigan bo'ladi */
export function gamesTable(round, { onOpen, online, me } = {}) {
  const dot = (p) => online && h('i', { class: `dot ${online.has(p.id) ? 'on' : ''}`, title: online.has(p.id) ? 'Ulangan' : 'Ulanmagan' });
  const LIVE = { pending: 'Kutilmoqda', live: 'O‘ynalmoqda', paused: 'To‘xtatilgan' };
  return h('div', { class: 'scroll' }, h('table', { class: 'games' },
    h('thead', null, h('tr', null, h('th', { class: 'num' }, 'Taxta'), h('th', null, 'Oq'), h('th', { class: 'mid' }, 'Natija'), h('th', null, 'Qora'), onOpen && h('th', null))),
    h('tbody', null,
      round.games.map((g) => h('tr', { class: me && [g.white.id, g.black.id].includes(me) ? 'me' : '' },
        h('td', { class: 'num' }, g.board), h('td', null, dot(g.white), person(g.white)),
        h('td', { class: 'mid' }, g.result ? h('span', { class: 'strong', title: reasonText(g.reason) }, resultText(g.result)) : pill(LIVE[g.status], g.status)),
        h('td', null, dot(g.black), person(g.black)),
        onOpen && h('td', { class: 'end' }, h('button', { class: 'btn quiet', onclick: () => onOpen(g) }, 'Ko‘rish')))),
      round.byes.map((p) => h('tr', { class: p.id === me ? 'me' : '' }, h('td', { class: 'num' }, '–'), h('td', null, person(p)), h('td', { class: 'mid strong' }, '1'), h('td', { class: 'muted' }, 'raqibsiz ochko'), onOpen && h('td'))))));
}
