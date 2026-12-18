import {
  BOARD_SIZE, CARDS, COLORS, HELD_CARDS, VERSION, distance, isCard, isCell, legalMoves, startPlanning,
} from './game-state.js';
import {SAVE_VERSION} from './local-game.js';
import {BOT_LEVELS, DEFAULT_BOT_LEVEL} from './bots.js';

const uint = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
const die = value => Number.isInteger(value) && value >= 1 && value <= 6;
const list = (value, test) => Array.isArray(value) && value.every(test);

function validateBoard(state) {
  const validPlayer = (player, index) =>
    player?.id === index && typeof player.name === 'string' && player.name.length <= 120 &&
    player.color === COLORS[index] && isCell(player.pos) &&
    Number.isInteger(player.hp) && player.hp >= 0 && player.hp <= 10 &&
    list(player.held, card => HELD_CARDS.includes(card));
  if (!uint(state.seed) || !Number.isSafeInteger(state.round) || state.round < 1 ||
      !list(state.board, cell => cell === null || isCard(cell)) || state.board.length !== BOARD_SIZE ||
      !list(state.deck, isCard) || !list(state.discard, isCard) ||
      !list(state.players, validPlayer) || state.players.length < 2 || state.players.length > 4) {
    throw Error('Unexpected board or player data');
  }
  const occupied = state.players.filter(player => player.hp > 0).map(player => player.pos);
  if (new Set(occupied).size !== occupied.length) throw Error('Living players share a cell');
}

function validateRound(state) {
  const player = id => Number.isInteger(id) && id >= 0 && id < state.players.length;
  const alive = id => player(id) && state.players[id].hp > 0;
  const stage = state.stage;
  const pending = state.choice;
  if (!['planning','movement','cards','ended'].includes(stage) || !list(state.dice, die) ||
      !uint(state.nextChoiceId) || !list(state.queue, player) ||
      !list(state.frozen, player) || !list(state.played, player) ||
      !list(state.commits, cell => cell === null || isCell(cell)) || state.commits.length !== state.players.length) {
    throw Error('Unexpected round data');
  }
  if (stage === 'cards' ? !Number.isInteger(state.phase) || state.phase < 0 || state.phase > 5 : state.phase !== null) {
    throw Error('Unexpected card phase');
  }
  const survivors = state.players.filter(p => p.hp);
  if ((stage === 'ended' && (survivors.length > 1 || state.winner !== (survivors[0]?.id ?? null))) ||
      (stage !== 'ended' && state.winner !== null)) {
    throw Error('Unexpected winner');
  }
  if (stage === 'planning' && (survivors.every(p => state.commits[p.id] !== null) ||
      state.players.some(p => state.commits[p.id] !== null && !legalMoves(p).includes(state.commits[p.id])))) {
    throw Error('Unexpected planning commitments');
  }
  if (stage === 'movement' || stage === 'cards') {
    if (!pending || pending.id !== state.nextChoiceId || !alive(pending.player) || !isCell(pending.from) ||
        !list(pending.options, isCell) || !pending.options.length || new Set(pending.options).size !== pending.options.length ||
        !['portal','control','displace'].includes(pending.type) ||
        (pending.type === 'portal' ? pending.target !== undefined : !alive(pending.target) || pending.player === pending.target)) {
      throw Error('Unexpected pending choice');
    }
  } else if (pending !== null) {
    throw Error('A choice requires an active resolution');
  }
  if (stage === 'movement') {
    const moves = state.movement;
    const position = cell => cell === null || isCell(cell);
    if (pending.type !== 'displace' || !moves || !list(moves.positions, position) ||
        moves.positions.length !== state.players.length || !list(moves.returning, alive) || moves.returning.length ||
        !list(moves.displaced, entry => entry && alive(entry.winner) && alive(entry.target) && isCell(entry.cell))) {
      throw Error('Unexpected movement resolution');
    }
    const occupied = moves.positions.filter(isCell);
    const waiting = [pending.target, ...moves.displaced.map(entry => entry.target)];
    if (new Set(occupied).size !== occupied.length || new Set(waiting).size !== waiting.length ||
        survivors.some(p => (moves.positions[p.id] === null) !== waiting.includes(p.id)) ||
        pending.options.some(cell => distance(pending.from, cell) !== 1 || occupied.includes(cell))) {
      throw Error('Unexpected collision placement');
    }
  } else if (state.movement !== null) {
    throw Error('Movement cannot be active in this phase');
  }
  if (stage === 'cards') {
    const occupied = state.players.filter(p => p.hp).map(p => p.pos);
    if (pending.type === 'displace' ||
        (pending.type === 'portal' && (state.players[pending.player].pos !== pending.from ||
          pending.options.some(cell => state.board[cell] !== 'portal' || occupied.includes(cell)))) ||
        (pending.type === 'control' && (state.players[pending.target].pos !== pending.from ||
          pending.options.some(cell => !CARDS[state.board[cell]] || occupied.includes(cell) || distance(pending.from, cell) !== 1)))) {
      throw Error('Unexpected card destination');
    }
  }
}

export function decodeSave(input) {
  if (input?.version === 1) {
    const state = structuredClone(input);
    validateBoard(state);
    if (!Number.isInteger(state.diceOverride) || state.diceOverride < 0 || state.diceOverride > 6) {
      throw Error('Unexpected dice override');
    }
    state.version = VERSION;
    state.nextChoiceId = 0;
    state.winner = null;
    state.dice = state.diceOverride ? [state.diceOverride] : [];
    delete state.diceOverride;
    startPlanning(state);
    return {
      saveVersion: SAVE_VERSION, mode: 'solo', state, botLevel: DEFAULT_BOT_LEVEL,
      botSeed: (state.seed ^ 0x9e3779b9) >>> 0, log: [],
    };
  }

  const validLog = entry => entry && Number.isSafeInteger(entry.round) && entry.round > 0 &&
    typeof entry.text === 'string' && entry.text.length <= 1500;
  const validLevel = level => typeof level === 'string' && Object.hasOwn(BOT_LEVELS, level);
  if (input?.saveVersion !== SAVE_VERSION || input.state?.version !== VERSION ||
      !['solo','pass'].includes(input.mode) || !uint(input.botSeed) || !list(input.log, validLog) ||
      (input.botLevel !== undefined && input.botLevel !== 'mixed' && !validLevel(input.botLevel)) ||
      input.log.length > 120) {
    throw Error('Unsupported save format');
  }
  const snapshot = structuredClone(input);
  if (snapshot.mode === 'solo') snapshot.botLevel ??= DEFAULT_BOT_LEVEL;
  validateBoard(snapshot.state);
  if (snapshot.botLevel === 'mixed' && (snapshot.mode !== 'solo' || snapshot.state.players.length < 3 ||
      !list(snapshot.botLevels, validLevel) || snapshot.botLevels.length !== snapshot.state.players.length - 1 ||
      new Set(snapshot.botLevels).size !== snapshot.botLevels.length)) {
    throw Error('Unexpected mixed AI difficulty');
  }
  validateRound(snapshot.state);
  return snapshot;
}
