import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyAction, newGame, publicView} from '../src/engine.js';
import {localView} from '../src/local-game.js';
import {buildPlayback} from '../src/playback.js';
import {GAME_SPEEDS} from '../src/preferences.js';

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

function framesFor(before, result, visualRandom = () => 0) {
  return buildPlayback(localView({state:before}), localView({state:result.state}), result.events, 1, visualRandom);
}

test('the first commit stays private and committed destinations reveal together before pieces move', () => {
  const state = setup({1:'blank'}, [0, 2], [2, 2, 1, 6]);
  const first = commit(state, 0, 1);
  assert.deepEqual(framesFor(state, first), []);
  const second = commit(first.state, 1, 1);
  const frames = framesFor(first.state, second);
  assert.deepEqual(frames.slice(0, 7).map(frame => frame.kind), ['reveal', 'move', 'dice', 'dice-result', 'dice', 'dice-result', 'move']);
  assert.deepEqual(frames[0].claims.map(move => move.to), [1, 1]);
  assert.deepEqual(frames[0].view.players.map(player => player.pos), [0, 2]);
  for (const frame of frames.slice(1, 6)) assert.deepEqual(frame.view.players.map(player => player.pos), [1, 1]);
  assert.deepEqual(frames[6].view.players.map(player => player.pos), [0, 1]);
  assert.equal(frames[6].motion.find(move => move.player === 0).from, 1);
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
  assert.deepEqual(missile.map(frame => frame.kind), ['card', 'dice', 'dice-result', 'effect', 'result']);
  assert.ok(missile.every(frame => frame.cardCell === 6 && frame.view.board[6] === null));
  assert.equal(missile.find(frame => frame.kind === 'dice-result').view.players[0].hp, 10);
  assert.equal(cards[2].view.players[0].hp, 9);
  const dealt = frames.filter(frame => frame.kind === 'refill');
  const refill = last.events.find(event => event.type === 'refill');
  assert.deepEqual(dealt.map(frame => frame.affected), refill.cells.map(cell => [cell]));
  const board = [...frames[frames.indexOf(dealt[0]) - 1].view.board];
  for (const [index, cell] of refill.cells.entries()) {
    board[cell] = last.state.board[cell];
    assert.deepEqual(dealt[index].view.board, board);
  }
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
  const settled = frames.find(frame => frame.kind === 'dice-result');
  const phaseCues = frames.filter(frame => frame.kind === 'phase');
  const strategy = frames[frames.indexOf(priority) - 1];
  assert.deepEqual(phaseCues.map(frame => frame.view.phase), [0, 2]);
  assert.equal(strategy.title, 'Strategy phase');
  assert.equal(strategy.view.board[6], 'shield');
  assert.ok(strategy.duration > 0 && strategy.duration < settled.duration);
  assert.equal(priority.title, 'Strategy roll to go first');
  assert.equal(priority.view.phase, 2);
  assert.deepEqual(priority.dice.map(({player, value}) => [player, value]), [[2,null], [1,null]]);
  assert.deepEqual(settled.dice.map(({player, value, marked}) => [player, value, marked]), [[2,2,false], [1,6,true]]);
  assert.deepEqual(frames.filter(frame => frame.kind === 'card').map(frame => frame.card), ['health','shield','jump']);
});

test('each phase names its roll for first in playback', () => {
  const cases = [['health', 'Health'], ['portal', 'Portal'], ['shield', 'Strategy'], ['bomb', 'Weapons'], ['mine', 'Mines']];
  for (const [card, phase] of cases) {
    const state = setup({0:card, 48:card}, [0, 48], [2, 6]);
    const first = commit(state, 0);
    const frames = framesFor(first.state, commit(first.state, 1));
    const roll = frames.find(frame => frame.kind === 'dice');
    assert.equal(roll.title, `${phase} roll to go first`);
  }
});

