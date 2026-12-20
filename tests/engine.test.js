import test from 'node:test';
import assert from 'node:assert/strict';
import {CARDS, applyAction, eliminateDisconnected, legalMoves, newGame, publicView} from '../src/engine.js';
import {botDecision, BOT_LEVELS} from '../src/bots.js';
import {decodeSave} from '../src/save-format.js';
import {playLocal, startLocal} from '../src/local-game.js';

function scenario(positions, cards = {}, dice = []) {
  const state = newGame({count: positions.length, seed: 3});
  state.board.fill(null);
  positions.forEach((cell, id) => { state.players[id].pos = cell; });
  for (const [cell, card] of Object.entries(cards)) state.board[cell] = card;
  state.dice = dice;
  return state;
}

function commit(state, player, cell) {
  return applyAction(state, {type: 'commit', round: state.round, player, cell});
}

function round(state, moves = state.players.map(player => player.pos)) {
  const events = [];
  for (const player of state.players) {
    if (!player.hp) continue;
    const result = commit(state, player.id, moves[player.id]);
    state = result.state;
    events.push(...result.events);
  }
  return {state, events};
}

function choose(state, cell, player = state.choice.player) {
  return applyAction(state, {type: 'choose', round: state.round, choice: state.choice.id, player, cell});
}

function cardTotals(state) {
  const cards = [...state.board.filter(Boolean), ...state.deck, ...state.discard, ...state.players.flatMap(p => p.held)];
  return Object.fromEntries(Object.keys(CARDS).map(id => [id, cards.filter(card => card === id).length]));
}

test('seeded setup reproducible; both starting corners are removed and catalog conserves 185 cards', () => {
  const state = newGame({count: 4, seed: 123});
  assert.deepEqual(state, newGame({count: 4, seed: 123}));
  assert.equal(state.board.length, 49);
  assert.deepEqual(state.players.map(player => player.pos), [0, 48, 6, 42]);
  assert.ok(state.players.every(player => player.hp === 10 && state.board[player.pos] === null));
  assert.equal(Object.values(CARDS).reduce((total, card) => total + card.count, 0), 185);
  assert.deepEqual(cardTotals(state), Object.fromEntries(Object.entries(CARDS).map(([id, card]) => [id, card.count])));
});

test('commits are immutable and concealed, including from bots, until all living players commit', () => {
  const start = newGame({count: 2, seed: 10});
  assert.throws(() => commit(start, 0, 48), /cannot be committed/);
  const first = commit(start, 0, 8);
  assert.deepEqual(first.events, [{type: 'commit', player: 0}]);
  assert.deepEqual(start.commits, [null, null]);
  const view = publicView(first.state, 1);
  assert.deepEqual(view.ready, [true, false]);
  for (const field of ['seed','dice','deck','discard','commits']) assert.ok(!(field in view));
  assert.equal(view.players[0].pos, 0);
  assert.throws(() => commit(first.state, 0, 1), /cannot be committed/);
  const final = commit(first.state, 1, 48);
  const reveal = final.events.find(event => event.type === 'reveal');
  assert.deepEqual(reveal.moves.map(move => move.to), [8, 48]);
  assert.throws(() => applyAction(final.state, {type:'commit', player:0, round:1, cell:8}), /different round/);
});

test('only tied contenders reroll and Long Jump is spent even when the move loses', () => {
  const state = scenario([0, 2, 8], {}, [6, 5, 6, 1, 4]);
  state.players[0].held = ['jump', 'jump'];
  assert.equal(legalMoves(state.players[0]).length, 9);
  const result = round(state, [16, 9, 16]);
  const [first, second] = result.events.filter(event => event.reason === 'collision');
  assert.deepEqual(first.rolls.map(roll => roll.player), [0, 2]);
  assert.equal(second, undefined);
  assert.deepEqual(result.state.players[0].held, ['jump']);
  assert.equal(result.state.players[0].pos, 16);

  const tied = scenario([0, 2, 8], {}, [6, 2, 6, 1, 4]);
  tied.players[0].held = ['jump'];
  const resolved = round(tied, [1, 1, 1]);
  const rolls = resolved.events.filter(event => event.reason === 'collision');
  assert.deepEqual(rolls[1].rolls.map(roll => roll.player), [0, 2]);
  assert.deepEqual(resolved.state.players.map(p => p.pos), [0, 2, 1]);
  assert.deepEqual(resolved.state.players[0].held, ['jump']);

  const jump = scenario([0, 8], {}, [1, 6]);
  jump.players[0].held = ['jump'];
  const lost = round(jump, [16, 16]);
  assert.equal(lost.state.players[0].pos, 0);
  assert.deepEqual(lost.state.players[0].held, []);
});

