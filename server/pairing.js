/** Juftlash va jadval hisoblash: holatsiz, sof funksiyalar. */

const SCORE = { '1-0': [1, 0], '0-1': [0, 1], '1/2-1/2': [0.5, 0.5], '0-0': [0, 0] };

/** games: [{white, black, result}], byes: [playerId] */
export function standings(playerIds, games, byes) {
  const rows = new Map(playerIds.map((id) => [id, {
    id, points: 0, wins: 0, draws: 0, losses: 0, byes: 0, buchholz: 0, sb: 0, opponents: [], colors: [],
  }]));
  for (const id of byes) {
    const r = rows.get(id);
    if (r) { r.points += 1; r.byes += 1; }
  }
  for (const g of games) {
    const w = rows.get(g.white), b = rows.get(g.black);
    if (!w || !b) continue;
    w.opponents.push(g.black); b.opponents.push(g.white);
    w.colors.push('w'); b.colors.push('b');
    if (!g.result) continue;
    const [sw, sb] = SCORE[g.result];
    for (const [r, s] of [[w, sw], [b, sb]]) {
      r.points += s;
      if (s === 1) r.wins++; else if (s === 0.5) r.draws++; else r.losses++;
    }
  }
  for (const r of rows.values()) for (const o of r.opponents) r.buchholz += rows.get(o).points;
  for (const g of games) {
    if (!g.result || !rows.has(g.white) || !rows.has(g.black)) continue;
    const [sw, sb] = SCORE[g.result];
    rows.get(g.white).sb += sw * rows.get(g.black).points;
    rows.get(g.black).sb += sb * rows.get(g.white).points;
  }
  const list = [...rows.values()].sort(compareRows);
  list.forEach((r, i) => {
    r.rank = i > 0 && compareRows(list[i - 1], r) === 0 ? list[i - 1].rank : i + 1;
  });
  return list;
}

const compareRows = (a, b) =>
  b.points - a.points || b.buchholz - a.buchholz || b.sb - a.sb || b.wins - a.wins;

/** Rang balansi: kim kamroq oq o'ynagan bo'lsa, o'sha oq oladi. */
function colorize(a, b, flip) {
  const diff = (r) => r.colors.reduce((s, c) => s + (c === 'w' ? 1 : -1), 0);
  const da = diff(a), db = diff(b);
  if (da !== db) return da < db ? [a.id, b.id] : [b.id, a.id];
  const la = a.colors.at(-1), lb = b.colors.at(-1);
  if (la !== lb) return la === 'b' || lb === 'w' ? [a.id, b.id] : [b.id, a.id];
  return flip ? [b.id, a.id] : [a.id, b.id];
}

/**
 * Shveytsariya tizimi. rows — o'rin bo'yicha tartiblangan standings qatorlari.
 * Takroriy uchrashuv faqat boshqa iloj bo'lmaganda ruxsat etiladi.
 */
export function swissPair(rows) {
  let pool = [...rows];
  let bye = null;
  if (pool.length % 2) {
    const least = Math.min(...pool.map((r) => r.byes));
    bye = pool.findLast((r) => r.byes === least);
    pool = pool.filter((r) => r !== bye);
  }
  let pairs = null;
  for (let repeats = 0; !pairs; repeats++) pairs = search(pool, repeats);
  return { pairs: pairs.map(([a, b], i) => colorize(a, b, i % 2 === 1)), bye: bye?.id ?? null };
}

function search(pool, maxRepeats) {
  let steps = 0;
  const go = (left, repeats) => {
    if (!left.length) return [];
    if (++steps > 20000) return null;
    const [a, ...rest] = left;
    const same = rest.filter((r) => r.points === a.points).length;
    // Bir xil ochkolilar guruhida yuqori yarim pastki yarim bilan o'ynaydi
    const ideal = same ? Math.floor((same + 1) / 2) - (same % 2 ? 1 : 0) : 0;
    const order = rest.map((r, i) => ({ r, i }))
      .sort((x, y) => (y.r.points - x.r.points) || Math.abs(x.i - ideal) - Math.abs(y.i - ideal));
    const fresh = order.filter(({ r }) => !a.opponents.includes(r.id));
    const again = repeats > 0 ? order.filter(({ r }) => a.opponents.includes(r.id)) : [];
    for (const [list, cost] of [[fresh, 0], [again, 1]]) {
      for (const { r, i } of list) {
        const tail = go(rest.filter((_, k) => k !== i), repeats - cost);
        if (tail) return [[a, r], ...tail];
        if (steps > 20000) return null;
      }
    }
    return null;
  };
  // Cheklov tugasa va barcha takrorga ruxsat bo'lsa ham birinchi urinish doim topiladi
  return go(pool, maxRepeats);
}

/** Aylanma tizim (Berger usuli). round 1 dan boshlanadi. */
export function roundRobinPair(ids, round) {
  const list = ids.length % 2 ? [...ids, null] : [...ids];
  const n = list.length;
  const fixed = list[n - 1];
  const ring = list.slice(0, n - 1);
  const shift = (round - 1) % (n - 1);
  const rot = ring.map((_, i) => ring[(i + shift) % (n - 1)]);
  const pairs = [];
  let bye = null;
  const add = (a, b) => {
    if (a === null || b === null) bye = a ?? b;
    else pairs.push([a, b]);
  };
  add(...(round % 2 ? [rot[0], fixed] : [fixed, rot[0]]));
  for (let i = 1; i < n / 2; i++) {
    add(...(i % 2 ? [rot[n - 1 - i], rot[i]] : [rot[i], rot[n - 1 - i]]));
  }
  return { pairs, bye };
}

/** Olimpiya tizimi uchun birinchi to'r: bo'sh joylar alohida juftlarga tushadi. */
export function knockoutSlots(ids) {
  let size = 2;
  while (size < ids.length) size *= 2;
  const byes = size - ids.length;
  const slots = [];
  let i = 0;
  for (let m = 0; m < size / 2; m++) slots.push(ids[i++], m < byes ? null : ids[i++]);
  return slots;
}

export function defaultRounds(format, n) {
  if (format === 'round') return n % 2 ? n : n - 1;
  return Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));
}
