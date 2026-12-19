import {
  CARDS, clockwiseFrom, discardHeld, isCell, legalMoves, living, refill, rollPriority, startPlanning,
} from './game-state.js';
import {playCard, resolveCardChoice} from './card-effects.js';
import {revealMoves, resolveMovement} from './movement.js';

export {
  BOARD_SIZE, CARDS, COLORS, HELD_CARDS, MAX_HEALTH, PHASES, SIZE, VERSION,
  die, distance, legalMoves, newGame,
} from './game-state.js';

function finish(state, player, events) {
  state.stage = 'ended';
  state.winner = player?.id ?? null;
  state.phase = null;
  state.queue = [];
  state.choice = null;
  state.movement = null;
  state.commits.fill(null);
  events.push({type: 'game-over', winner: state.winner});
}

function checkWinner(state, events) {
  const players = living(state);
  if (players.length > 1) return false;
  finish(state, players[0], events);
  return true;
}

function nextPhase(state, events) {
  while ((state.phase ?? -1) < 5) {
    state.phase = (state.phase ?? -1) + 1;
    const eligible = living(state)
      .filter(player => CARDS[state.board[player.pos]]?.phase === state.phase)
      .map(player => player.id);
    if (!eligible.length) continue;
    const first = state.phase === 5 ? clockwiseFrom(eligible, 0)[0]
      : rollPriority(state, clockwiseFrom(eligible, 0), true, 'category', events, {phase: state.phase});
    state.queue = clockwiseFrom(eligible, first);
    events.push({type: 'phase', phase: state.phase});
    return true;
  }
  return false;
}

function advance(state, events) {
  if (state.stage === 'movement' && !resolveMovement(state, events)) return;
  while (!state.choice && state.stage === 'cards') {
    if (checkWinner(state, events)) return;
    if (!state.queue.length && !nextPhase(state, events)) {
      refill(state, events);
      state.round++;
      startPlanning(state);
      events.push({type: 'round', round: state.round});
      return;
    }
    const player = state.players[state.queue.shift()];
    if (CARDS[state.board[player.pos]]?.phase === state.phase) playCard(state, player, events);
  }
}

export function eliminateDisconnected(input, ids) {
  const state = structuredClone(input);
  const events = [];
  const removed = new Set(ids);
  for (const player of living(state)) {
    if (!removed.has(player.id)) continue;
    player.hp = 0;
    discardHeld(state, player);
    state.commits[player.id] = null;
    events.push({type: 'eliminate', player: player.id, reason: 'disconnect'});
  }
  if (!events.length || checkWinner(state, events)) return {state, events};
  state.queue = state.queue.filter(id => !removed.has(id));
  const choice = state.choice;
  if (state.movement) {
    const {positions, returning, displaced} = state.movement;
    for (const id of removed) positions[id] = null;
    state.movement.returning = returning.filter(id => !removed.has(id));
    state.movement.displaced = displaced.filter(({target, winner}) => {
      if (removed.has(target)) return false;
      if (!removed.has(winner)) return true;
      state.movement.returning.push(target);
      return false;
    });
  }
  if (choice && (removed.has(choice.player) || removed.has(choice.target))) {
    state.choice = null;
    if (choice.type === 'displace' && !removed.has(choice.target)) {
      state.movement.returning.push(choice.target);
    }
  }
  if (state.stage === 'planning' && living(state).every(player => state.commits[player.id] !== null)) {
    revealMoves(state, events);
  }
  if (!state.choice) advance(state, events);
  return {state, events};
}

export function applyAction(input, action) {
  const player = input.players[action?.player];
  if (!Number.isInteger(action?.player) || !player?.hp || action.round !== input.round) {
    throw Error('Action is for a different round or an inactive player');
  }
  const state = structuredClone(input);
  const events = [];
  if (action.type === 'commit') {
    if (state.stage !== 'planning' || state.commits[player.id] !== null || !legalMoves(player).includes(action.cell)) {
      throw Error('This move cannot be committed');
    }
    state.commits[player.id] = action.cell;
    events.push({type: 'commit', player: player.id});
    if (living(state).every(active => state.commits[active.id] !== null)) {
      revealMoves(state, events);
      advance(state, events);
    }
  } else if (action.type === 'choose') {
    const choice = state.choice;
    if (!choice || choice.player !== player.id || choice.id !== action.choice || !isCell(action.cell) ||
        !choice.options.includes(action.cell)) {
      throw Error('This choice is no longer available');
    }
    state.choice = null;
    if (choice.type === 'displace') {
      state.movement.positions[choice.target] = action.cell;
      events.push({type: 'displace', player: choice.player, target: choice.target, from: choice.from, to: action.cell});
    } else {
      resolveCardChoice(state, choice, action.cell, events);
    }
    advance(state, events);
  } else {
    throw Error('Unknown game action');
  }
  return {state, events};
}

export function publicView(state, viewer = null) {
  const ready = state.commits.map(cell => cell !== null);
  const choice = state.choice;
  const view = {
    round: state.round, stage: state.stage, phase: state.phase, winner: state.winner,
    board: [...state.board], players: structuredClone(state.players), ready,
    legal: [],
    choice: choice && {id: choice.id, type: choice.type, player: choice.player, target: choice.target, from: choice.from},
  };
  if (choice?.player === viewer) {
    view.legal = [...choice.options];
  } else if (state.stage === 'planning' && state.players[viewer] && !ready[viewer]) {
    view.legal = legalMoves(state.players[viewer]);
  }
  return view;
}
