import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { toPgn } from '../web/pgn.js';

test('PGN: teglar, natija va qayta o\'qish', () => {
  const moves = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7'.split(' ');
  const g = { tournament: 'Maktab "A" \\ kubogi', round: 2, board: 3, white: { name: 'Anvar G‘aniyev' }, black: { name: 'Olim' }, moves, result: '1-0', startedAt: new Date(2026, 0, 5, 10).getTime() };
  const pgn = toPgn(g);
  assert.match(pgn, /\[Event "Maktab \\"A\\" \\\\ kubogi"\]/);
  assert.match(pgn, /\[Date "2026.01.05"\]\n\[Round "2.3"\]/);
  assert.ok(pgn.split('\n').slice(8).every((l) => l.length < 80));
  const c = new Chess();
  c.loadPgn(toPgn({ ...g, tournament: 'Kubok' }));
  assert.deepEqual(c.history(), moves);
  assert.equal(c.getHeaders().Result, '1-0');
  for (const result of [null, '0-0']) assert.match(toPgn({ ...g, result, startedAt: null }), /\?\?\.\?\?"\][\s\S]*\*\n$/);
});
