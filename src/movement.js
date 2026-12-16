import {
  CELLS, clockwiseFrom, consumeHeld, distance, living, requestChoice, rollPriority,
} from './game-state.js';

export function revealMoves(state, events) {
  const players = living(state);
  const moves = players.map(player => ({
    player: player.id, from: player.pos, to: state.commits[player.id],
  }));
  state.stage = 'movement';
  state.movement = {positions: state.players.map(() => null), returning: [], displaced: []};
  const {positions, returning, displaced} = state.movement;
  events.push({type: 'reveal', moves});

  for (const move of moves) {
    if (distance(move.from, move.to) > 1) consumeHeld(state, state.players[move.player], 'jump', events);
  }
  const destinations = [...new Set(moves.map(move => move.to))].sort((a, b) => a - b);
  for (const cell of destinations) {
    const contenders = moves.filter(move => move.to === cell);
    const winner = rollPriority(state, contenders.map(move => move.player), true, 'collision', events, {cell});
    positions[winner] = cell;
    for (const move of contenders) {
      if (move.player === winner) continue;
      if (move.from === cell) displaced.push({winner, target: move.player, cell});
      else returning.push(move.player);
    }
  }
}

function settleReturns(state, events) {
  const {positions, returning, displaced} = state.movement;
  while (returning.length) {
    const returningPlayer = returning.shift();
    const cell = state.players[returningPlayer].pos;
    const occupant = positions.indexOf(cell);
    if (occupant < 0) {
      positions[returningPlayer] = cell;
      continue;
    }
    const contenders = clockwiseFrom([returningPlayer, occupant], 0);
    const winner = rollPriority(state, contenders, true, 'fallback', events, {cell});
    const loser = returningPlayer === winner ? occupant : returningPlayer;
    positions[winner] = cell;
    positions[loser] = null;
    if (state.players[loser].pos !== cell) {
      returning.push(loser);
    } else {
      displaced.push({winner, target: loser, cell});
    }
  }
}

export function resolveMovement(state, events) {
  settleReturns(state, events);
  const {positions, displaced} = state.movement;
  if (displaced.length) {
    if (displaced.length > 1 && !state.movement.ordered) {
      const winners = [...new Set(displaced.map(move => move.winner))];
      const first = rollPriority(state, winners, true, 'displacement-order', events);
      const order = clockwiseFrom(winners, first);
      displaced.sort((a, b) => order.indexOf(a.winner) - order.indexOf(b.winner));
      state.movement.ordered = true;
    }
    const {winner, target, cell} = displaced.shift();
    const options = CELLS.filter(to => distance(cell, to) === 1 && !positions.includes(to));
    requestChoice(state, {type: 'displace', player: winner, target, from: cell, options}, events);
    return false;
  }
  for (const player of living(state)) {
    const from = player.pos;
    const to = positions[player.id];
    player.pos = to;
    events.push({type: 'move', player: player.id, from, to});
  }
  state.movement = null;
  state.stage = 'cards';
  return true;
}