test('a displaced stayer plays the winning player’s chosen adjacent card', () => {
  const state = scenario([0, 1], {0: 'mine'}, [6, 1]);
  const {state: paused} = round(state, [1, 1]);
  assert.deepEqual(paused.choice, {id:1, type:'displace', player:0, target:1, from:1, options:[0,2,7,8,9]});
  assert.deepEqual(publicView(paused, 1).legal, []);
  assert.throws(() => choose(paused, 0, 1), /no longer available/);
  assert.throws(() => choose(paused, 48), /no longer available/);
  const result = choose(paused, 0);
  assert.equal(result.state.players[1].pos, 0);
  assert.equal(result.state.players[1].hp, 9);
});

test('a contested return rolls again and the winner can relocate the returning loser', () => {
  const state = scenario([0, 2, 7], {}, [1, 6, 1, 6]);
  const {state: paused, events} = round(state, [1, 1, 0]);
  assert.ok(events.some(event => event.reason === 'fallback'));
  assert.equal(paused.choice.player, 2);
  assert.equal(paused.choice.target, 0);
  assert.deepEqual(paused.choice.options, [7, 8]);
  const restored = decodeSave(JSON.parse(JSON.stringify({...startLocal({count:3}), state:paused})));
  const result = choose(restored.state, 8);
  assert.deepEqual(result.state.players.map(player => player.pos), [8, 1, 0]);
});

test('portals reserve occupied entries and choose exits sequentially after category priority', () => {
  for (const exits of [[], [20], [20, 21]]) {
    const cards = Object.fromEntries([0, 6, ...exits].map(cell => [cell, 'portal']));
    let {state} = round(scenario([0, 6], cards, [1, 6]));
    if (exits.length) {
      assert.equal(state.choice.player, 1);
      assert.deepEqual(state.choice.options, exits);
      state = choose(state, 20).state;
    }
    if (exits.length === 2) {
      assert.equal(state.choice.player, 0);
      assert.deepEqual(state.choice.options, [21]);
      state = choose(state, 21).state;
    }
    assert.deepEqual(state.players.map(p => p.pos), [exits.length === 2 ? 21 : 0, exits.length ? 20 : 6]);
    assert.equal(state.round, 2);
  }
});

test('disconnect elimination clears a pending Portal choice and advances the surviving players', () => {
  const {state} = round(scenario([0, 6, 48], {0: 'portal', 20: 'portal'}));
  assert.equal(state.choice.player, 0);
  const result = eliminateDisconnected(state, [0]);
  assert.equal(result.state.players[0].hp, 0);
  assert.equal(result.state.choice, null);
  assert.equal(result.state.round, 2);
  assert.equal(result.state.stage, 'planning');
  assert.ok(result.events.some(event => event.type === 'round'));
});

test('original round one: Health, Portal, Mind Control, Cluster Bomb, then Mine', () => {
  const fixture = scenario([0, 6, 42, 48], {0:'portal', 6:'control', 42:'health', 48:'cluster', 35:'mine', 21:'portal'},
    [3, 1, 2, 3, 2, 5, 1]);
  fixture.players[2].hp = 9;
  let {state, events} = round(fixture);
  assert.equal(state.players[2].hp, 10);
  assert.equal(state.choice.player, 0);
  const portal = choose(state, 21);
  state = portal.state;
  assert.equal(state.choice.player, 1);
  assert.equal(state.choice.target, 2);
  const control = choose(state, 35);
  assert.deepEqual(control.state.players.map(player => player.hp), [10, 9, 8, 10]);
  events = [...events, ...portal.events, ...control.events];
  assert.deepEqual(events.filter(event => event.type === 'card').map(event => event.card), [
    'health','portal','control','cluster','mine',
  ]);
});

test('a player mind-controlled onto a portal chooses their own exit', () => {
  const {state} = round(scenario([0, 6], {0:'control', 5:'portal', 20:'portal'}, [3]));
  const next = choose(state, 5);
  assert.equal(next.state.choice.type, 'portal');
  assert.equal(next.state.choice.player, 1);
  assert.deepEqual(next.state.choice.options, [20]);
  assert.equal(choose(next.state, 20).state.players[1].pos, 20);
});

