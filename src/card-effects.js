import {
  CARDS, CELLS, HELD_CARDS, MAX_HEALTH, aligned, clockwiseFrom, consumeHeld, discardCell, discardHeld,
  distance, living, requestChoice, rollPlayers, rollPriority,
} from './game-state.js';

const opponentsOf = (state, player) => living(state).filter(opponent => opponent.id !== player.id);

function heal(player, amount, events, card) {
  const gain = Math.min(MAX_HEALTH - player.hp, amount);
  player.hp += gain;
  if (gain) events.push({type: 'heal', player: player.id, amount: gain, card});
}

function damage(state, player, amount, events, card, attacker = null) {
  const loss = Math.min(player.hp, amount);
  if (!loss) return;
  player.hp -= loss;
  events.push({type: 'damage', player: player.id, amount: loss, card, attacker});
  if (!player.hp) {
    discardHeld(state, player);
    events.push({type: 'eliminate', player: player.id});
  }
}

function blocked(state, attacker, target, card, events) {
  if (!consumeHeld(state, target, 'shield', events)) return false;
  events.push({type: 'block', player: target.id, attacker: attacker.id, card});
  return true;
}

function lowestOpponent(state, opponents, player, card, events) {
  const ids = opponents.map(opponent => opponent.id);
  const context = {player: player.id, card};
  if (ids.length === 1 && card !== 'missile') rollPlayers(state, ids, 'target', events, context);
  const victim = rollPriority(state, ids, false, 'target', events, context);
  return state.players[victim];
}

function playPortal(state, player, events) {
  const occupied = living(state).map(other => other.pos);
  const options = CELLS.filter(cell => state.board[cell] === 'portal' && !occupied.includes(cell));
  if (options.length) {
    requestChoice(state, {type: 'portal', player: player.id, from: player.pos, options}, events);
  } else {
    events.push({type: 'portal-stay', player: player.id, cell: player.pos});
  }
}

function playFreeze(state, player, opponents, events) {
  if (!opponents.length) return;
  const target = lowestOpponent(state, opponents, player, 'freeze', events);
  const effective = !state.played.includes(target.id) && !state.frozen.includes(target.id);
  if (effective) {
    state.frozen.push(target.id);
    discardCell(state, target.pos);
  }
  events.push({type: 'freeze', player: player.id, target: target.id, effective});
}

function playControl(state, player, opponents, events) {
  if (!opponents.length) return;
  const target = lowestOpponent(state, opponents, player, 'control', events);
  const occupied = living(state).map(other => other.pos);
  const options = CELLS.filter(cell =>
    distance(target.pos, cell) === 1 && state.board[cell] !== null && !occupied.includes(cell)
  );
  if (options.length) {
    requestChoice(state, {type: 'control', player: player.id, target: target.id, from: target.pos, options}, events);
  } else {
    events.push({type: 'control-stay', player: player.id, target: target.id});
  }
}

function playPilfer(state, player, target, amount, events) {
  if (blocked(state, player, target, 'pilfer', events)) return;
  const taken = Math.min(target.hp, amount);
  damage(state, target, taken, events, 'pilfer', player.id);
  heal(player, taken, events, 'pilfer');
}

function weaponTargets(state, player, opponents, card, events) {
  switch (card) {
    case 'grenade': return opponents.filter(target => distance(player.pos, target.pos) <= 1);
    case 'bomb': return opponents.filter(target => distance(player.pos, target.pos) <= 2);
    case 'laser': return opponents.filter(target => aligned(player.pos, target.pos));
    case 'missile': return [lowestOpponent(state, opponents, player, card, events)];
    case 'nuke': return opponents;
    case 'cluster': {
      const [attacker, ...rolls] = rollPlayers(
        state, [player.id, ...opponents.map(opponent => opponent.id)],
        'parity', events, {player: player.id, card},
      );
      return rolls.filter(roll => roll.value % 2 === attacker.value % 2).map(roll => state.players[roll.player]);
    }
  }
}

function playWeapon(state, player, opponents, card, events) {
  const amount = consumeHeld(state, player, 'rage', events) ? 2 : 1;
  if (!opponents.length) return;
  if (card === 'pilfer') {
    playPilfer(state, player, lowestOpponent(state, opponents, player, card, events), amount, events);
    return;
  }
  for (const target of weaponTargets(state, player, opponents, card, events)) {
    if (!blocked(state, player, target, card, events)) damage(state, target, amount, events, card, player.id);
  }
}

export function playCard(state, player, events) {
  const cell = player.pos;
  const card = state.board[cell];
  if (!player.hp || card === null) return;
  if (state.frozen.includes(player.id)) {
    discardCell(state, cell);
    events.push({type: 'skip', player: player.id, card, reason: 'frozen'});
    return;
  }

  state.played.push(player.id);
  state.board[cell] = null;
  events.push({type: 'card', player: player.id, card, cell});
  if (HELD_CARDS.includes(card)) {
    player.held.push(card);
    events.push({type: 'hold', player: player.id, card});
    return;
  }

  state.discard.push(card);
  const opponents = opponentsOf(state, player);
  switch (card) {
    case 'blank': return;
    case 'health': heal(player, 1, events, card); return;
    case 'mine': damage(state, player, 1, events, card); return;
    case 'portal': playPortal(state, player, events); return;
    case 'freeze': playFreeze(state, player, opponents, events); return;
    case 'control': playControl(state, player, opponents, events); return;
    case 'disarm':
      for (const opponent of opponents) {
        if (!opponent.held.length) continue;
        events.push({type: 'disarm', player: player.id, target: opponent.id, cards: [...opponent.held]});
        discardHeld(state, opponent);
      }
      return;
    default: playWeapon(state, player, opponents, card, events);
  }
}

export function resolveCardChoice(state, choice, cell, events) {
  if (choice.type === 'portal') {
    const player = state.players[choice.player];
    discardCell(state, cell);
    player.pos = cell;
    events.push({type: 'portal', player: player.id, from: choice.from, to: cell});
    return;
  }

  const target = state.players[choice.target];
  discardCell(state, target.pos);
  target.pos = cell;
  events.push({type: 'control', player: choice.player, target: target.id, from: choice.from, to: cell});
  if (state.frozen.includes(target.id)) {
    playCard(state, target, events);
    return;
  }
  const phase = CARDS[state.board[cell]].phase;
  if (phase < state.phase) {
    playCard(state, target, events);
  } else if (phase === state.phase && !state.queue.includes(target.id)) {
    state.queue = clockwiseFrom([...state.queue, target.id], choice.player);
  }
}
