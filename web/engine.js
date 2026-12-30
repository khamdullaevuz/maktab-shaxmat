/**
 * Kichik shaxmat dvigateli (0x88 taxta, alfa-beta, tinch qidiruv).
 * O'yinchining brauzerida ishlaydi, shuning uchun serverga yuk tushmaydi.
 */
const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const EP = 1, CASTLE = 2, DOUBLE = 4;
const LETTERS = ' pnbrqk';
const STEPS = {
  [N]: [-33, -31, -18, -14, 14, 18, 31, 33],
  [B]: [-17, -15, 15, 17],
  [R]: [-16, -1, 1, 16],
  [Q]: [-17, -16, -15, -1, 1, 15, 16, 17],
  [K]: [-17, -16, -15, -1, 1, 15, 16, 17],
};
const VALUE = [0, 100, 320, 330, 500, 900, 0];
const MATE = 100000;

// Oq uchun, 8-gorizontaldan 1-gorizontalgacha
const PST = {
  [P]: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  [N]: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  [B]: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  [R]: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  [Q]: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  [K]: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};
const KING_END = [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];

const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[4] = 12; CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14;
CASTLE_MASK[116] = 3; CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11;

const name = (sq) => 'abcdefgh'[sq & 7] + ((sq >> 4) + 1);
const from = (m) => m & 127;
const to = (m) => (m >> 7) & 127;
const promo = (m) => (m >> 14) & 7;
const flags = (m) => m >> 17;

class Timeout extends Error {}

