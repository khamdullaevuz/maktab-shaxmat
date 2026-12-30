import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { Engine, chooseMove } from '../web/engine.js';

test('perft: yurishlar soni ma\'lum qiymatlarga teng', () => {
  const cases = [
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197281],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ];
  for (const [fen, d, n] of cases) assert.equal(new Engine(fen).perft(d), n, fen);
});

test('bir yurishda motni topadi', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  for (const level of [2, 3, 4]) {
    const m = chooseMove(fen, level, [], () => 0.5);
    assert.equal(m.from + m.to, 'd1d8');
  }
});

test('kuchli daraja kuchsizini yutadi, barcha yurishlar qonuniy', () => {
  const c = new Chess();
  const fens = [];
  while (!c.isGameOver() && c.history().length < 160) {
    fens.push(c.fen());
    c.move(chooseMove(c.fen(), c.turn() === 'w' ? 3 : 1, fens));
  }
  assert.ok(c.isCheckmate(), c.fen());
  assert.equal(c.turn(), 'b');
});
