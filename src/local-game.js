import {applyAction, newGame, publicView} from './engine.js';
import {living, random} from './game-state.js';
import {botDecision, BOT_LEVELS, DEFAULT_BOT_LEVEL} from './bots.js';
import {describeEvent} from './game-log.js';

export const SAVE_VERSION = 1;
const LOG_LIMIT = 120;
const BOT_NAMES = ['Ruckus', 'Flint', 'Sprocket', 'Fizz', 'Zip', 'Pebble',
  'Tinker', 'Skitter', 'Scraps', 'Hopper', 'Pip', 'Clank'];
const BOT_TITLES = ['Captain', 'Major', 'Colonel', 'General', 'Sergeant', 'Admiral',
  'Commodore', 'Marshal', 'Centurion', 'Tribune', 'Commandant', 'Capitán'];

function draw(pool, rng) {
  const index = Math.floor(random(rng) * pool.length);
  return pool.splice(index, 1)[0];
}

export function startLocal({count, mode = 'solo', seed = Date.now() >>> 0, playerName = '', botLevel = DEFAULT_BOT_LEVEL}) {
  const state = newGame({count, seed});
  const game = {saveVersion: SAVE_VERSION, mode, state, botSeed: (seed ^ 0x9e3779b9) >>> 0, log: []};
  if (mode === 'pass') {
    for (const player of state.players) player.name = `Player ${player.id + 1}`;
  } else if (mode === 'solo') {
    state.players[0].name = playerName.trim() || state.players[0].name;
    const names = [...BOT_NAMES];
    const titles = [...BOT_TITLES];
    const nameRng = {seed: (seed ^ 0x85ebca6b) >>> 0};
    for (const player of state.players.slice(1)) {
      player.name = `${draw(titles, nameRng)} ${draw(names, nameRng)}`;
    }
    if (botLevel === 'mixed' && count > 2) {
      const levels = Object.keys(BOT_LEVELS);
      const levelRng = {seed: (seed ^ 0x27d4eb2f) >>> 0};
      game.botLevel = 'mixed';
      game.botLevels = state.players.slice(1).map(() => draw(levels, levelRng));
    } else {
      game.botLevel = Object.hasOwn(BOT_LEVELS, botLevel) ? botLevel : DEFAULT_BOT_LEVEL;
    }
  }
  return game;
}

export function nextActor(game) {
  const state = game.state;
  if (state.choice) return state.choice.player;
  if (state.stage === 'planning') {
    return living(state).find(player => state.commits[player.id] === null)?.id ?? null;
  }
  return null;
}

function record(game, events, round) {
  const moves = events.flatMap(event => {
    const text = describeEvent(event, game.state.players);
    return text ? [{round, text}] : [];
  });
  game.log = [...game.log, ...moves].slice(-LOG_LIMIT);
}

function submit(game, player, cell, events) {
  const state = game.state;
  const action = state.choice
    ? {type: 'choose', player, round: state.round, choice: state.choice.id, cell}
    : {type: 'commit', player, round: state.round, cell};
  const result = applyAction(state, action);
  game.state = result.state;
  events.push(...result.events);
}

export function playLocal(input, cell, decideBot = botDecision) {
  const game = {...input};
  const round = game.state.round;
  const events = [];
  const player = nextActor(game);
  if (Number.isInteger(cell) && player !== null && (game.mode === 'pass' || player === 0)) {
    submit(game, player, cell, events);
  } else if (game.mode !== 'solo' || game.state.players[0].hp > 0 || player === null) {
    throw Error('There is no local action to play');
  }

  if (game.mode === 'solo') {
    const rng = {seed: game.botSeed};
    let actor = nextActor(game);
    while (game.state.round === round && actor !== null && actor !== 0) {
      const view = publicView(game.state, actor);
      const level = game.botLevel === 'mixed' ? game.botLevels[actor - 1] : game.botLevel;
      submit(game, actor, decideBot(view, actor, rng, level), events);
      actor = nextActor(game);
    }
    game.botSeed = rng.seed;
  }
  record(game, events, round);
  return {game, events};
}

export function localView(game, viewer) {
  const view = publicView(game.state, viewer);
  if (view.choice?.type !== 'displace') return view;
  const {positions, displaced} = game.state.movement;
  const waiting = new Map(displaced.map(({target, cell}) => [target, cell]));
  waiting.set(view.choice.target, view.choice.from);
  for (const player of view.players) {
    player.pos = positions[player.id] ?? waiting.get(player.id) ?? player.pos;
  }
  return view;
}