export class Engine {
  constructor(fen) {
    this.b = new Int8Array(128);
    this.kings = { 1: 0, '-1': 0 };
    this.undoStack = [];
    this.nodes = 0;
    this.deadline = Infinity;
    const [rows, side, castle, ep] = fen.split(' ');
    rows.split('/').forEach((row, i) => {
      let sq = (7 - i) * 16;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') { sq += Number(ch); continue; }
        const type = LETTERS.indexOf(ch.toLowerCase());
        const color = ch === ch.toLowerCase() ? -1 : 1;
        this.b[sq] = type * color;
        if (type === K) this.kings[color] = sq;
        sq++;
      }
    });
    this.side = side === 'w' ? 1 : -1;
    this.castle = [...'KQkq'].reduce((s, c, i) => s | (castle.includes(c) ? 1 << i : 0), 0);
    this.ep = ep === '-' ? -1 : 'abcdefgh'.indexOf(ep[0]) + (Number(ep[1]) - 1) * 16;
  }

  attacked(sq, by) {
    const b = this.b;
    for (const d of [15, 17]) {
      const s = sq - by * d;
      if (!(s & 0x88) && b[s] === by * P) return true;
    }
    for (const d of STEPS[N]) { const s = sq + d; if (!(s & 0x88) && b[s] === by * N) return true; }
    for (const d of STEPS[Q]) {
      const diagonal = d & 1 && d !== 1 && d !== -1;
      let s = sq + d;
      if (!(s & 0x88) && b[s] === by * K) return true;
      while (!(s & 0x88)) {
        const p = b[s] * by;
        if (p) { if (p === Q || p === (diagonal ? B : R)) return true; break; }
        s += d;
      }
    }
    return false;
  }

  inCheck() { return this.attacked(this.kings[this.side], -this.side); }

  moves(capturesOnly = false) {
    const { b, side } = this;
    const out = [];
    const add = (f, t, fl = 0, pr = 0) => out.push(f | (t << 7) | (pr << 14) | (fl << 17));
    const pawn = (f, t, fl) => {
      const r = t >> 4;
      if (r === 0 || r === 7) for (const p of [Q, N, R, B]) add(f, t, fl, p);
      else add(f, t, fl);
    };
    for (let f = 0; f < 120; f++) {
      if (f & 0x88) { f += 7; continue; }
      const type = b[f] * side;
      if (type <= 0) continue;
      if (type === P) {
        const one = f + 16 * side;
        const last = (one >> 4) === 0 || (one >> 4) === 7;
        if (!b[one] && (!capturesOnly || last)) {
          pawn(f, one, 0);
          const two = one + 16 * side;
          if ((f >> 4) === (side === 1 ? 1 : 6) && !b[two]) add(f, two, DOUBLE);
        }
        for (const d of [15, 17]) {
          const t = f + d * side;
          if (t & 0x88) continue;
          if (b[t] * side < 0) pawn(f, t, 0);
          else if (t === this.ep) add(f, t, EP);
        }
        continue;
      }
      for (const d of STEPS[type]) {
        for (let t = f + d; !(t & 0x88); t += d) {
          if (b[t]) { if (b[t] * side < 0) add(f, t); break; }
          if (!capturesOnly) add(f, t);
          if (type === N || type === K) break;
        }
      }
      if (type === K && !capturesOnly) {
        const rights = side === 1 ? this.castle & 3 : this.castle >> 2;
        if (rights && !this.attacked(f, -side)) {
          if (rights & 1 && !b[f + 1] && !b[f + 2] && !this.attacked(f + 1, -side)) add(f, f + 2, CASTLE);
          if (rights & 2 && !b[f - 1] && !b[f - 2] && !b[f - 3] && !this.attacked(f - 1, -side)) add(f, f - 2, CASTLE);
        }
      }
    }
    return out;
  }

  /** false — shoh hujum ostida qoldi, yurish bekor qilindi */
  make(m) {
    const { b, side } = this;
    const f = from(m), t = to(m), fl = flags(m);
    const piece = b[f];
    const capSq = fl === EP ? t - 16 * side : t;
    this.undoStack.push(m, piece, b[capSq], this.castle, this.ep);
    b[capSq] = 0;
    b[f] = 0;
    b[t] = promo(m) ? promo(m) * side : piece;
    if (fl === CASTLE) {
      const [rf, rt] = t > f ? [f + 3, f + 1] : [f - 4, f - 1];
      b[rt] = b[rf]; b[rf] = 0;
    }
    if (piece === K * side) this.kings[side] = t;
    this.castle &= CASTLE_MASK[f] & CASTLE_MASK[t];
    this.ep = fl === DOUBLE ? f + 16 * side : -1;
    this.side = -side;
    if (this.attacked(this.kings[side], -side)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const s = this.undoStack;
    this.ep = s.pop();
    this.castle = s.pop();
    const cap = s.pop(), piece = s.pop(), m = s.pop();
    this.side = -this.side;
    const { b, side } = this;
    const f = from(m), t = to(m), fl = flags(m);
    b[t] = 0;
    b[f] = piece;
    b[fl === EP ? t - 16 * side : t] = cap;
    if (fl === CASTLE) {
      const [rf, rt] = t > f ? [f + 3, f + 1] : [f - 4, f - 1];
      b[rf] = b[rt]; b[rt] = 0;
    }
    if (piece === K * side) this.kings[side] = f;
  }

  perft(depth) {
    if (!depth) return 1;
    let n = 0;
    for (const m of this.moves()) if (this.make(m)) { n += this.perft(depth - 1); this.unmake(); }
    return n;
  }

  evaluate() {
    const b = this.b;
    let score = 0, heavy = 0;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (!p) continue;
      const type = p < 0 ? -p : p;
      if (type === K) continue;
      if (type !== P) heavy += VALUE[type];
      const i = p > 0 ? (7 - (sq >> 4)) * 8 + (sq & 7) : (sq >> 4) * 8 + (sq & 7);
      const v = VALUE[type] + PST[type][i];
      score += p > 0 ? v : -v;
    }
    const table = heavy < 2700 ? KING_END : PST[K];
    const w = this.kings[1], k = this.kings[-1];
    score += table[(7 - (w >> 4)) * 8 + (w & 7)] - table[(k >> 4) * 8 + (k & 7)];
    if (heavy < 2700 && Math.abs(score) > 300) {
      // Yutuqli endshpilda raqib shohini chetga siqish va yaqinlashish
      const win = score > 0 ? 1 : -1;
      const lose = this.kings[-win];
      const edge = Math.max(Math.abs((lose & 7) - 3.5), Math.abs((lose >> 4) - 3.5));
      const dist = Math.max(Math.abs((w & 7) - (k & 7)), Math.abs((w >> 4) - (k >> 4)));
      score += win * (edge * 10 - dist * 5);
    }
    return score * this.side;
  }

  #sort(list, first, killer) {
    const { b } = this;
    const score = (m) => {
      if (m === first) return 1e6;
      const cap = Math.abs(b[to(m)]);
      if (cap) return 10000 + VALUE[cap] * 10 - Math.abs(b[from(m)]);
      if (promo(m)) return 9000 + promo(m);
      if (m === killer) return 8000;
      return this.history[m & 0x3fff];
    };
    const keyed = list.map((m) => [score(m), m]);
    keyed.sort((x, y) => y[0] - x[0]);
    return keyed.map((x) => x[1]);
  }

  #quiet(alpha, beta, ply) {
    this.#count();
    const stand = this.evaluate();
    if (stand >= beta || ply > 40) return stand;
    if (stand > alpha) alpha = stand;
    let best = stand;
    for (const m of this.#sort(this.moves(true))) {
      if (!this.make(m)) continue;
      const s = -this.#quiet(-beta, -alpha, ply + 1);
      this.unmake();
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (alpha >= beta) break;
    }
    return best;
  }

  #count() {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new Timeout();
  }

  #search(depth, alpha, beta, ply) {
    const check = this.inCheck();
    if (check) depth++;
    if (depth <= 0 || ply > 30) return this.#quiet(alpha, beta, ply);
    this.#count();
    let best = -Infinity;
    for (const m of this.#sort(this.moves(), 0, this.killers[ply])) {
      const quiet = !this.b[to(m)] && !promo(m);
      if (!this.make(m)) continue;
      const s = -this.#search(depth - 1, -beta, -alpha, ply + 1);
      this.unmake();
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (quiet) { this.killers[ply] = m; this.history[m & 0x3fff] = Math.min(7000, this.history[m & 0x3fff] + depth * depth); }
        break;
      }
    }
    if (best === -Infinity) return check ? -MATE + ply : 0;
    return best;
  }

  /** Har bir ildiz yurishining bahosi. seen — partiyada uchragan pozitsiyalar (takrorlashdan qochish uchun). */
  think({ depth, ms = Infinity, exact = false, seen = new Set() }) {
    this.killers = [];
    this.history = new Int32Array(0x4000);
    this.deadline = performance.now() + ms;
    let root = [];
    for (const m of this.moves()) {
      if (!this.make(m)) continue;
      root.push({ m, score: 0, repeat: seen.has(this.key()) });
      this.unmake();
    }
    const saved = this.undoStack.length;
    for (let d = 1; d <= depth && root.length; d++) {
      let alpha = -Infinity;
      const done = [];
      const snapshot = [this.b.slice(), { ...this.kings }, this.side, this.castle, this.ep];
      try {
        for (const r of root) {
          this.make(r.m);
          const s = r.repeat ? 0 : -this.#search(d - 1, -Infinity, exact ? Infinity : -alpha, 1);
          this.unmake();
          done.push({ ...r, score: s });
          if (s > alpha) alpha = s;
        }
      } catch (e) {
        if (!(e instanceof Timeout)) throw e;
        [this.b, this.kings, this.side, this.castle, this.ep] = snapshot;
        this.undoStack.length = saved;
        // Chuqurlik chala: birinchi (eng yaxshi) yurish ulgurgan bo'lsagina ishonchli
        if (done.length) root = [...done.sort((x, y) => y.score - x.score), ...root.filter((r) => !done.some((x) => x.m === r.m))];
        break;
      }
      root = done.sort((x, y) => y.score - x.score);
      if (root[0].score > MATE - 100) break;
    }
    return root.map(({ m, score }) => ({
      from: name(from(m)), to: name(to(m)), promotion: promo(m) ? LETTERS[promo(m)] : undefined, score,
    }));
  }

  /** Faqat urishlar bo'yicha moddiy hisob (yuradigan tomon foydasiga, santipiyodada) */
  exchange(alpha = -Infinity, beta = Infinity, depth = 8) {
    let best = 0;
    if (best >= beta || !depth) return best;
    alpha = Math.max(alpha, best);
    const list = this.moves(true).map((m) => [flags(m) === EP ? 100 : VALUE[Math.abs(this.b[to(m)])], m]).sort((x, y) => y[0] - x[0]);
    for (const [won, m] of list) {
      const gain = won + (promo(m) ? VALUE[promo(m)] - 100 : 0);
      if (!this.make(m)) continue;
      const s = gain - this.exchange(gain - beta, gain - alpha, depth - 1);
      this.unmake();
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (alpha >= beta) break;
    }
    return best;
  }

  key() { return `${this.b.join()}${this.side}`; }
}

