/** O'yin tahlili: Stockfish bilan gaplashish va yurishlarga baho berish. Barcha baholar oq tomondan. */

import { Engine } from './engine.js';

/** Tartib — hisobotdagi tartib. title — nomi, hint — o'zbekcha izohi */
export const VERDICTS = {
  brilliant: { title: 'Brilliant', hint: 'ajoyib qurbon' },
  great: { title: 'Great', hint: 'yagona kuchli yurish' },
  best: { title: 'Best', hint: 'eng yaxshi yurish' },
  excellent: { title: 'Excellent', hint: 'a’lo yurish' },
  good: { title: 'Good', hint: 'yaxshi yurish' },
  book: { title: 'Book', hint: 'debyut nazariyasi' },
  inaccuracy: { title: 'Inaccuracy', hint: 'noaniq yurish' },
  mistake: { title: 'Mistake', hint: 'xato' },
  miss: { title: 'Miss', hint: 'boy berilgan imkoniyat' },
  blunder: { title: 'Blunder', hint: 'qo‘pol xato' },
};
const PIECE = { p: 'piyoda', n: 'ot', b: 'fil', r: 'rux', q: 'farzin', k: 'shoh' };

/** Oqning yutish ehtimoli, 0–100 */
export function winChance(e) {
  if (e.mate !== undefined) return e.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, e.cp));
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}

export function evalText(e) {
  if (e.over) return e.mate === undefined ? '½' : 'Mot';
  if (e.mate !== undefined) return `${e.mate < 0 ? '−' : ''}M${Math.abs(e.mate)}`;
  const v = Math.abs(e.cp / 100).toFixed(1);
  return v === '0.0' ? '0.0' : `${e.cp > 0 ? '+' : '−'}${v}`;
}

/** "info ..." qatoridan baho. side — yuradigan tomon. Chegara qiymatlari (bound) o'tkazib yuboriladi. */
export function parseInfo(line, side) {
  const m = /\bscore (cp|mate) (-?\d+)\b(?! (?:upper|lower)bound)/.exec(line);
  if (!m) return null;
  const v = Number(m[2]) * (side === 'w' ? 1 : -1);
  if (m[1] === 'cp') return { cp: v || 0 };
  return { mate: v || (side === 'w' ? -1 : 1) };
}

/**
 * Kitob yurishlari: o'yindagi oxirgi nomlangan debyut holatigacha bo'lgan hamma yurish.
 * Orada nomsiz holatlar ko'pi bilan 3 ta bo'lishi mumkin. → { plies, name }
 */
export function openingOf(line, book) {
  let plies = 0, name = null;
  for (let i = 0; i < line.length && i < plies + 4; i++) {
    const id = book.positions[line[i].after.split(' ', 2).join(' ')];
    if (id !== undefined) { plies = i + 1; name = book.names[id]; }
  }
  return { plies, name };
}

/** Yurishdan keyin raqib urishlar bilan yutib oladigan moddiy ustunlik: piyodadan ortiq bo'lsa — qurbon */
export function isSacrifice(m) {
  if (m.piece === 'k' || m.piece === 'p') return false;
  const won = { p: 100, n: 320, b: 330, r: 500, q: 900 }[m.captured] ?? 0;
  return new Engine(m.after).exchange() - won > 110;
}

/**
 * line — yurishlar (chess.js verbose), evals — har bir pozitsiya bahosi (yurishlar + 1 ta):
 * { cp | mate, best, second: { cp | mate } }, book — debyutlar bazasi yoki null
 */