test('Mind Control joins the clockwise Strategy rotation, including a player who already acted', () => {
  const fixture = scenario([0, 6, 42, 48], {0:'shield', 6:'rage', 42:'control', 5:'disarm', 48:'jump'},
    [6, 4, 5, 3, 3, 1, 5]);
  const first = round(fixture);
  assert.equal(first.state.choice.target, 1);
  const second = choose(first.state, 5);
  assert.deepEqual([...first.events, ...second.events].filter(event => event.type === 'card').map(event => event.player),
    [0, 2, 1, 3]);
  assert.deepEqual(second.state.players.map(player => player.held), [[], [], [], ['jump']]);

  const replay = scenario([0, 6, 42], {0:'shield', 1:'disarm', 42:'control', 6:'rage'}, [6, 4, 3, 1, 3]);
  const before = round(replay);
  assert.equal(before.state.choice.target, 0);
  const after = choose(before.state, 1);
  assert.deepEqual([...before.events, ...after.events].filter(event => event.type === 'card').map(event => event.player),
    [0, 2, 1, 0]);
});

test('original round two: Freeze removes Nuke, Shield is gained before Pilfer', () => {
  const fixture = scenario([0, 6, 42, 48], {0:'freeze', 6:'shield', 42:'nuke', 48:'pilfer'},
    [6, 1, 3, 1, 2, 3, 4, 1]);
  fixture.players[3].hp = 9;
  const result = round(fixture);
  assert.equal(result.state.players[2].hp, 9);
  assert.equal(result.state.players[3].hp, 10);
  assert.deepEqual(result.state.players[1].held, ['shield']);
  assert.ok(result.state.discard.includes('nuke'));
  assert.ok(!result.events.some(event => event.type === 'card' && event.card === 'nuke'));
});

test('Freeze leaves a Mine for its usual phase, where it still damages the frozen player', () => {
  const fixture = scenario([0, 48], {0: 'freeze', 48: 'mine'});
  fixture.players[1].held = ['shield'];
  const {state, events} = round(fixture);
  assert.deepEqual(events.filter(event => event.type === 'freeze'), [
    {type:'freeze', player:0, target:1, effective:true, preservesMine:true},
  ]);
  assert.deepEqual(events.filter(event => event.card === 'mine'), [
    {type:'card', player:1, card:'mine', cell:48},
    {type:'damage', player:1, amount:1, card:'mine', attacker:null},
  ]);
  assert.equal(state.players[1].hp, 9);
  assert.deepEqual(state.players[1].held, ['shield']);
});

test('a frozen player moved onto a Mine still waits for the Mines phase', () => {
  const state = scenario([0, 6, 42], {0:'freeze', 6:'control', 42:'nuke', 43:'mine'}, [6, 2, 5, 1, 6, 1]);
  const paused = round(state);
  assert.equal(paused.state.choice.target, 2);
  const resolved = choose(paused.state, 43);
  assert.deepEqual(resolved.events.filter(event => ['control', 'phase', 'card', 'damage'].includes(event.type))
    .map(({type}) => type), ['control', 'phase', 'card', 'damage']);
  assert.equal(resolved.state.players[2].hp, 9);
});

test('target selection names the sole living opponent without consuming a die', () => {
  for (const [card, effect] of [['freeze', 'freeze'], ['control', 'choice'], ['pilfer', 'damage'], ['missile', 'damage']]) {
    const fixture = scenario([0, 48, 6], {0: card, 41: 'blank'}, [3]);
    fixture.players[2].hp = 0;
    const {state, events} = round(fixture);
    const result = events.find(event => event.type === effect);
    assert.equal(result.target ?? result.player, 1, card);
    assert.ok(!events.some(event => event.type === 'dice'), card);
    assert.deepEqual(state.dice, [3], card);
  }
});

test('Cluster Bomb still rolls parity against one opponent', () => {
  for (const [roll, hp] of [[5, 9], [4, 10]]) {
    const {state, events} = round(scenario([0, 48], {0: 'cluster'}, [3, roll]));
    const parity = events.find(event => event.reason === 'parity');
    assert.deepEqual(parity.rolls.map(die => die.value), [3, roll]);
    assert.equal(state.players[1].hp, hp);
  }
});

test('Pilfer consumes Shield, damages at the attacker health cap, and can take the last HP', () => {
  for (const shielded of [true, false]) {
    const fixture = scenario([0, 48], {0:'pilfer'}, [3]);
    fixture.players[0].held = ['rage', 'rage'];
    fixture.players[1].hp = 1;
    if (shielded) fixture.players[1].held = ['shield'];
    const result = round(fixture);
    assert.equal(result.state.players[0].hp, 10);
    assert.deepEqual(result.state.players[0].held, ['rage']);
    assert.equal(result.state.players[1].hp, shielded ? 1 : 0);
    assert.deepEqual(result.state.players[1].held, []);
    assert.equal(result.state.winner, shielded ? null : 0);
  }
});