export const LEVELS = [
  { id: 1, title: 'Boshlang‘ich', depth: 1, noise: 140, blunder: 0.25 },
  { id: 2, title: 'Oson', depth: 2, noise: 60, blunder: 0.06 },
  { id: 3, title: 'O‘rta', depth: 3, noise: 15, blunder: 0 },
  { id: 4, title: 'Qiyin', depth: 20, ms: 1500, noise: 0, blunder: 0 },
];

/** fens — partiyadagi oldingi pozitsiyalar */
export function chooseMove(fen, levelId, fens = [], random = Math.random) {
  const level = LEVELS.find((l) => l.id === levelId) ?? LEVELS[1];
  const list = new Engine(fen).think({
    depth: level.depth, ms: level.ms, exact: level.noise > 0,
    seen: new Set(fens.map((f) => new Engine(f).key())),
  });
  if (!list.length) return null;
  if (random() < level.blunder) return list[Math.floor(random() * list.length)];
  if (!level.noise) return list[0];
  // Bir yurishda mot bo'lsa, hatto kuchsiz bot ham uni o'tkazib yubormaydi
  if (list[0].score > MATE - 100) return list[0];
  return list.map((m) => ({ m, s: m.score + (random() - 0.5) * 2 * level.noise })).sort((a, b) => b.s - a.s)[0].m;
}
