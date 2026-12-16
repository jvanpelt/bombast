import {hmac} from '@noble/hashes/hmac.js';
import {sha256} from '@noble/hashes/sha2.js';
import {hexToBytes} from '@noble/hashes/utils.js';

export const SIZE = 7;
export const BOARD_SIZE = SIZE * SIZE;
export const MAX_HEALTH = 10;
export const VERSION = 2;
export const PHASES = ['Health', 'Portal', 'Strategy', 'Weapons', 'Mines'];
export const COLORS = ['#2165a7', '#d9333f', '#218652', '#dc8123'];
export const HELD_CARDS = ['shield', 'jump', 'rage'];
export const CLOCKWISE = [0, 2, 1, 3];

const phaseColors = ['#811428', '#249e48', '#1b66af', '#e58525', '#db2127', '#757576'];
const card = (name, count, phase) => ({name, count, phase, color: phaseColors[phase]});

export const CARDS = {
  health: card('Health', 16, 0),
  portal: card('Portal', 12, 1),
  shield: card('Shield', 10, 2),
  jump: card('Long Jump', 8, 2),
  rage: card('Rage', 10, 2),
  disarm: card('Disarm', 6, 2),
  freeze: card('Freeze', 10, 2),
  control: card('Mind Control', 8, 2),
  grenade: card('Grenade', 12, 3),
  bomb: card('Bomb', 15, 3),
  nuke: card('Nuke', 10, 3),
  missile: card('Missile', 15, 3),
  laser: card('Laser', 12, 3),
  cluster: card('Cluster Bomb', 15, 3),
  pilfer: card('Pilfer', 8, 3),
  mine: card('Mine', 8, 4),
  blank: card('Blank', 10, 5),
};

export const CELLS = Array.from({length: BOARD_SIZE}, (_, cell) => cell);
export const isCell = cell => Number.isInteger(cell) && cell >= 0 && cell < BOARD_SIZE;
export const isCard = id => typeof id === 'string' && Object.hasOwn(CARDS, id);

const row = cell => Math.floor(cell / SIZE);
const column = cell => cell % SIZE;
export const distance = (a, b) => Math.max(Math.abs(row(a) - row(b)), Math.abs(column(a) - column(b)));
export const aligned = (a, b) => row(a) === row(b) || column(a) === column(b);
export const living = state => state.players.filter(player => player.hp > 0);

export function attackArea(card, cell) {
  switch (card) {
    case 'mine': return [cell];
    case 'grenade': return CELLS.filter(target => distance(cell, target) <= 1);
    case 'bomb': return CELLS.filter(target => distance(cell, target) <= 2);
    case 'laser': return CELLS.filter(target => aligned(cell, target));
    case 'nuke': return CELLS;
    default: return null;
  }
}

export function random(rng) {
  if (rng.randomKey) {
    const counter = new DataView(new ArrayBuffer(4));
    counter.setUint32(0, rng.seed++);
    const digest = hmac(sha256, hexToBytes(rng.randomKey), new Uint8Array(counter.buffer));
    return new DataView(digest.buffer, digest.byteOffset, digest.byteLength).getUint32(0) / 4294967296;
  }
  rng.seed = (Math.imul(1664525, rng.seed) + 1013904223) >>> 0;
  return rng.seed / 4294967296;
}

export function die(state) {
  return state.dice.length ? state.dice.shift() : 1 + Math.floor(random(state) * 6);
}

function shuffled(cards, state) {
  const deck = [...cards];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random(state) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function newGame({count = 4, seed = Date.now() >>> 0, randomKey} = {}) {
  if (![2, 3, 4].includes(count)) throw Error('Invalid player count');
  const players = [0, 48, 6, 42].slice(0, count).map((pos, id) => ({
    id, pos, name: id === 0 ? 'You' : `CPU ${id}`, color: COLORS[id], hp: MAX_HEALTH, held: [],
  }));
  const state = {
    version: VERSION, round: 1, seed: seed >>> 0, dice: [], board: [],
    deck: [], discard: [], players, nextChoiceId: 0, winner: null,
  };
  if (randomKey) state.randomKey = randomKey;
  state.deck = shuffled(Object.entries(CARDS).flatMap(([id, info]) => Array(info.count).fill(id)), state);
  state.board = CELLS.map(() => state.deck.pop());
  for (const player of players) discardCell(state, player.pos);
  startPlanning(state);
  return state;
}

export function startPlanning(state) {
  state.stage = 'planning';
  state.phase = null;
  state.queue = [];
  state.commits = state.players.map(() => null);
  state.frozen = [];
  state.played = [];
  state.choice = null;
  state.movement = null;
}

export function legalMoves(player) {
  if (player.hp <= 0) return [];
  const range = player.held.includes('jump') ? 2 : 1;
  return CELLS.filter(cell => distance(player.pos, cell) <= range);
}

export function discardCell(state, cell) {
  const id = state.board[cell];
  if (id !== null) state.discard.push(id);
  state.board[cell] = null;
  return id;
}

export function consumeHeld(state, player, card, events) {
  const index = player.held.indexOf(card);
  if (index < 0) return false;
  player.held.splice(index, 1);
  state.discard.push(card);
  events.push({type: 'consume', player: player.id, card});
  return true;
}

export function discardHeld(state, player) {
  state.discard.push(...player.held);
  player.held = [];
}

export function refill(state, events) {
  const cells = [];
  for (const cell of CELLS) {
    if (state.board[cell] !== null) continue;
    if (!state.deck.length) {
      state.deck = shuffled(state.discard, state);
      state.discard = [];
    }
    if (state.deck.length) {
      state.board[cell] = state.deck.pop();
      cells.push(cell);
    }
  }
  events.push({type: 'refill', cells});
}

export function rollPlayers(state, players, reason, events, context = {}) {
  const rolls = players.map(player => ({player, value: die(state)}));
  const event = {type: 'dice', reason, rolls, ...context};
  events.push(event);
  return event;
}

export function rollPriority(state, players, high, reason, events, context) {
  let tied = players;
  for (let attempt = 1; tied.length > 1; attempt++) {
    const event = rollPlayers(state, tied, reason, events, {...context, attempt});
    const extreme = (high ? Math.max : Math.min)(...event.rolls.map(roll => roll.value));
    tied = event.rolls.filter(roll => roll.value === extreme).map(roll => roll.player);
    event.marked = tied;
    event.reroll = tied.length > 1;
  }
  return tied[0];
}

export function clockwiseFrom(players, first) {
  const start = CLOCKWISE.indexOf(first);
  return [...CLOCKWISE.slice(start), ...CLOCKWISE.slice(0, start)].filter(id => players.includes(id));
}

export function requestChoice(state, choice, events) {
  state.choice = {id: ++state.nextChoiceId, ...choice};
  events.push({...state.choice, choiceType: choice.type, type: 'choice'});
}
