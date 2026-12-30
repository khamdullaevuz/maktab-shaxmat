import { Chess } from '/vendor/chess.js';
import { VERDICTS, evalText, winChance } from './analysis.js';
import { ICONS, verdictIcon } from './icons.js';
import { capturedBy, materialLead } from './material.js';
import { clockText, h, person, reasonText, resultText } from './lib.js';

const NAMES = { p: 'piyoda', n: 'ot', b: 'fil', r: 'rux', q: 'farzin', k: 'shoh' };
const SVG = 'http://www.w3.org/2000/svg';

export function pieceSvg(color, type) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('class', 'piece');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `/pieces.svg#${color}${type}`);
  svg.append(use);
  return svg;
}

/** Taxta: bosib yurish, sudrab yurish va klaviatura (strelkalar + Enter) */
export class Board {
  constructor(onMove) {
    this.onMove = onMove;
    this.el = h('div', { class: 'board', role: 'grid', 'aria-label': 'Shaxmat taxtasi' });
    this.squares = new Map();
    this.state = {};
    this.selected = null;
    this.el.addEventListener('pointerdown', (e) => this.#down(e));
    this.el.addEventListener('click', (e) => { if (e.detail === 0) this.#tap(e.target.closest('.sq')?.dataset.sq); });
    this.el.addEventListener('keydown', (e) => this.#key(e));
  }

  /** movable: 'w' | 'b' | null */
  set({ fen, orientation = 'w', last = null, movable = null }) {
    this.#cancelDrag();
    const flipped = this.state.orientation !== orientation;
    const moved = this.state.fen !== fen;
    this.state = { fen, orientation, last, movable };
    this.chess = new Chess(fen);
    if (flipped) this.#build();
    if (moved || !movable) { this.selected = null; this.#closePromo(); }
    this.#paint();
  }

  #build() {
    const files = [...'abcdefgh'], ranks = [8, 7, 6, 5, 4, 3, 2, 1];
    if (this.state.orientation === 'b') { files.reverse(); ranks.reverse(); }
    this.order = ranks.flatMap((r) => files.map((f) => f + r));
    this.squares.clear();
    this.el.replaceChildren(...this.order.map((sq, i) => {
      const dark = ('abcdefgh'.indexOf(sq[0]) + Number(sq[1])) % 2 === 1;
      const el = h('button', { type: 'button', class: `sq ${dark ? 'dark' : 'light'}`, 'data-sq': sq, tabindex: i ? -1 : 0 },
        i % 8 === 0 && h('span', { class: 'rank' }, sq[1]), i >= 56 && h('span', { class: 'file' }, sq[0]));
      this.squares.set(sq, el);
      return el;
    }));
  }

  /** Oxirgi yurish turi: kataklar rangi va dona burchagidagi belgi. null — oddiy ko'rinish */
  badge(verdict, sq) {
    this.badgeEl?.remove();
    this.badgeEl = null;
    this.el.classList.toggle('judged', Boolean(verdict));
    if (!verdict) return;
    this.el.style.setProperty('--v', ICONS[verdict].color);
    const i = this.order.indexOf(sq);
    this.badgeEl = verdictIcon(verdict, 'badge');
    this.badgeEl.style.left = `${(i % 8 + 1) * 12.5}%`;
    this.badgeEl.style.top = `${(i >> 3) * 12.5}%`;
    this.el.append(this.badgeEl);
  }

  /** Eng yaxshi yurish strelkasi: [from, to] yoki null */
  arrow(move) {
    this.arrowEl?.remove();
    this.arrowEl = null;
    if (!move) return;
    const at = (sq) => { const i = this.order.indexOf(sq); return [i % 8 + 0.5, (i >> 3) + 0.5]; };
    const [[x1, y1], [x2, y2]] = move.map(at);
    const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const bx = x2 - ux * 0.35, by = y2 - uy * 0.35;
    const svg = this.arrowEl = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 8 8');
    svg.setAttribute('class', 'arrow');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    const w = 0.09, k = 0.24;
    const p = (x, y, s) => `${x - uy * s} ${y + ux * s}`;
    path.setAttribute('d', `M${p(x1, y1, w)}L${p(bx, by, w)}L${p(bx, by, k)}L${x2} ${y2}L${p(bx, by, -k)}L${p(bx, by, -w)}L${p(x1, y1, -w)}z`);
    svg.append(path);
    this.el.append(svg);
  }

  #paint() {
    const { last } = this.state;
    const targets = new Map(this.selected ? this.chess.moves({ square: this.selected, verbose: true }).map((m) => [m.to, m]) : []);
    const check = this.chess.inCheck() ? this.chess.turn() : null;
    for (const [sq, el] of this.squares) {
      const p = this.chess.get(sq);
      const key = p ? p.color + p.type : '';
      if ((el.dataset.piece ?? '') !== key) {
        el.querySelector('.piece')?.remove();
        if (p) el.append(pieceSvg(p.color, p.type));
        el.dataset.piece = key;
        el.setAttribute('aria-label', p ? `${sq} ${p.color === 'w' ? 'oq' : 'qora'} ${NAMES[p.type]}` : sq);
      }
      el.classList.toggle('last', Boolean(last?.includes(sq)));
      el.classList.toggle('sel', sq === this.selected);
      el.classList.toggle('check', p?.type === 'k' && p.color === check);
      el.classList.toggle('target', targets.has(sq));
      el.classList.toggle('mine', Boolean(p && p.color === this.state.movable && this.chess.turn() === p.color));
    }
  }

  #own(sq) {
    const p = sq && this.chess.get(sq);
    return p && p.color === this.state.movable && this.chess.turn() === p.color;
  }

  #tap(sq) {
    if (!sq) return;
    if (this.selected && sq !== this.selected && this.#try(this.selected, sq)) return;
    this.selected = this.#own(sq) && sq !== this.selected ? sq : null;
    this.#paint();
  }

  #try(from, to) {
    const options = this.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (!options.length) return false;
    if (options[0].promotion) this.#askPromo(from, to);
    else this.#commit({ from, to });
    return true;
  }

  #commit(move) {
    this.selected = null;
    // Javob kelguncha yurish darhol ko'rinadi
    this.chess.move(move);
    this.state.last = [move.from, move.to];
    const before = this.state.fen;
    this.state.fen = null;
    this.state.movable = null;
    this.#paint();
    this.onMove(move, before);
  }

