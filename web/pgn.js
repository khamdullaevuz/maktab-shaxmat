/** O'yin (server gameView) → PGN matni */
export function toPgn(g) {
  const day = g.startedAt ? new Date(g.startedAt) : null;
  const pad = (n) => String(n).padStart(2, '0');
  // PGN'da "0-0" natijasi yo'q, tugamagan o'yin ham "*"
  const result = ['1-0', '0-1', '1/2-1/2'].includes(g.result) ? g.result : '*';
  const tags = {
    Event: g.tournament, Site: '?', Date: day ? `${day.getFullYear()}.${pad(day.getMonth() + 1)}.${pad(day.getDate())}` : '????.??.??',
    Round: `${g.round}.${g.board}`, White: g.white?.name ?? '?', Black: g.black?.name ?? '?', Result: result,
  };
  const head = Object.entries(tags).map(([k, v]) => `[${k} "${String(v).replace(/[\r\n]+/g, ' ').replace(/[\\"]/g, '\\$&')}"]`);
  const words = [...g.moves.map((san, i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)), result].join(' ');
  return `${head.join('\n')}\n\n${words.replace(/(.{1,79})(?: |$)/g, '$1\n')}`;
}