test('rerolls only tied cubes while the other dice hold their results', () => {
  const state = setup({1:'blank'}, [0, 2, 8, 9], [5, 5, 2, 3, 4, 6]);
  const first = commit(state, 0, 1);
  const second = commit(first.state, 1, 1);
  const third = commit(second.state, 2, 1);
  const randomValues = [.2, .8, .3, .4, .9, .1];
  const frames = framesFor(third.state, commit(third.state, 3, 1), () => randomValues.shift());
  const [settled, final] = frames.filter(frame => frame.kind === 'dice-result');
  const reroll = frames[frames.indexOf(final) - 1];
  assert.deepEqual(settled.dice.filter(die => die.tied).map(die => die.player), [0, 1]);
  assert.deepEqual(reroll.view.players.map(player => player.pos), [1, 1, 1, 1]);
  assert.deepEqual(reroll.dice, [{player:2,value:2,held:true}, {player:3,value:3,held:true},
    {player:0,value:null,delay:400}, {player:1,value:null,delay:0}]);
  assert.deepEqual(final.dice[0], {player:2,value:2,held:true});
  assert.deepEqual(final.dice.filter(die => die.marked).map(die => [die.player, die.value]), [[1,6]]);
});

test('a contested return shares the original cell through the placement choice', () => {
  const state = setup({}, [0, 2, 7], [1, 6, 1, 6]);
  const first = commit(state, 0, 1);
  const second = commit(first.state, 1, 1);
  const paused = commit(second.state, 2, 0);
  const frames = framesFor(second.state, paused);
  const fallback = frames.find(frame => frame.kind === 'dice' && frame.title === 'Contested return');
  assert.deepEqual(fallback.view.players.map(player => player.pos), [0, 1, 0]);
  assert.deepEqual(localView({state:paused.state}, 2).players.map(player => player.pos), [0, 1, 0]);
  assert.deepEqual(publicView(paused.state).players.map(player => player.pos), [0, 2, 7]);

  const placed = applyAction(paused.state, {type:'choose', player:2, round:1, choice:paused.state.choice.id, cell:8});
  const [placement] = framesFor(paused.state, placed);
  assert.deepEqual(placement.view.players.map(player => player.pos), [8, 1, 0]);
  assert.deepEqual(placement.motion.map(({player, from, to}) => [player, from, to]), [[0,0,8]]);
});

test('Cluster Bomb reveals the attacker’s roll before opponents roll and highlights the matching targets', () => {
  const state = setup({0:'cluster'}, [0, 6, 42, 48], [3, 4, 1, 5]);
  const first = commit(state, 0);
  const second = commit(first.state, 1);
  const third = commit(second.state, 2);
  const randomValues = [.6, .1, .95, .2];
  const frames = framesFor(third.state, commit(third.state, 3), () => randomValues.shift());
  const attack = frames.filter(frame => frame.card === 'cluster');
  const [reveal, attacker, opponents, settled] = attack;
  assert.deepEqual(attack.slice(0, 4).map(frame => frame.kind), ['card', 'dice', 'dice', 'dice-result']);
  assert.ok(attack.every(frame => frame.actor === 0));
  assert.equal(reveal.statement, 'Attacks with Cluster Bomb!');
  assert.equal(attacker.statement, reveal.statement);
  assert.deepEqual(attacker.dice, [{player:0, value:null, delay:0}]);
  assert.equal(attacker.duration, 700);
  assert.equal(opponents.statement, 'Players who rolled odd are hit');
  assert.equal(settled.statement, opponents.statement);
  assert.deepEqual(opponents.dice[0], {player:0, value:3, held:true, reference:true});
  assert.deepEqual(opponents.dice.slice(1).map(({player, value, delay}) => [player, value, delay]),
    [[1,null,0], [2,null,425], [3,null,50]]);
  assert.equal(opponents.duration, 1125);
  assert.deepEqual(settled.dice.filter(die => die.reference).map(die => [die.player, die.value]), [[0,3]]);
  assert.deepEqual(settled.dice.filter(die => die.marked).map(die => [die.player, die.value]), [[2,1], [3,5]]);
  assert.deepEqual(settled.view.players.map(player => player.hp), [10, 10, 10, 10]);
  assert.deepEqual(attack.find(frame => frame.kind === 'effect').affected, [42, 48]);
});

test('a frozen player’s Mine stays visible in playback until it detonates', () => {
  const state = setup({0:'freeze', 48:'mine'}, [0, 48]);
  const first = commit(state, 0);
  const frames = framesFor(first.state, commit(first.state, 1));
  const freeze = frames.find(frame => frame.kind === 'result' && frame.card === 'freeze');
  const trigger = frames.find(frame => frame.kind === 'card' && frame.card === 'mine');
  const damage = frames.find(frame => frame.kind === 'result' && frame.card === 'mine');
  assert.equal(freeze.view.board[48], 'mine');
  assert.equal(trigger.view.board[48], null);
  assert.equal(trigger.view.players[1].hp, 10);
  assert.equal(damage.view.players[1].hp, 9);
});