test('elimination cancels pending activations and the final survivor wins before any leftover Mine', () => {
  const fixture = scenario([0, 48, 42], {0:'nuke', 48:'mine', 42:'laser'}, [6, 1]);
  fixture.players[0].hp = 1;
  fixture.players[2].hp = 1;
  fixture.players[0].held = ['shield'];
  const result = round(fixture);
  assert.equal(result.state.players[2].hp, 0);
  assert.ok(!result.events.some(event => event.type === 'card' && event.card === 'laser'));

  const final = scenario([0, 48], {0:'mine', 48:'mine'}, [6, 1]);
  final.players.forEach(player => { player.hp = 1; });
  const last = round(final);
  assert.equal(last.state.winner, 1);
  assert.equal(last.state.players[1].hp, 1);
  assert.equal(last.state.board[48], 'mine');
  assert.ok(!last.events.some(event => event.type === 'refill'));
});

test('range includes diagonal Grenade and Bomb, Laser excludes diagonals, Rage spends on a miss', () => {
  for (const [card, positions, hp] of [
    ['grenade', [8,16,24], [10,8,10]], ['bomb', [8,16,24], [10,8,8]],
    ['laser', [8,16,15], [10,10,8]], ['grenade', [8,48,42], [10,10,10]],
  ]) {
    const fixture = scenario(positions, {8:card});
    fixture.players[0].held = ['rage','rage'];
    const result = round(fixture);
    assert.deepEqual(result.state.players.map(p => p.hp), hp);
    assert.deepEqual(result.state.players[0].held, ['rage']);
  }
});

test('Rage doubles damage for every weapon, including Nuke and Pilfer, and Shield blocks the full hit', () => {
  const weapons = [
    ['grenade', [1, 2]], ['bomb', [1, 2]], ['nuke', [1, 2]], ['laser', [1, 2]],
    ['cluster', [1, 2], [3, 5, 1]], ['missile', [1], [1, 6]], ['pilfer', [1], [1, 6]],
  ];
  for (const [card, targets, dice] of weapons) {
    for (const [rage, shielded] of [[false, false], [true, false], [true, true]]) {
      const fixture = scenario([0, 1, 7], {0: card}, dice);
      fixture.players[0].hp = 8;
      if (rage) fixture.players[0].held = ['rage', 'rage'];
      if (shielded) fixture.players[1].held = ['shield'];

      const {state, events} = round(fixture);
      const amount = rage ? 2 : 1;
      const hit = shielded ? targets.filter(id => id !== 1) : targets;
      assert.deepEqual(events.filter(event => event.type === 'damage').map(event => [event.player, event.amount]),
        hit.map(id => [id, amount]), card);
      assert.deepEqual(state.players.slice(1).map(({id, hp}) => hp), [1, 2].map(id => hit.includes(id) ? 10 - amount : 10), card);
      assert.deepEqual(state.players[0].held, rage ? ['rage'] : [], card);
      assert.deepEqual(state.players[1].held, [], card);
      assert.equal(state.players[0].hp, card === 'pilfer' && !shielded ? 8 + amount : 8, card);
    }
  }
});

test('local saves preserve hidden moves and bot randomness is independent of the authoritative stream', () => {
  let game = startLocal({count:2, mode:'pass', seed:42});
  game = playLocal(game, 8).game;
  const snapshot = decodeSave(JSON.parse(JSON.stringify(game)));
  assert.deepEqual(game, snapshot);
  assert.equal(snapshot.log.length, 0);
  const view = publicView(snapshot.state, 1);
  const seed = snapshot.state.seed;
  botDecision(view, 1, {seed:10});
  assert.equal(snapshot.state.seed, seed);
  assert.deepEqual(playLocal(snapshot, 48), playLocal(game, 48));
});

test('bots choose a safe destination or stay when every legal destination is a Mine', () => {
  for (const botLevel of Object.keys(BOT_LEVELS)) {
    const game = startLocal({count:2, seed:42, botLevel});
    game.state = scenario([48, 0], {0:'mine', 1:'mine', 7:'mine', 8:'blank'});
    const escaped = playLocal(game, 48);
    assert.equal(escaped.events.find(event => event.type === 'reveal').moves[1].to, 8);
    assert.equal(escaped.game.state.players[1].hp, 10);

    game.state.board[8] = 'mine';
    const trapped = playLocal(game, 48);
    assert.equal(trapped.events.find(event => event.type === 'reveal').moves[1].to, 0);
    assert.equal(trapped.game.state.players[1].hp, 9);
  }
});

