import {CARDS, MAX_HEALTH, aligned, distance, legalMoves, random} from './game-state.js';

export const BOT_LEVELS = Object.freeze({easy: 'Easy', normal: 'Normal', hard: 'Hard'});
export const DEFAULT_BOT_LEVEL = 'normal';
const VARIATION = {easy: 0.6, normal: 1.8, hard: 0.6};
const EASY_CARD_VALUES = {
  health: 4, portal: 2, shield: 3, jump: 2, rage: 3, freeze: 2, disarm: 2, control: 2,
  grenade: 3, bomb: 4, nuke: 5, missile: 4, laser: 3, cluster: 3, pilfer: 4, mine: -9,
};

function cardValue(view, player, cell) {
  const opponents = view.players.filter(other => other.id !== player.id && other.hp > 0);
  const nearby = range => opponents.filter(other => distance(other.pos, cell) <= range).length;
  const card = view.board[cell];
  switch (card) {
    case 'health': return player.hp < MAX_HEALTH ? 3 + (MAX_HEALTH - player.hp) / 3 : 0;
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

function hitChance(card, from, to, opponentCount) {
  switch (card) {
    case 'grenade': return Number(distance(from, to) <= 1);
    case 'bomb': return Number(distance(from, to) <= 2);
    case 'laser': return Number(aligned(from, to));
    case 'nuke': return 1;
    case 'cluster': return 0.5;
    case 'missile':
    case 'pilfer': return 1 / opponentCount;
    default: return 0;
  }
}

function tacticalValue(view, player, cell, opponents) {
  const card = view.board[cell];
  const needsTargetInRange = card === 'grenade' || card === 'laser';
  const heals = card === 'health' && player.hp < MAX_HEALTH;
  const healthAfterCard = player.hp + Number(heals);
  const protectedByShield = card === 'shield' || player.held.includes('shield');
  const damage = player.held.includes('rage') ? 2 : 1;
  let score = needsTargetInRange ? 0 : cardValue(view, player, cell);
  let expectedHits = 0;
  for (const {opponent, moves} of opponents) {
    const shielded = opponent.held.includes('shield');
    const lethal = !shielded && opponent.hp <= damage;
    const hitValue = shielded ? 0.5 : damage + (lethal ? 2 : 0);
    const incomingDamage = opponent.held.includes('rage') ? 2 : 1;
    const riskWeight = protectedByShield ? 0.35 : incomingDamage >= healthAfterCard ? 4 : 1.4;
    for (const destination of moves) {
      const chance = hitChance(card, cell, destination, opponents.length);
      const outgoing = chance * hitValue;
      const incoming = hitChance(view.board[destination], destination, cell, opponents.length) * incomingDamage;
      expectedHits += chance / moves.length;
      // A Shield can stop a hit, but several opponents may attack in the same round.
      score += (outgoing - incoming * riskWeight - Number(destination === cell)) / moves.length;
    }
  }
  if (needsTargetInRange) score += expectedHits ? 3 * Math.min(1, expectedHits) : -1;
  if (heals) score += 1.5 + (MAX_HEALTH - player.hp) / 3;
  return score;
}

function positionValue(cell, opportunities) {
  // Compare the best options a destination leaves nearby. The card landed on is consumed.
  return opportunities.filter(option => option.cell !== cell)
    .map(option => option.value / (1 + distance(cell, option.cell)))
    .sort((a, b) => b - a)
    .slice(0, 3)
    .reduce((total, value) => total + value * 0.65, 0);
}

export function botDecision(view, id, rng, level = DEFAULT_BOT_LEVEL) {
  const player = view.players[id];
  const choice = view.choice;
  const target = view.players[choice?.target];
  const opponents = view.players.filter(other => other.hp > 0 && other.id !== id);
  const tactical = level === 'hard' && !choice;
  const forecasts = tactical ? opponents.map(opponent => ({opponent, moves: legalMoves(opponent)})) : [];
  const opportunities = tactical ? view.board
    .map((_, cell) => ({cell, value: cardValue(view, player, cell)}))
    .filter(option => option.value > 0) : [];
  const variation = Object.hasOwn(VARIATION, level) ? VARIATION[level] : VARIATION.normal;
  const value = (recipient, cell) => level === 'easy'
    ? EASY_CARD_VALUES[view.board[cell]] ?? 0 : cardValue(view, recipient, cell);
  let best = -Infinity;
  let selected = !choice && view.legal.includes(player.pos) ? player.pos : undefined;
  for (const cell of view.legal) {
    // Keep the random draw per legal tile so filtering Mines preserves the other scores.
    const noise = random(rng) * variation;
    if (!choice && view.board[cell] === 'mine') continue;
    let score = tactical ? tacticalValue(view, player, cell, forecasts) + positionValue(cell, opportunities)
      : value(player, cell);
    if (!choice && level !== 'easy') {
      const jumpCost = distance(player.pos, cell) > 1 ? 0.9 : 0;
      const nearest = Math.min(...opponents.map(p => distance(p.pos, cell)));
      score += -jumpCost - 0.2 * (Number.isFinite(nearest) ? nearest : 0);
    } else if (choice?.type === 'portal') {
      const arsenal = view.board.filter((card, to) => CARDS[card]?.phase === 3 && distance(to, cell) <= 1);
      score = arsenal.length;
    } else if (choice) {
      score = -value(target, cell);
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
