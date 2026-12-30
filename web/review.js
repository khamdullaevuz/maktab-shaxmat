import { Stockfish, VERDICTS, describeMove, evalText, judgeMoves } from './analysis.js';
import { sanView } from './board.js';
import { verdictIcon } from './icons.js';
import { action, h, toast } from './lib.js';

let book = null;
const loadBook = async () => { book ??= await fetch('/openings.json').then((r) => (r.ok ? r.json() : null)).catch(() => null); return book; };

/**
 * O'yin tahlili paneli, GameView'ga ulanadi. Tugagan o'yinni ham, ketayotganini ham tahlil qiladi:
 * o'yin davom etsa, har yangi yurishdan keyin update() chaqiriladi va tahlil o'sha joydan davom etadi.
 */
export class Review {
  constructor(gv) {
    this.gv = gv;
    this.key = `tahlil-4-${gv.game.id}`;
    this.evals = [];      // evals[i] — i ta yurishdan keyingi holat bahosi
    this.result = null;
    this.box = h('div', { class: 'review' });
    this.note = h('div', { class: 'note', 'aria-live': 'polite' });
    gv.extra.replaceChildren(this.box, this.note);
    gv.onCursor = () => this.#show();
    try { this.evals = JSON.parse(localStorage.getItem(this.key)) ?? []; } catch { /* buzilgan yozuv */ }
    if (!Array.isArray(this.evals) || this.evals.length > gv.line.length + 1) this.evals = [];
    if (this.evals.length) this.#finish();
    this.#idle();
    this.#show();
  }

  get #live() { return this.gv.game.status !== 'done'; }

  /** O'yin yangilandi: yangi yurish yoki natija */
  update() {
    if (this.engine) this.wake?.(); else this.#idle();
  }

  #idle() {
    const ready = this.evals.length > this.gv.line.length && !this.#live;
    const label = ready ? '' : this.evals.length ? 'Tahlilni davom ettirish' : this.#live ? 'Stockfish bilan jonli tahlil' : 'Stockfish bilan tahlil qilish';
    if (this.label === label) return;
    this.label = label;
    this.box.replaceChildren(...(label ? [action(label, () => { this.run(); }, 'primary')] : []));
  }

  async run() {
    if (this.engine) return;
    const { gv } = this, engine = this.engine = new Stockfish();
    const bar = h('progress', { 'aria-label': 'Tahlil jarayoni' });
    const text = h('span', null, 'Stockfish yuklanmoqda…');
    this.label = null;
    this.box.replaceChildren(h('div', { class: 'progress' }, text, bar, action('To‘xtatish', () => engine.close())));
    try {
      for (;;) {
        const i = this.evals.length, { line } = gv;
        if (i > line.length) {
          await this.#finish();
          if (this.closed || (!this.#live && this.evals.length > gv.line.length)) break;
          if (this.evals.length <= gv.line.length) continue;
          bar.hidden = true;
          text.textContent = 'Jonli tahlil yoqilgan: yangi yurish kutilmoqda';
          await Promise.race([engine.failed, new Promise((ok) => { this.wake = ok; })]);
          continue;
        }
        const uci = line.slice(0, i).map((m) => m.from + m.to + (m.promotion ?? ''));
        const e = (i === line.length ? gv.finalState() : null) ?? await engine.evaluate(uci, i % 2 ? 'b' : 'w');
        if (this.closed) return;
        this.evals.push(e);
        bar.hidden = false;
        bar.max = gv.line.length + 1;
        bar.value = i + 1;
        text.textContent = `Tahlil: ${Math.min(i + 1, gv.line.length)}/${gv.line.length} yurish`;
        this.#save();
        this.#show();
      }
    } catch (e) {
      if (this.closed) return;
      if (e.message !== 'To‘xtatildi') toast(e.message, 'bad');
      if (this.evals.length) await this.#finish();
    } finally { engine.close(); this.engine = this.wake = null; }
    if (this.closed) return;
    this.#idle();
    this.#show();
  }

  #save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.evals)); } catch { this.#dropOld(); }
  }

  /** Xotira to'lsa, eski tahlillar o'chadi (ular qayta hisoblanadi) */
  #dropOld() { for (const k of Object.keys(localStorage)) if (k.startsWith('tahlil-')) localStorage.removeItem(k); }

  /** Hozirgacha baholangan yurishlar bo'yicha turlar va hisobot */
  async #finish() {
    await loadBook();
    if (this.closed) return;
    const r = this.result = judgeMoves(this.gv.line.slice(0, this.evals.length - 1), this.evals, book);
    this.gv.setVerdicts(r.moves.map((m) => m.verdict));
    if (!r.moves.length) return;
    const pct = (s) => (s.accuracy === null ? '–' : `${s.accuracy.toFixed(0)}%`);
    this.gv.report.replaceChildren(
      ...(r.opening ? [h('p', { class: 'opening' }, h('small', null, 'Debyut'), r.opening)] : []),
      h('table', { class: 'summary' },
        h('thead', null, h('tr', null, h('th', null, 'Yurish turi'), h('th', { class: 'num' }, 'Oq'), h('th', { class: 'num' }, 'Qora'))),
        h('tbody', null,
          h('tr', { class: 'accuracy' }, h('th', { scope: 'row' }, 'Aniqlik'), h('td', { class: 'num' }, pct(r.w)), h('td', { class: 'num' }, pct(r.b))),
          Object.entries(VERDICTS).map(([v, { title, hint }]) => h('tr', { class: `v-${v}` },
            h('th', { scope: 'row' }, h('div', null, verdictIcon(v), h('span', null, title, h('small', null, hint)))),
            ...[r.w, r.b].map((s) => h('td', { class: `num ${s.counts[v] ? '' : 'zero'}` }, s.counts[v])))))));
  }

  #show() {
    const { gv } = this, i = gv.position(), m = gv.line[i - 1];
    // Yangi yurish hali hisoblanayotgan bo'lsa, ustun oxirgi bahoda turadi
    gv.setEval(this.evals[i] ?? (this.engine && this.evals.at(-1)) ?? null);
    if (!m) { this.note.replaceChildren(h('p', { class: 'muted' }, 'Boshlang‘ich holat. Yurishni bosing yoki ← → tugmalaridan foydalaning.')); gv.setArrow(null); return; }
    const judged = this.result?.moves[i - 1], before = this.evals[i - 1], after = this.evals[i];
    const showBest = judged && !['book', 'best', 'great'].includes(judged.verdict) && before.best && before.best !== m.from + m.to + (m.promotion ?? '');
    const best = showBest ? gv.sanAt(i - 1, before.best) : null;
    gv.setArrow(best ? [before.best.slice(0, 2), before.best.slice(2, 4)] : null);
    this.note.replaceChildren(
      h('p', { class: `note-head ${judged ? `v-${judged.verdict}` : ''}` }, judged && verdictIcon(judged.verdict),
        h('b', null, `${Math.ceil(i / 2)}${i % 2 ? '.' : '…'} `, sanView(m.san, m.color)), judged && h('span', null, VERDICTS[judged.verdict].title, h('small', null, VERDICTS[judged.verdict].hint))),
      h('p', null, describeMove(m)),
      ...(judged ? [h('p', { class: 'muted' }, `Ustunlik: ${evalText(before)} → ${evalText(after)}.${best ? ` Eng yaxshisi: ${best}.` : ''}`)] : []));
  }

  destroy() { this.closed = true; this.engine?.close(); }
}
