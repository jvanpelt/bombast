import {CARDS, PHASES, SIZE} from './game-state.js';

export const coordinates = cell => `row ${Math.floor(cell / SIZE) + 1}, column ${cell % SIZE + 1}`;

export function describeEvent(event, players) {
  const name = id => players[id]?.name ?? '';
  const who = name(event.player);
  const target = name(event.target);
  const card = CARDS[event.card]?.name;
  switch (event.type) {
    case 'reveal': return `Moves revealed. ${event.moves.map(move => `${name(move.player)} chose ${coordinates(move.to)}`).join('. ')}.`;
    case 'dice': {
      const reasons = {
        collision: 'Contested move', fallback: 'Contested return', category: 'Category priority',
        'displacement-order': 'Placement priority', target: card, parity: 'Cluster Bomb',
      };
      return `${reasons[event.reason]} rolls. ${event.rolls.map(roll => `${name(roll.player)} ${roll.value}`).join(', ')}.`;
    }
    case 'move': return;
    case 'displace': return `${who} placed ${target} on ${coordinates(event.to)}.`;
    case 'phase': return PHASES[event.phase];
    case 'card': return event.card === 'blank' ? undefined : `${who} played ${card}.`;
    case 'hold': return `${who} picked up ${card}.`;
    case 'consume': return `${who} used ${card}.`;
    case 'damage': return `${who} lost ${event.amount} HP to ${card}.`;
    case 'heal': return `${who} gained ${event.amount} HP.`;
    case 'block': return `${who} blocked ${card} with Shield.`;
    case 'eliminate': return event.reason === 'disconnect' ? `${who} disconnected and was eliminated.` : `${who} was eliminated.`;
    case 'control': return `${who} moved ${target} to ${coordinates(event.to)}.`;
    case 'control-stay': return `${target} had no available neighboring card.`;
    case 'disarm': return `${who} disarmed ${target}.`;
    case 'freeze': return event.effective ? `${who} froze ${target}.${event.preservesMine ? ' The Mine stays.' : ''}` : `Freeze had no effect on ${target}.`;
    case 'skip': return `${who} skipped ${card} while frozen.`;
    case 'portal': return `${who} portaled to ${coordinates(event.to)}.`;
    case 'portal-stay': return `${who} stayed on the entry portal. All exits were occupied or used.`;
    case 'game-over': return event.winner === null ? 'The game ended in a draw.' : `${name(event.winner)} won!`;
  }
}
