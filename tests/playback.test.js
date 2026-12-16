import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyAction, newGame, publicView} from '../src/engine.js';
import {buildPlayback} from '../src/playback.js';

function setup(cards, positions, dice = []) {
  const state = newGame({count:positions.length, seed:12});
  state.board.fill(null);
  for (const [cell, id] of Object.entries(cards)) state.board[cell] = id;
  positions.forEach((cell, player) => { state.players[player].pos = cell; });
  state.dice = dice;
  return state;
}

function commit(state, player, cell = state.players[player].pos) {
  return applyAction(state, {type:'commit', player, cell, round:state.round});
}

function framesFor(before, result) {
  return buildPlayback(publicView(before), publicView(result.state), result.events);
}

test('the first commit stays private and committed destinations reveal together before pieces move', () => {
  const state = setup({1:'blank'}, [0, 2], [2, 2, 1, 6]);
  const first = commit(state, 0, 1);
  assert.deepEqual(framesFor(state, first), []);
  const second = commit(first.state, 1, 1);
  const frames = framesFor(first.state, second);
  assert.deepEqual(frames.slice(0, 4).map(frame => frame.kind), ['reveal', 'dice', 'dice', 'move']);
  assert.deepEqual(frames[0].claims.map(move => move.to), [1, 1]);
  assert.deepEqual(frames[0].view.players.map(player => player.pos), [0, 2]);
  assert.deepEqual(frames[3].view.players.map(player => player.pos), [0, 1]);
  assert.ok(frames.every(frame => !frame.view.legal.length));
});

test('reveals the played card, clears its tile until refill, and applies HP in the outcome', () => {
  const state = setup({0:'health', 6:'missile', 42:'mine'}, [0, 6, 42], [1, 6]);
  state.players[0].hp = 9;
  const first = commit(state, 0);
  const second = commit(first.state, 1);
  const last = commit(second.state, 2);
  const before = structuredClone(second.state);
  const frames = framesFor(second.state, last);
  const cards = frames.filter(frame => frame.kind === 'card');
  assert.deepEqual(cards.map(frame => frame.card), ['health', 'missile', 'mine']);
  assert.equal(cards[0].title, 'You play Health');
  assert.equal(cards[0].cardCell, 0);
  assert.equal(cards[0].view.board[0], null);
  assert.equal(cards[0].view.board[6], 'missile');
  assert.equal(cards[0].view.players[0].hp, 9);
  assert.equal(frames.find(frame => frame.kind === 'result' && frame.card === 'health').view.players[0].hp, 10);
  assert.equal(cards[1].view.board[0], null);
  const missile = frames.filter(frame => frame.card === 'missile');
  assert.deepEqual(missile.map(frame => frame.kind), ['card', 'dice', 'effect', 'result']);
  assert.ok(missile.every(frame => frame.cardCell === 6 && frame.view.board[6] === null));
  assert.equal(missile.find(frame => frame.kind === 'dice').view.players[0].hp, 10);
  assert.equal(cards[2].view.players[0].hp, 9);
  assert.equal(frames.at(-1).kind, 'refill');
  assert.deepEqual(frames.at(-1).view.board, last.state.board);
  assert.deepEqual(frames.at(-1).view.players, last.state.players);
  assert.deepEqual(second.state, before);
});

test('a phase lights up before its priority dice and before its first card is played', () => {
  const state = setup({0:'health', 6:'shield', 42:'jump'}, [0, 6, 42], [2, 6]);
  const first = commit(state, 0);
  const second = commit(first.state, 1);
  const last = commit(second.state, 2);
  const frames = framesFor(second.state, last);
  const priority = frames.find(frame => frame.kind === 'dice');
  const phaseCues = frames.filter(frame => frame.kind === 'phase');
  const strategy = frames[frames.indexOf(priority) - 1];
  assert.deepEqual(phaseCues.map(frame => frame.view.phase), [0, 2]);
  assert.equal(strategy.title, 'Strategy phase');
  assert.equal(strategy.view.board[6], 'shield');
  assert.ok(strategy.duration > 0 && strategy.duration < priority.duration);
  assert.equal(priority.title, 'Strategy priority');
  assert.equal(priority.view.phase, 2);
  assert.deepEqual(priority.rolls, [{player:2,value:2}, {player:1,value:6}]);
  assert.deepEqual(frames.filter(frame => frame.kind === 'card').map(frame => frame.card), ['health','shield','jump']);
});

test('plays the Portal reveal before pausing and shows travel only after an exit is chosen', () => {
  const state = setup({0:'portal', 14:'portal'}, [0, 48]);
  const first = commit(state, 0);
  const paused = commit(first.state, 1);
  const frames = framesFor(first.state, paused);
  assert.equal(paused.events.find(event => event.type === 'choice').choiceType, 'portal');
  assert.deepEqual(frames.map(frame => frame.kind), ['reveal', 'move', 'phase', 'card', 'result']);
  assert.equal(frames.at(-1).view.board[0], null);
  assert.equal(frames.at(-1).view.board[14], 'portal');
  assert.equal(frames.at(-1).view.players[0].pos, 0);
  assert.equal(paused.state.choice.player, 0);

  const chosen = applyAction(paused.state, {type:'choose', player:0, round:1, choice:paused.state.choice.id, cell:14});
  const after = framesFor(paused.state, chosen);
  assert.equal(after[0].kind, 'travel');
  assert.equal(after[0].cardCell, 14);
  assert.equal(after[0].view.players[0].pos, 14);
  assert.equal(after[0].view.board[14], null);
  assert.equal(after.at(-1).kind, 'refill');
});

test('shows the Laser path and its actual targets before damage or Shield consumption', () => {
  const state = setup({24:'laser'}, [24, 27, 45, 16]);
  state.players[1].held = ['shield'];
  const a = commit(state, 0);
  const b = commit(a.state, 1);
  const c = commit(b.state, 2);
  const last = commit(c.state, 3);
  const frames = framesFor(c.state, last);
  const beam = frames.find(frame => frame.kind === 'effect');
  const hit = frames.find(frame => frame.kind === 'result' && frame.card === 'laser');
  assert.equal(beam.card, 'laser');
  assert.equal(beam.statement, 'Attacks with Laser!');
  assert.equal(beam.area.length, 13);
  assert.ok(beam.area.includes(21) && beam.area.includes(3));
  assert.ok(!beam.area.includes(16));
  assert.deepEqual(beam.affected, [27, 45]);
  assert.deepEqual(beam.view.players.map(player => player.hp), [10, 10, 10, 10]);
  assert.deepEqual(beam.view.players[1].held, ['shield']);
  assert.deepEqual(hit.view.players.map(player => player.hp), [10, 10, 9, 10]);
  assert.deepEqual(hit.view.players[1].held, []);
});

test('only shows a Pilfer transfer when the attacker receives health', () => {
  for (const hp of [9, 10]) {
    const state = setup({0:'pilfer'}, [0, 48]);
    state.players[0].hp = hp;
    const first = commit(state, 0);
    const frames = framesFor(first.state, commit(first.state, 1));
    const attack = frames.find(frame => frame.kind === 'effect');
    assert.deepEqual(attack.affected, [48]);
    assert.equal(attack.transfer, hp === 9);
    assert.deepEqual(attack.view.players.map(player => player.hp), [hp, 10]);
  }
});