export function judgeMoves(line, evals, book = null) {
  const opening = book ? openingOf(line, book) : { plies: 0, name: null };
  const moves = [];
  line.forEach((m, i) => {
    const mine = (e) => (m.color === 'w' ? winChance(e) : 100 - winChance(e));
    const before = mine(evals[i]), after = mine(evals[i + 1]);
    const isBest = evals[i].best === m.from + m.to + (m.promotion ?? '');
    const loss = isBest ? 0 : Math.max(0, before - after);
    const second = evals[i].second ? mine(evals[i].second) : null;
    const prev = moves[i - 1];
    const recapture = m.captured && line[i - 1]?.captured && line[i - 1].to === m.to;
    let verdict;
    if (i < opening.plies) verdict = 'book';
    // Boshqa yo'l bilan ham oson yutiladigan yoki yutqazilgan holatda qurbon "ajoyib" sanalmaydi
    else if (loss <= 2 && after >= 50 && second !== null && second < 97 && isSacrifice(m)) verdict = 'brilliant';
    else if (isBest && second !== null && before - second >= 10 && before >= 40 && !recapture) verdict = 'great';
    else if (isBest) verdict = 'best';
    else if (loss <= 2) verdict = 'excellent';
    else if (loss <= 5) verdict = 'good';
    else if (loss <= 10) verdict = 'inaccuracy';
    // Raqib xatosidan foydalanilmadi, lekin holat hali yomon emas
    else if (prev?.loss > 10 && before >= 60 && after >= 40) verdict = 'miss';
    else verdict = loss <= 20 ? 'mistake' : 'blunder';
    moves.push({ verdict, loss: verdict === 'book' ? 0 : loss });
  });
  const side = (c) => {
    const own = moves.filter((_, i) => line[i].color === c);
    const acc = own.map((m) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * m.loss) - 3.1669)));
    return {
      accuracy: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null,
      counts: Object.fromEntries(Object.keys(VERDICTS).map((v) => [v, own.filter((m) => m.verdict === v).length])),
    };
  };
  return { moves, opening: opening.name, w: side('w'), b: side('b') };
}

/** Yurishning so'z bilan tavsifi: "Oq ot f3 dagi filni oldi, shoh berdi" */
export function describeMove(m) {
  const who = m.color === 'w' ? 'Oq' : 'Qora';
  let text;
  if (m.flags.includes('k')) text = `${who} qisqa rokirovka qildi`;
  else if (m.flags.includes('q')) text = `${who} uzun rokirovka qildi`;
  else if (m.captured) text = `${who} ${PIECE[m.piece]} ${m.to} dagi ${PIECE[m.captured]}ni oldi`;
  else text = `${who} ${PIECE[m.piece]} ${m.from} dan ${m.to} ga yurdi`;
  if (m.promotion) text += ` va ${PIECE[m.promotion]}ga aylandi`;
  if (m.san.endsWith('#')) text += '. Mot';
  else if (m.san.endsWith('+')) text += ', shoh berdi';
  return `${text}.`;
}

/** Stockfish 19 (lite, bir oqimli) — alohida worker, UCI protokoli */
export class Stockfish {
  constructor() {
    this.worker = new Worker('/vendor/stockfish-19-lite-single.js');
    this.failed = new Promise((_, no) => { this.fail = no; });
    this.failed.catch(() => {});
    this.worker.onerror = () => this.fail(new Error('Stockfish ishga tushmadi. Brauzerni yangilab ko‘ring'));
    this.worker.onmessage = ({ data }) => this.onLine?.(String(data));
    this.ready = this.#ask('uci', (l) => l === 'uciok').then(() => this.worker.postMessage('setoption name MultiPV value 2')).then(() => this.#ask('isready', (l) => l === 'readyok'));
  }

  #ask(cmd, done, onLine = () => {}) {
    return Promise.race([this.failed, new Promise((ok) => {
      this.onLine = (l) => { if (done(l)) ok(l); else onLine(l); };
      this.worker.postMessage(cmd);
    })]);
  }

  async evaluate(uciMoves, side) {
    await this.ready;
    const lines = [];
    this.worker.postMessage(`position startpos${uciMoves.length ? ` moves ${uciMoves.join(' ')}` : ''}`);
    const end = await this.#ask('go depth 16 movetime 1000', (l) => l.startsWith('bestmove'), (l) => {
      const score = l.startsWith('info') ? parseInfo(l, side) : null;
      if (score) lines[/ multipv 2 /.test(l) ? 1 : 0] = score;
    });
    return { ...(lines[0] ?? { cp: 0 }), best: end.split(' ')[1], second: lines[1] };
  }

  close() { this.worker.terminate(); this.fail(new Error('To‘xtatildi')); }
}
