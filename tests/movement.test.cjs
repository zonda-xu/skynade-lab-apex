const assert = require('node:assert/strict');
const test = require('node:test');
require('../src/sim.js');
require('../src/controls.js');

const sim = globalThis.SkySim;
const scene = { spawn: [0, 0, 0], boxes: [] };

function walk(keys, stick, yaw = 0) {
  const actor = sim.player(scene);
  const pressed = new Set(keys);
  for (let tick = 0; tick < 60; tick++) {
    sim.move(actor, scene, pressed, yaw, sim.data.step, false, stick);
  }
  return actor;
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `expected ${expected}, got ${actual}`);
}

test('half stick walks at half speed, in the direction of the camera', () => {
  const actor = walk([], { x: 0, y: -0.5 }, Math.PI / 2);
  close(actor.vx, sim.data.walk * 0.5);
  close(actor.vz, 0);
  assert.ok(actor.x > 0);
});

test('analog strafing and WASD combine without increasing maximum speed', () => {
  const actor = walk(['KeyW'], { x: 1, y: 0 });
  close(Math.hypot(actor.vx, actor.vz), sim.data.walk);
  close(actor.vx, -actor.vz);
  assert.ok(actor.vx > 0);
  const cancelling = walk(['KeyW'], { x: 0, y: 1 });
  close(cancelling.x, 0);
  close(cancelling.z, 0);
});

test('full-stick forward and keyboard-only forward preserve the same movement', () => {
  const legacy = walk(['KeyW']);
  const fullStick = walk([], { x: 0, y: -1 });
  close(legacy.vz, -sim.data.walk);
  close(legacy.z, fullStick.z);
  close(legacy.vz, fullStick.vz);
});

test('click-to-sprint persists with analog forward after releasing the click; centering cancels it', () => {
  const input = globalThis.SkyControls.input();
  input.down('L3', 'sprint', 'toggle', true);
  assert.equal(input.movement('toggle', true, -1).has('ShiftLeft'), true);
  input.up('L3');
  assert.equal(input.movement('toggle', true, -1).has('ShiftLeft'), true);
  assert.equal(input.movement('toggle', true, 0).has('ShiftLeft'), false);
  assert.equal(input.movement('toggle', true, -1).has('ShiftLeft'), false);
});

test('one input source can release while another still holds the same action', () => {
  const input = globalThis.SkyControls.input();
  assert.equal(input.down('RT', 'fire', 'toggle', true), true);
  assert.equal(input.down('Mouse0', 'fire', 'toggle', true), false);
  assert.equal(input.up('RT'), null);
  assert.equal(input.held('fire'), true);
  assert.equal(input.up('Mouse0'), 'fire');
});
