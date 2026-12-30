// chess-openings paketidan web/openings.json yasaydi: npm run openings
// Kalit — donalar joylashuvi va navbat (FEN'ning birinchi ikki maydoni), qiymat — debyut nomining raqami.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { eco } = require(require.resolve('chess-openings/package.json').replace('package.json', 'dist/chess/openings/eco.js'));
const names = [], ids = new Map(), positions = {};
for (const [epd, { name }] of Object.entries(eco)) {
  if (!name) continue;
  if (!ids.has(name)) { ids.set(name, names.length); names.push(name); }
  positions[epd.split(' ', 2).join(' ')] = ids.get(name);
}
fs.writeFileSync(new URL('../web/openings.json', import.meta.url), JSON.stringify({ names, positions }));
console.log(`${Object.keys(positions).length} holat, ${names.length} nom`);