test('game speed scales every playback beat while preserving the events and board views', () => {
  const state = setup({0:'cluster'}, [0, 6, 42], [2, 4, 5]);
  const first = commit(state, 0);
  const second = commit(first.state, 1);
  const last = commit(second.state, 2);
  const args = [publicView(second.state), publicView(last.state), last.events];
  const atSpeed = timeScale => {
    const randomValues = [.6, .1, .95];
    return buildPlayback(...args, timeScale, () => randomValues.shift());
  };
  const fastFrames = atSpeed(1);
  assert.equal(fastFrames.find(frame => frame.kind === 'dice-result' && frame.card === 'cluster').statement,
    'Players who rolled even are hit');
  for (const timeScale of Object.values(GAME_SPEEDS)) {
    assert.deepEqual(atSpeed(timeScale), fastFrames.map(frame => ({
      ...frame, duration: frame.duration * timeScale,
      ...(frame.kind === 'dice' && {dice: frame.dice.map(die => die.value === null
        ? {...die, delay: die.delay * timeScale} : die)}),
    })));
  }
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
  assert.equal(hit.statement, 'Shield blocks Laser');
  assert.deepEqual(hit.view.players.map(player => player.hp), [10, 10, 9, 10]);
  assert.deepEqual(hit.view.players[1].held, []);
});

test('announces when Shield blocks a Rage-powered Pilfer', () => {
  const state = setup({0:'pilfer'}, [0, 48]);
  state.players[0].hp = 8;
  state.players[0].held = ['rage'];
  state.players[1].hp = 2;
  state.players[1].held = ['shield'];
  const first = commit(state, 0);
  const frames = framesFor(first.state, commit(first.state, 1));
  const attack = frames.find(frame => frame.kind === 'effect');
  const result = frames.find(frame => frame.kind === 'result' && frame.card === 'pilfer');
  assert.equal(attack.statement, 'Attacks with Pilfer + Rage!');
  assert.equal(attack.transfer, false);
  assert.equal(result.statement, 'Shield blocks Pilfer');
  assert.deepEqual(result.view.players.map(player => player.hp), [8, 2]);
  assert.deepEqual(result.view.players[1].held, []);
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

test('a Rage-powered Nuke or Pilfer announces the boost and displays the full damage', () => {
  for (const [card, name, attackerHP] of [['nuke', 'Nuke', 9], ['pilfer', 'Pilfer', 10]]) {
    const state = setup({0: card}, [0, 48]);
    state.players[0].hp = 9;
    state.players[0].held = ['rage'];
    const first = commit(state, 0);
    const frames = framesFor(first.state, commit(first.state, 1)).filter(frame => frame.card === card);
    assert.deepEqual(frames.map(frame => frame.kind), ['card', 'effect', 'result']);
    assert.ok(frames.every(frame => frame.statement === `Attacks with ${name} + Rage!`));
    assert.equal(frames[1].view.players[1].hp, 10);
    assert.deepEqual(frames[2].view.players.map(player => player.hp), [attackerHP, 8]);
    assert.deepEqual(frames[2].view.players[0].held, []);
    assert.match(frames[2].detail, /−2 HP/);
    if (card === 'pilfer') assert.match(frames[2].detail, /\+1 HP/);
  }
});

test('sole-target cards reveal and highlight the opponent without dice playback', () => {
  for (const [card, effect] of [['freeze', 'result'], ['control', 'result'], ['pilfer', 'effect']]) {
    const state = setup({0: card, 41: 'blank'}, [0, 48]);
    const first = commit(state, 0);
    const frames = framesFor(first.state, commit(first.state, 1));
    const actions = frames.filter(frame => frame.card === card);
    assert.equal(actions[0].kind, 'card', card);
    assert.equal(actions[1].kind, effect, card);
    assert.deepEqual(actions[1].affected, [48], card);
    assert.ok(!frames.some(frame => frame.dice), card);
  }
});
