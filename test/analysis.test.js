import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { describeMove, evalText, isSacrifice, judgeMoves, openingOf, parseInfo, winChance } from '../web/analysis.js';

const play = (moves, fen) => { const c = new Chess(fen); return moves.split(' ').map((m) => c.move(m)); };
const book = JSON.parse(fs.readFileSync(new URL('../web/openings.json', import.meta.url)));
const verdict = (fen, san, before, after) => judgeMoves(play(san, fen), [before, after]).moves[0].verdict;

test('Stockfish bahosi oq tomonga o\'giriladi', () => {
  assert.deepEqual(parseInfo('info depth 10 score cp 35 nodes 1', 'w'), { cp: 35 });
  assert.deepEqual(parseInfo('info depth 10 score cp 35 nodes 1', 'b'), { cp: -35 });
  assert.deepEqual(parseInfo('info score mate 3 pv', 'b'), { mate: -3 });
  assert.equal(parseInfo('info depth 9 score cp 50 lowerbound nodes 1', 'w'), null);
  assert.equal(winChance({ cp: 0 }), 50);
  const evals = [{ cp: 120 }, { cp: -40 }, { cp: 0 }, { mate: -2 }, { mate: 1, over: true }, { cp: 0, over: true }];
  assert.deepEqual(evals.map(evalText), ['+1.2', '−0.4', '0.0', '−M2', 'Mot', '½']);
});

test('kitob: oxirgi nomlangan debyut holatigacha', () => {
  const ruy = openingOf(play('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 h3 h6'), book);
  assert.equal(ruy.plies, 10);
  assert.match(ruy.name, /Ruy Lopez/);
  assert.equal(openingOf(play('a4 h5 Ra3 Rh6 Rb3'), book).plies, 1);
});

test('qurbon va oddiy almashuvni farqlaydi', () => {
  // Legal moti: farzin qoldiriladi
  assert.ok(isSacrifice(play('e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5').at(-1)));
  assert.ok(!isSacrifice(play('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6').at(-1)), 'filni otga almashish');
  assert.ok(!isSacrifice(play('e4 d5 exd5 Qxd5').at(-1)));
  assert.ok(!isSacrifice(play('d4 d5 c4').at(-1)), 'piyoda gambiti');
});

test('yurish turlari', () => {
  const legal = play('e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6').at(-1).after;
  assert.equal(verdict(legal, 'Nxe5', { cp: 300, best: 'f3e5', second: { cp: 60 } }, { cp: 300 }), 'brilliant');
  assert.equal(verdict(legal, 'Nxe5', { mate: 5, best: 'f3e5', second: { mate: 9 } }, { mate: 4 }), 'best', 'baribir yutilgan holat');
  assert.equal(verdict(legal, 'h3', { cp: 200, best: 'h2h3', second: { cp: 0 } }, { cp: 200 }), 'great');
  assert.equal(verdict(legal, 'h3', { cp: 60, best: 'h2h3', second: { cp: 50 } }, { cp: 60 }), 'best');
  const loss = (cp) => verdict(legal, 'h3', { cp: 0, best: 'd2d3' }, { cp });
  assert.deepEqual([-10, -40, -80, -160, -400].map(loss), ['excellent', 'good', 'inaccuracy', 'mistake', 'blunder']);
  // Raqib xato qildi, javobda ustunlik qo'ldan boy berildi
  const r = judgeMoves(play('h6 h3', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'), [{ cp: 0, best: 'e7e5' }, { cp: 300, best: 'e2e4' }, { cp: 0 }]);
  assert.deepEqual(r.moves.map((m) => m.verdict), ['blunder', 'miss']);
  assert.equal(r.w.counts.miss, 1);
  assert.equal(r.b.counts.blunder, 1);
});

test('yurish tavsifi', () => {
  assert.equal(describeMove(play('f3 e5 g4 Qh4#').at(-1)), 'Qora farzin d8 dan h4 ga yurdi. Mot.');
  assert.match(describeMove(play('O-O', 'r3k3/8/8/8/8/8/8/R3K2R w KQq - 0 1')[0]), /qisqa rokirovka/);
  assert.equal(describeMove(play('axb8=Q+', '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1')[0]), 'Oq piyoda b8 dagi ruxni oldi va farzinga aylandi, shoh berdi.');
});
