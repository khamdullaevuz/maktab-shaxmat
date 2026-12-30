/** Olingan toshlar va tosh ustunligi */
export const POINTS = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Yurishlar (chess.js verbose) bo'yicha: har tomon raqibning qaysi toshlarini olgani */
export function capturedBy(line) {
  const out = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const m of line) if (m.captured) out[m.color][m.captured] += 1;
  return out;
}

/** SAN yozuvlari bo'yicha faqat soni: "x" bor yurish — tosh olingan */
export function captureCounts(sans) {
  const out = { w: 0, b: 0 };
  sans.forEach((san, i) => { if (san.includes('x')) out[i % 2 ? 'b' : 'w'] += 1; });
  return out;
}

/** Taxtadagi toshlar farqi, ochkoda: musbat — oq ustun. Farzinga aylangan piyoda ham hisobga olinadi */
export function materialLead(fen) {
  let sum = 0;
  for (const c of fen.split(' ')[0]) {
    const p = POINTS[c.toLowerCase()];
    if (p) sum += c === c.toLowerCase() ? -p : p;
  }
  return sum;
}
