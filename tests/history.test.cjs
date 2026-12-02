const {test} = require("node:test");
const assert = require("node:assert/strict");
require("../src/history.js");

test("replaying or settling a launch updates one throw, and interrupted firsts stay outside the denominator", () => {
  const attempt = SkyHistory.session({id: "moon", variant: 2, poi: "地标", place: "点位"});
  const grenade = {id: 1, born: 0.8};
  const pending = SkyHistory.entryFor(attempt, {grenade});
  const settled = SkyHistory.entryFor(attempt, {grenade, outcome: {damage: 0, offset: {depth: -4, side: 1.4}}});
  const totals = SkyHistory.updateTotals(null, null, pending);
  assert.deepEqual([totals.total, totals.settled, totals.firsts], [1, 0, 0]);
  assert.equal(SkyHistory.updateTotals(totals, pending, pending), null);
  assert.equal(settled.at, pending.at);
  SkyHistory.updateTotals(totals, pending, settled);
  assert.deepEqual([totals.total, totals.settled, totals.hits, totals.firsts, totals.firstHits], [1, 1, 0, 1, 0]);
  assert.deepEqual(totals.directions, {short: 1, long: 0, left: 0, right: 1});
  assert.equal(SkyHistory.updateTotals(totals, settled, settled), null);
  assert.equal(SkyHistory.updateTotals(totals, settled, pending), null);
  SkyHistory.updateTotals(totals, null, {...settled, shot: 2, damage: 40});
  SkyHistory.updateTotals(totals, null, {...settled, round: "another", damage: 60});
  assert.deepEqual([totals.total, totals.settled, totals.hits, totals.firsts, totals.firstHits], [3, 3, 2, 2, 1]);
  assert.notEqual(attempt.round, SkyHistory.session({id: "moon", variant: 2}).round);
});

test("miss, hit and knockout emit independent immutable blast outcomes; shots after the knockout stay ungraded", () => {
  globalThis.SkySim = {
    data: {draw: 0.5, fuse: 2, maxRadius: 4},
    stepGrenade(g) {g.done = true;},
    result(g) {return {distance: g.id, shielded: g.id === 1, blast: [0, 80, 140, 90][g.id - 1]};},
    throwOffset(_origin, _target, p) {return {depth: p[0], side: 0, height: 0};}
  };
  require("../src/round.js");
  const round = SkyRound.create(99);
  round.action = "ready";
  round.shots = 4;
  round.projectiles = [1, 2, 3, 4].map(id => ({
    id, p: [id, 0, 0], born: id * 0.01, age: 1, nextSample: 2,
    done: false, path: [[0, 0, 0]], explodedAt: null
  }));
  const events = SkyRound.step(round, 0.1, {boxes: [], target: [0, 0, 0]}, {});
  const blasts = events.filter(event => event.type === "blast");
  assert.deepEqual(blasts.map(e => e.outcome?.damage), [0, 80, 120, undefined]);
  assert.equal(blasts[0].outcome.covered, true);
  assert.equal(blasts[2].outcome.offset.depth, 3);
  assert.equal(events.filter(e => e.type === "kill").length, 1);
  assert.deepEqual([round.shots, round.hitShots], [4, 2]);
});