  #askPromo(from, to) {
    this.#closePromo();
    const color = this.chess.turn();
    this.promo = h('div', { class: 'promo', role: 'dialog', 'aria-label': 'Piyodani almashtirish' },
      ...['q', 'r', 'b', 'n'].map((t) => {
        const b = h('button', { type: 'button', 'aria-label': NAMES[t], onclick: () => { this.#closePromo(); this.#commit({ from, to, promotion: t }); } });
        b.append(pieceSvg(color, t));
        return b;
      }));
    this.promo.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.append(this.promo);
    this.promo.firstChild.focus();
  }
  #closePromo() { this.promo?.remove(); this.promo = null; }

  #down(e) {
    if (e.button !== 0 || this.drag) return;
    this.#closePromo();
    const sq = e.target.closest('.sq')?.dataset.sq;
    if (!sq) return;
    if (!this.#own(sq)) { this.#tap(sq); return; }
    const wasSelected = this.selected === sq;
    this.selected = sq;
    this.#paint();
    const ctl = new AbortController();
    const d = this.drag = { id: e.pointerId, sq, x: e.clientX, y: e.clientY, ghost: null, ctl };
    const opt = { signal: ctl.signal };
    window.addEventListener('pointermove', (m) => {
      if (m.pointerId !== d.id) return;
      if (!d.ghost && Math.hypot(m.clientX - d.x, m.clientY - d.y) > 5) {
        const piece = this.squares.get(sq).querySelector('.piece');
        const size = piece.getBoundingClientRect().width;
        d.ghost = piece.cloneNode(true);
        d.ghost.classList.add('ghost');
        d.ghost.style.width = d.ghost.style.height = `${size}px`;
        document.body.append(d.ghost);
        piece.classList.add('lifted');
      }
      if (d.ghost) d.ghost.style.transform = `translate(${m.clientX}px, ${m.clientY}px) translate(-50%, -50%)`;
    }, opt);
    window.addEventListener('pointerup', (u) => {
      if (u.pointerId !== d.id) return;
      const dragged = Boolean(d.ghost);
      this.#cancelDrag();
      if (dragged) {
        const el = document.elementFromPoint(u.clientX, u.clientY)?.closest('.sq');
        if (el && this.el.contains(el) && el.dataset.sq !== sq) this.#try(sq, el.dataset.sq);
      } else if (wasSelected) { this.selected = null; this.#paint(); }
    }, opt);
    window.addEventListener('pointercancel', () => this.#cancelDrag(), opt);
  }

  #cancelDrag() {
    if (!this.drag) return;
    this.drag.ctl.abort();
    this.drag.ghost?.remove();
    this.el.querySelector('.lifted')?.classList.remove('lifted');
    this.drag = null;
  }

  #key(e) {
    const step = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    const sq = e.target.closest('.sq')?.dataset.sq;
    if (e.key === 'Escape') { this.#closePromo(); this.selected = null; this.#paint(); }
    if (!step || !sq) return;
    e.preventDefault();
    const i = this.order.indexOf(sq), j = i + step;
    if (j < 0 || j > 63 || (Math.abs(step) === 1 && i >> 3 !== j >> 3)) return;
    this.squares.get(this.order[j]).focus();
  }
}

/** "Nxe5" → ot belgisi + "xe5" */
export function sanView(san, color) {
  const piece = /^[KQRBN]/.exec(san)?.[0];
  return h('span', { class: 'san', 'aria-label': san }, piece && pieceSvg(color, piece.toLowerCase()), piece ? san.slice(1) : san);
}

/** color tomoni olgan toshlar qatori: donalar, soni va ustunligi. line — ko'rilayotgan holatgacha bo'lgan yurishlar */
export function tookView(color, line, fen) {
  const took = capturedBy(line)[color], lead = materialLead(fen) * (color === 'w' ? 1 : -1);
  const total = Object.values(took).reduce((a, b) => a + b, 0), enemy = color === 'w' ? 'b' : 'w';
  const list = Object.entries(took).filter(([, n]) => n).map(([t, n]) => `${n} ${NAMES[t]}`).join(', ');
  return [
    ...(total ? [h('span', { class: 'took-pieces', role: 'img', 'aria-label': `Olingan toshlar: ${list}`, title: list },
      Object.entries(took).filter(([, n]) => n).map(([t, n]) => h('span', null, Array.from({ length: n }, () => pieceSvg(enemy, t))))),
    h('span', { class: 'took-count' }, `${total} ta`)] : []),
    ...(lead > 0 ? [h('b', { class: 'took-lead', title: 'Tosh ustunligi (piyoda 1, ot va fil 3, rux 5, farzin 9)' }, `+${lead}`)] : []),
  ];
}

export function movesList(moves) {
  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    rows.push(h('li', null, h('span', { class: 'n' }, `${i / 2 + 1}.`), sanView(moves[i], 'w'), moves[i + 1] ? sanView(moves[i + 1], 'b') : h('span')));
  }
  return rows;
}

// Ro'yxatda faqat muhim yurishlar belgilanadi; taxtada hammasi ko'rinadi
const KEY_VERDICTS = new Set(['brilliant', 'great', 'mistake', 'miss', 'blunder']);

/** O'yin ko'rinishi: taxta, ikki soat, yurishlar. O'yinchi ham, hakam ham shuni ishlatadi. */
export class GameView {
  constructor({ side = null, onMove = () => {} }) {
    this.side = side;
    this.flip = side ?? 'w';
    this.chess = new Chess();
    this.start = this.chess.fen();
    this.line = [];       // bajarilgan yurishlar (chess.js verbose, .after — yurishdan keyingi holat)
    this.cursor = null;   // ko'rilayotgan yurish raqami; null — eng oxirgi holat
    this.verdicts = [];
    this.board = new Board(onMove);
    this.top = this.#seat();
    this.bottom = this.#seat();
    this.fill = h('div', { class: 'eval-fill' });
    this.evalLabel = h('span', { class: 'eval-label' });
    this.evalBar = h('div', { class: 'eval', role: 'img', hidden: true }, this.fill, this.evalLabel);
    this.status = h('div', { class: 'game-status', role: 'status' });
    this.extra = h('div', { class: 'extra' });
    this.report = h('div', { class: 'extra' });
    this.moves = h('ol', { class: 'moves', 'aria-label': 'Yurishlar' });
    this.nav = h('div', { class: 'nav' }, [['⏮', 'Boshiga', () => 0], ['◀', 'Oldingi yurish', () => this.position() - 1], ['▶', 'Keyingi yurish', () => this.position() + 1], ['⏭', 'Oxirgi holat', () => this.line.length]]
      .map(([t, label, to]) => h('button', { type: 'button', class: 'btn', 'aria-label': label, title: label, onclick: () => this.goTo(to()) }, t)));
    this.controls = h('div', { class: 'controls' });
    this.el = h('section', { class: 'game' },
      h('div', { class: 'table-side' }, this.top.el, h('div', { class: 'board-row' }, this.evalBar, this.board.el), this.bottom.el),
      h('div', { class: 'sheet' }, this.status, this.extra, this.moves, this.nav, this.report, this.controls));
    this.timer = setInterval(() => this.#clocks(), 100);
    this.onKey = (e) => {
      const to = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!to || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') || e.target.closest?.('.board, input, select, textarea')) return;
      e.preventDefault();
      this.goTo(this.position() + to);
    };
    document.addEventListener('keydown', this.onKey);
  }

  destroy() { clearInterval(this.timer); document.removeEventListener('keydown', this.onKey); }

  #seat() {
    const name = h('div', { class: 'seat-name' }), clock = h('div', { class: 'clock' });
    const took = h('div', { class: 'took' });
    return { el: h('div', { class: 'seat' }, h('div', { class: 'seat-who' }, name, took), clock), name, clock, took };
  }

  update(g) {
    this.game = g;
    this.at = performance.now();
    const live = g.status === 'live';
    if (this.line.length !== g.moves.length || !this.drawn) {
      if (g.moves.length < this.line.length) { this.chess.reset(); this.line = []; }
      for (const san of g.moves.slice(this.line.length)) this.line.push(this.chess.move(san));
      // Yangi yurish kelsa, o'yinchi joriy holatga qaytadi; hakam eski yurishni ko'rayotgan bo'lsa, o'sha joyda qoladi
      if (this.side || this.cursor > this.line.length) this.cursor = null;
      this.#list();
      this.drawn = true;
    }
    for (const [seat, c] of [[this.bottom, this.flip], [this.top, this.flip === 'w' ? 'b' : 'w']]) {
      const p = c === 'w' ? g.white : g.black;
      seat.color = c;
      seat.name.replaceChildren(h('i', { class: `disc ${c}` }), person(p));
      seat.el.classList.toggle('active', live && g.turn === c);
    }
    this.status.className = `game-status ${g.status}`;
    this.status.replaceChildren(...this.#statusText(g));
    this.#position();
    this.#clocks();
  }

  // ───── Yurishlar bo'ylab yurish ─────

  position() { return this.cursor ?? this.line.length; }

  goTo(n) {
    const i = Math.max(0, Math.min(this.line.length, n));
    this.cursor = i === this.line.length ? null : i;
    this.#position();
  }

  #position() {
    const i = this.position(), m = this.line[i - 1], g = this.game;
    this.board.set({
      fen: m?.after ?? this.start, orientation: this.flip, last: m ? [m.from, m.to] : null,
      movable: g.status === 'live' && this.cursor === null ? this.side : null,
    });
    this.board.badge(m ? this.verdicts[i - 1] : null, m?.to);
    for (const seat of [this.top, this.bottom]) seat.took.replaceChildren(...tookView(seat.color, this.line.slice(0, i), m?.after ?? this.start));
    for (const b of this.moves.querySelectorAll('button')) {
      const on = Number(b.dataset.ply) === i;
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      if (on) {
        const top = b.parentElement.offsetTop, box = this.moves;
        if (top < box.scrollTop || top + b.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 2;
      }
    }
    const [first, prev, next, last] = this.nav.children;
    first.disabled = prev.disabled = i === 0;
    next.disabled = last.disabled = i === this.line.length;
    this.nav.hidden = !this.line.length;
    this.onCursor?.();
  }

  #list() {
    const cell = (ply) => {
      const m = this.line[ply - 1], v = KEY_VERDICTS.has(this.verdicts[ply - 1]) ? this.verdicts[ply - 1] : null;
      return m ? h('button', { type: 'button', 'data-ply': ply, class: v ? `v-${v}` : null, title: v ? `${VERDICTS[v].title}: ${VERDICTS[v].hint}` : null, onclick: () => this.goTo(ply) }, sanView(m.san, m.color), v && verdictIcon(v)) : h('span');
    };
    const rows = [];
    for (let i = 0; i < this.line.length; i += 2) rows.push(h('li', null, h('span', { class: 'n' }, `${i / 2 + 1}.`), cell(i + 1), cell(i + 2)));
    this.moves.replaceChildren(...(rows.length ? rows : [h('li', { class: 'empty' }, 'Hali yurish qilinmadi')]));
  }

  // ───── Tahlil uchun ─────

  setVerdicts(list) { this.verdicts = list; this.#list(); this.#position(); }
  setArrow(move) { this.board.arrow(move); }

  /** Ustunlik ustuni: oq qism oqning yutish ehtimoliga teng */
  setEval(e) {
    this.evalBar.hidden = !e;
    if (!e) return;
    const over = e.over && e.mate === undefined;
    this.fill.style.height = `${over ? 50 : winChance(e)}%`;
    this.evalLabel.textContent = evalText(e);
    this.evalBar.classList.toggle('flip', this.flip === 'b');
    this.evalBar.classList.toggle('black-up', (e.mate ?? e.cp ?? 0) < 0);
    this.evalBar.setAttribute('aria-label', `Ustunlik: ${evalText(e)}`);
  }

  /** n-holatdagi UCI yurishning SAN yozuvi */
  sanAt(n, uci) {
    const c = new Chess(this.line[n - 1]?.after ?? this.start);
    try { return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return null; }
  }

  /** Taxtada mot yoki durang bo'lsa, dvigatelsiz aniq baho */
  finalState() {
    if (this.chess.isCheckmate()) return { mate: this.chess.turn() === 'w' ? -1 : 1, over: true };
    return this.chess.isDraw() ? { cp: 0, over: true } : null;
  }

  #statusText(g) {
    if (g.status === 'pending') return ['Raund boshlanishi kutilmoqda'];
    if (g.status === 'paused') return ['O‘yin to‘xtatilgan. Soat yurmayapti'];
    if (g.status === 'done') {
      const mine = this.side && g.result !== '1/2-1/2' && g.result !== '0-0'
        ? ((g.result === '1-0') === (this.side === 'w') ? 'Siz yutdingiz' : 'Siz yutqazdingiz') : g.result === '1/2-1/2' ? 'Durang' : null;
      return [h('b', null, resultText(g.result)), ` ${[mine, reasonText(g.reason)].filter(Boolean).join(', ')}`];
    }
    if (this.side) return [g.turn === this.side ? 'Sizning navbatingiz' : 'Raqib o‘ylamoqda'];
    return [g.turn === 'w' ? 'Oq yuradi' : 'Qora yuradi'];
  }

  #clocks() {
    const g = this.game;
    if (!g) return;
    for (const seat of [this.top, this.bottom]) {
      let ms = g.clock[seat.color];
      if (g.status === 'live' && g.turn === seat.color) ms -= performance.now() - this.at;
      const text = clockText(ms);
      if (seat.clock.textContent !== text) seat.clock.textContent = text;
      seat.clock.classList.toggle('low', ms < 30000 && g.status !== 'done');
    }
  }

  turnAround() { this.flip = this.flip === 'w' ? 'b' : 'w'; if (this.game) this.update(this.game); }
}