test('Hard bots consider lethal threats from opponents’ possible destinations', () => {
  const state = scenario([24, 0], {0:'shield', 1:'nuke'});
  state.players[1].hp = 1;
  for (const cell of [16, 17, 18, 23, 24, 25, 30, 31, 32]) state.board[cell] = 'nuke';
  const view = publicView(state, 1);
  assert.equal(botDecision(view, 1, {seed:42}, 'normal'), 1);
  assert.equal(botDecision(view, 1, {seed:42}, 'hard'), 0);
});

test('Hard bots favor healing when injured', () => {
  const state = scenario([48, 0], {0:'health', 1:'nuke'});
  state.players[1].hp = 6;
  assert.equal(botDecision(publicView(state, 1), 1, {seed:0}, 'hard'), 0);
  state.players[1].hp = 10;
  assert.equal(botDecision(publicView(state, 1), 1, {seed:0}, 'hard'), 1);
});

test('Hard bots move toward useful clusters beyond the current move radius', () => {
  const options = [1, 7];
  const east = scenario([48, 0], {4:'shield', 5:'shield', 6:'shield'});
  const south = scenario([48, 0], {28:'shield', 35:'shield', 42:'shield'});
  const decide = state => botDecision({...publicView(state, 1), legal:options}, 1, {seed:0}, 'hard');
  assert.equal(decide(east), 1);
  assert.equal(decide(south), 7);
});

test('Hard bots favor Grenades and Lasers that can reach opponents after movement', () => {
  for (const [card, position] of [['grenade', 24], ['laser', 18]]) {
    const state = scenario([position, 0], {1:card, 8:card});
    const view = () => ({...publicView(state, 1), legal:[1, 8]});
    assert.equal(botDecision(view(), 1, {seed:0}, 'hard'), 8, card);
    state.board[8] = 'blank';
    assert.equal(botDecision(view(), 1, {seed:0}, 'hard'), 8, `prefer Blank to an out-of-range ${card}`);
  }
});

test('Easy bots rank the cards without considering HP or opponents’ positions', () => {
  const state = scenario([24, 0], {0:'shield', 1:'health', 7:'mine', 8:'grenade'});
  assert.equal(botDecision(publicView(state, 1), 1, {seed:42}, 'easy'), 1);
  state.players[0].pos = 9;
  state.players[1].hp = 1;
  assert.equal(botDecision(publicView(state, 1), 1, {seed:42}, 'easy'), 1);
});

test('a bot can place an opponent on a Mine after winning a contested cell', () => {
  const state = scenario([1, 0], {2:'mine'}, [1, 6]);
  const {state:paused} = round(state, [1, 1]);
  const destination = botDecision(publicView(paused, 1), 1, {seed:42});
  assert.equal(destination, 2);
  assert.equal(choose(paused, destination).state.players[0].hp, 9);
});

test('new solo games draw titles and unique bot names and preserve them in saves', () => {
  const options = {count:4, seed:42};
  const game = startLocal(options);
  const names = game.state.players.map(player => player.name);
  assert.equal(names[0], 'You');
  assert.equal(new Set(names).size, options.count);
  const bots = names.slice(1).map(name => name.split(' '));
  assert.ok(bots.every(parts => parts.length === 2 && !parts.includes('CPU')));
  assert.equal(new Set(bots.map(([, callsign]) => callsign)).size, bots.length);
  assert.deepEqual(startLocal(options), game);
  assert.notDeepEqual(startLocal({...options, seed:2026}).state.players.map(player => player.name), names);
  assert.deepEqual(decodeSave(JSON.parse(JSON.stringify(game))), game);
  const named = startLocal({...options, playerName:'  Jason  '});
  assert.deepEqual(named.state.players.map(player => player.name), ['Jason', ...names.slice(1)]);
  assert.deepEqual(decodeSave(JSON.parse(JSON.stringify(named))), named);

  const pass = startLocal({...options, mode:'pass', playerName:'Jason'});
  assert.deepEqual(pass.state.players.map(player => player.name), ['Player 1', 'Player 2', 'Player 3', 'Player 4']);
  assert.equal(game.botSeed, pass.botSeed);
  assert.deepEqual({...game.state, players:pass.state.players}, pass.state);
});

