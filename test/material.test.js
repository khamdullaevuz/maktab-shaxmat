import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { captureCounts, capturedBy, materialLead } from '../web/material.js';

test('olingan toshlar va ustunlik', () => {
  const c = new Chess();
  assert.equal(materialLead(c.fen()), 0);
  for (const m of 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5'.split(' ')) c.move(m);
  const took = capturedBy(c.history({ verbose: true }));
  assert.deepEqual([took.w, took.b], [{ p: 1, n: 0, b: 1, r: 0, q: 0 }, { p: 1, n: 1, b: 0, r: 0, q: 0 }]);
  assert.deepEqual(captureCounts(c.history()), { w: 2, b: 2 });
  assert.equal(materialLead(c.fen()), 0);
});

test('farzinga aylanish va yo\'lakay olish', () => {
  const c = new Chess('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(materialLead(c.fen()), -4);
  c.move('axb8=Q+');
  assert.equal(materialLead(c.fen()), 9);
  assert.equal(capturedBy(c.history({ verbose: true })).w.r, 1);
  const e = new Chess();
  for (const m of 'e4 a6 e5 d5 exd6'.split(' ')) e.move(m);
  assert.equal(capturedBy(e.history({ verbose: true })).w.p, 1);
  assert.equal(materialLead(e.fen()), 1);
});
