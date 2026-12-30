import { captureCounts, materialLead } from './material.js';
import { clockText, h, person, pill, reasonText, resultText } from './lib.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
};
const xy = (sq) => ['abcdefgh'.indexOf(sq[0]), 8 - Number(sq[1])];

/** Faqat ko'rish uchun yengil taxta: butun taxta bitta SVG */
class MiniBoard {
  constructor() {
    const dark = Array.from({ length: 32 }, (_, i) => { const y = i >> 2, x = (i % 4) * 2 + (y % 2 ? 0 : 1); return `M${x} ${y}h1v1h-1z`; }).join('');
    this.last = svgEl('g', { class: 'mini-last' });
    this.pieces = svgEl('g', {});
    this.el = svgEl('svg', { viewBox: '0 0 8 8', class: 'mini', 'aria-hidden': 'true' },
      svgEl('rect', { width: 8, height: 8, class: 'mini-light' }), svgEl('path', { d: dark, class: 'mini-dark' }), this.last, this.pieces);
  }

  set(fen, last) {
    this.last.replaceChildren(...(last ?? []).map((sq) => { const [x, y] = xy(sq); return svgEl('rect', { x, y, width: 1, height: 1 }); }));
    this.pieces.replaceChildren(...fen.split(' ')[0].split('/').flatMap((row, y) => {
      let x = 0;
      const out = [];
      for (const c of row) {
        if (c >= '1' && c <= '8') { x += Number(c); continue; }
        const low = c.toLowerCase();
        out.push(svgEl('svg', { x, y, width: 1, height: 1, viewBox: '0 0 40 40' }, svgEl('use', { href: `/pieces.svg#${c === low ? 'b' : 'w'}${low}` })));
        x += 1;
      }
      return out;
    }));
  }
}

class LiveCard {
  constructor(g) {
    this.board = new MiniBoard();
    this.seats = Object.fromEntries(['w', 'b'].map((c) => {
      const clock = h('span', { class: 'mini-clock' }), took = h('span', { class: 'mini-took' });
      return [c, { clock, took, el: h('div', { class: 'mini-seat' }, h('i', { class: `disc ${c}` }), person(c === 'w' ? g.white : g.black), took, clock) }];
    }));
    this.state = h('span', { class: 'mini-state' });
    this.el = h('a', { class: 'live-card', href: `#/g/${g.id}` },
      h('div', { class: 'mini-head' }, h('span', null, h('b', null, g.tournament), h('small', null, `${g.round}-raund, ${g.board}-taxta`)), this.state),
      this.seats.b.el, this.board.el, this.seats.w.el);
    this.update(g);
  }

  update(g) {
    if (this.game && g.moves.length < this.game.moves.length) return; // eskirgan javob
    if (this.game?.fen !== g.fen) this.board.set(g.fen, g.last);
    this.game = g;
    this.at = performance.now();
    this.state.replaceChildren(g.status === 'done' ? h('span', { class: 'strong' }, resultText(g.result), h('small', null, reasonText(g.reason)))
      : g.status === 'paused' ? pill('To‘xtatilgan', 'paused') : pill(`${Math.floor(g.moves.length / 2) + 1}-yurish`, 'live'));
    const count = captureCounts(g.moves), lead = materialLead(g.fen);
    for (const c of ['w', 'b']) {
      const more = c === 'w' ? lead : -lead, { el, took } = this.seats[c];
      el.classList.toggle('active', g.status === 'live' && g.turn === c);
      took.title = 'Olingan toshlar soni va tosh ustunligi';
      took.replaceChildren(...(count[c] ? [`${count[c]} ta`] : []), ...(more > 0 ? [h('b', { class: 'took-lead' }, `+${more}`)] : []));
    }
    this.tick();
  }

  tick() {
    const g = this.game;
    for (const c of ['w', 'b']) {
      const run = g.status === 'live' && g.turn === c;
      const ms = g.clock[c] - (run ? performance.now() - this.at : 0), { clock } = this.seats[c], text = clockText(ms);
      if (clock.textContent !== text) clock.textContent = text;
      clock.classList.toggle('low', ms < 30000 && g.status !== 'done');
    }
  }
}

const KEEP_DONE = 15000; // tugagan o'yin natijasi shuncha vaqt ko'rinib turadi, ms

/** Jonli o'yinlar taxtalari: har yurish o'z taxtasida yangilanadi, sahifa qayta chizilmaydi */
export class LiveBoards {
  constructor(onCount) {
    this.onCount = onCount;
    this.cards = new Map();
    this.el = h('div', { class: 'live-grid' });
    this.timer = setInterval(() => { for (const c of this.cards.values()) c.tick(); }, 200);
  }

  /** Serverdagi to'liq ro'yxat */
  sync(list) {
    const ids = new Set(list.map((g) => g.id));
    for (const [id, c] of this.cards) if (!ids.has(id) && c.game.status !== 'done') this.#drop(id);
    for (const g of list) this.#put(g);
    this.#count();
  }

  /** Bitta o'yindagi o'zgarish */
  update(g) { this.#put(g); this.#count(); }

  #put(g) {
    const card = this.cards.get(g.id), live = g.status === 'live' || g.status === 'paused';
    if (card) {
      const was = card.game.status;
      card.update(g);
      if (was !== 'done' && card.game.status === 'done') setTimeout(() => { this.#drop(g.id); this.#count(); }, KEEP_DONE);
    } else if (live) {
      const added = new LiveCard(g);
      this.cards.set(g.id, added);
      const order = ({ game: a }, { game: b }) => a.tournament.localeCompare(b.tournament) || a.tid.localeCompare(b.tid) || a.round - b.round || a.board - b.board;
      const after = [...this.cards.values()].filter((c) => c !== added && order(added, c) < 0).sort(order)[0];
      this.el.insertBefore(added.el, after?.el ?? null);
    }
  }

  #drop(id) { this.cards.get(id)?.el.remove(); this.cards.delete(id); }
  #count() { this.onCount([...this.cards.values()].filter((c) => c.game.status !== 'done').length, this.cards.size); }
  destroy() { clearInterval(this.timer); }
}