test('multiple seeded games finish headlessly, with valid cells and full card conservation', () => {
  for (const count of [2, 3, 4]) {
    for (const seed of [4, 72, 140]) {
      let state = newGame({count, seed});
      const rng = {seed:seed + 1001};
      const expected = cardTotals(state);
      let actions = 0;
      while (state.stage !== 'ended' && actions++ < 1800) {
        const actor = state.choice?.player ?? state.players.find(p => p.hp && state.commits[p.id] === null)?.id;
        const view = publicView(state, actor);
        const cell = botDecision(view, actor, rng);
        state = (state.choice ? choose(state, cell) : commit(state, actor, cell)).state;
        assert.deepEqual(cardTotals(state), expected);
        const living = state.players.filter(p => p.hp > 0);
        assert.equal(new Set(living.map(p => p.pos)).size, living.length);
        assert.ok(state.players.every(p => p.hp >= 0 && p.hp <= 10));
      }
      assert.equal(state.stage, 'ended', `count ${count}, seed ${seed}`);
    }
  }
});

test('players can trade cells on a simultaneous move without a collision', () => {
  const {state, events} = round(scenario([0, 1]), [1, 0]);
  assert.deepEqual(state.players.map(player => player.pos), [1, 0]);
  assert.ok(!events.some(event => event.reason === 'collision'));
});

test('a Rage-powered Pilfer deals two damage when the attacker can gain only one', () => {
  const fixture = scenario([0, 48], {0:'pilfer'}, [3]);
  fixture.players[0].hp = 9;
  fixture.players[0].held = ['rage'];
  const {state} = round(fixture);
  assert.deepEqual(state.players.map(player => player.hp), [10, 8]);
});

test('version 1 movement saves migrate, while malformed commitments and choices are rejected', () => {
  const older = newGame({count:2, seed:23});
  const legacy = {
    version:1, round:older.round, seed:older.seed, players:older.players,
    board:older.board, deck:older.deck, discard:older.discard, diceOverride:4,
  };
  const game = decodeSave(legacy);
  assert.equal(game.botLevel, 'normal');
  assert.deepEqual(game.state.players, legacy.players);
  assert.deepEqual(game.state.board, legacy.board);
  assert.deepEqual(game.state.dice, [4]);
  game.state.commits[0] = 48;
  assert.throws(() => decodeSave(game), /Unexpected planning commitments/);
  const {state} = round(scenario([0, 48], {0:'portal', 22:'portal'}));
  const invalid = {...startLocal({count:2}), state};
  invalid.state.choice.options = [48];
  assert.throws(() => decodeSave(invalid), /Unexpected card destination/);
});

test('solo saves keep their difficulty and older solo saves default to Normal', () => {
  for (const botLevel of Object.keys(BOT_LEVELS)) {
    const game = startLocal({count:2, seed:42, botLevel});
    assert.equal(decodeSave(JSON.parse(JSON.stringify(game))).botLevel, botLevel);
    assert.equal(playLocal(game, 0).game.botLevel, botLevel);
  }
  const {botLevel, ...oldGame} = startLocal({count:2});
  assert.equal(decodeSave(oldGame).botLevel, 'normal');
  assert.throws(() => decodeSave({...oldGame, botLevel:'unknown'}), /Unsupported save format/);
});

test('Mixed assigns distinct levels to bot seats and retains them after resuming', () => {
  for (const count of [3, 4]) {
    const options = {count, seed:42, botLevel:'mixed'};
    const game = startLocal(options);
    assert.equal(game.botLevel, 'mixed');
    assert.equal(game.botLevels.length, count - 1);
    assert.equal(new Set(game.botLevels).size, count - 1);
    assert.ok(game.botLevels.every(level => Object.hasOwn(BOT_LEVELS, level)));
    assert.deepEqual(startLocal(options).botLevels, game.botLevels);
    const restored = decodeSave(JSON.parse(JSON.stringify(game)));
    const seen = [];
    playLocal(restored, 0, (view, actor, rng, level) => {
      seen.push([actor, level]);
      return botDecision(view, actor, rng, level);
    });
    assert.deepEqual(seen.slice(0, count - 1), game.botLevels.map((level, index) => [index + 1, level]));
    assert.throws(() => decodeSave({...restored, botLevels:['easy','easy']}), /Unexpected mixed AI difficulty/);
  }
  assert.equal(startLocal({count:2, botLevel:'mixed'}).botLevel, 'normal');
});
