import {CARDS, aligned, distance, random} from './game-state.js';

function cardValue(view, player, cell) {
  const opponents = view.players.filter(other => other.id !== player.id && other.hp > 0);
  const nearby = range => opponents.filter(other => distance(other.pos, cell) <= range).length;
  const card = view.board[cell];
  switch (card) {
    case 'health': return player.hp < 10 ? 3 + (10 - player.hp) / 3 : 0;
    case 'shield': return 3;
    case 'jump': return player.held.includes('jump') ? 1 : 2.5;
    case 'rage': return 2.5;
    case 'disarm': return Math.min(4, opponents.reduce((sum, other) => sum + other.held.length, 0) * 1.35);
    case 'freeze': return 1.5;
    case 'control': return 2.5;
    case 'portal': return view.board.filter(id => id === 'portal').length > 1 ? 1.7 : 0;
    case 'grenade': return nearby(1) ? 3 + nearby(1) : 0.75;
    case 'bomb': return nearby(2) ? 3 + nearby(2) : 1;
    case 'laser': return 0.8 + 2 * opponents.filter(other => aligned(cell, other.pos)).length;
    case 'nuke': return 4 + opponents.length;
    case 'cluster': return 1.2 + opponents.length;
    case 'missile':
    case 'pilfer': return 4;
    case 'mine': return -9;
    default: return 0;
  }
}

export function botDecision(view, id, rng) {
  const player = view.players[id];
  const choice = view.choice;
  const target = view.players[choice?.target];
  let best = -Infinity;
  let selected = !choice && view.legal.includes(player.pos) ? player.pos : undefined;
  for (const cell of view.legal) {
    // Keep the random draw per legal tile so filtering Mines preserves the other scores.
    const noise = random(rng) * 1.8;
    if (!choice && view.board[cell] === 'mine') continue;
    let score = cardValue(view, player, cell);
    if (!choice) {
      const jumpCost = distance(player.pos, cell) > 1 ? 0.9 : 0;
      const nearest = Math.min(...view.players.filter(p => p.hp && p.id !== id).map(p => distance(p.pos, cell)));
      score += -jumpCost - 0.2 * (Number.isFinite(nearest) ? nearest : 0);
    } else if (choice.type === 'portal') {
      const arsenal = view.board.filter((card, to) => CARDS[card]?.phase === 3 && distance(to, cell) <= 1);
      score = arsenal.length;
    } else {
      score = -cardValue(view, target, cell);
    }
    score += noise;
    if (score > best) {
      selected = cell;
      best = score;
    }
  }
  if (selected === undefined) throw Error('The bot was asked to act without a legal option');
  return selected;
}
