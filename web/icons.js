/** Yurish turlari belgisi: rangli doira ichida oq shakl. */
const NS = 'http://www.w3.org/2000/svg';
const line = (d, w = 2.4) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const bang = (x) => `<path d="M${x - 1.6} 5.6a.6.6 0 0 1 .6-.6h2a.6.6 0 0 1 .6.6l-.5 7.700a.6.6 0 0 1-.6.6h-1a.6.6 0 0 1-.6-.6z" fill="#fff"/><circle cx="${x}" cy="17.2" r="1.7" fill="#fff"/>`;
const ask = (x) => `${line(`M${x - 2.7} 8.600a2.800 2.800 0 1 1 4.500 2.300c-1.100.8-1.700 1.400-1.700 2.700`, 2.3)}<circle cx="${x + 0.1}" cy="17.3" r="1.6" fill="#fff"/>`;

export const ICONS = {
  brilliant: { color: '#1fae93', shape: bang(8.9) + bang(15.1) },
  great: { color: '#5b8bb5', shape: bang(12) },
  best: { color: '#6ea43b', shape: '<path d="M12 4.600l2.250 4.700 5.150.65-3.800 3.550 1 5.100L12 16.100l-4.600 2.500 1-5.100-3.800-3.550 5.150-.65z" fill="#fff" stroke="#fff" stroke-width=".8" stroke-linejoin="round"/>' },
  excellent: { color: '#6ea43b', shape: '<rect x="5.600" y="10.600" width="2.700" height="7.200" rx=".7" fill="#fff"/><path d="M9.400 17.100v-6.300l2.700-5.300c.2-.4.6-.6 1-.5 1.100.3 1.700 1.300 1.400 2.400l-.6 2.500h3.200c1.100 0 1.900 1 1.600 2.100l-1.100 4.500c-.2.8-.9 1.300-1.700 1.300h-5.800a.7.7 0 0 1-.7-.7z" fill="#fff"/>' },
  good: { color: '#86a969', shape: line('M7 12.600l3.400 3.400L17.200 8.600', 2.7) },
  book: { color: '#b98a62', shape: '<path d="M11.300 8.100C9.800 7 7.700 6.600 5.500 6.800v9.300c2.200-.2 4.300.2 5.800 1.300zM12.700 8.100c1.500-1.100 3.600-1.500 5.800-1.300v9.300c-2.200-.2-4.300.2-5.800 1.300z" fill="#fff"/>' },
  inaccuracy: { color: '#e0ab1b', shape: ask(8.8) + bang(16) },
  mistake: { color: '#ee8a35', shape: ask(12) },
  miss: { color: '#ef6a5c', shape: line('M8 8l8 8M16 8l-8 8', 2.8) },
  blunder: { color: '#d9341f', shape: ask(8.4) + ask(15.8) },
};

const parser = new DOMParser();
export function verdictIcon(verdict, cls = '') {
  const { color, shape } = ICONS[verdict];
  const svg = parser.parseFromString(`<svg xmlns="${NS}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="${color}"/>${shape}</svg>`, 'image/svg+xml').documentElement;
  svg.setAttribute('class', `vi ${cls}`);
  svg.setAttribute('aria-hidden', 'true');
  return document.importNode(svg, true);
}
