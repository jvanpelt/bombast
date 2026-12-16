import {CARDS, PHASES, distance} from './engine.js';
import {coordinates} from './game-log.js';
import {icon} from './icons.js';

const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
export const escape = value => String(value).replace(/[&<>"']/g, char => entities[char]);
const phaseColors = ['health','portal','shield','bomb','mine'].map(id => CARDS[id].color);

class BombastBoard extends HTMLElement {
  draw(view, selected, viewer, developer) {
    const planner = view.stage === 'planning' ? view.players[viewer] : null;
    this.innerHTML = view.board.map((id, cell) => {
      const player = view.players.find(player => player.hp && player.pos === cell);
      const card = CARDS[id];
      const legal = view.legal.includes(cell);
      const extended = legal && planner && distance(planner.pos, cell) > 1;
      const classes = ['tile', !card && 'empty', legal && 'legal', extended && 'extended',
        selected === cell && 'selected', view.choice?.from === cell && 'choice-origin'].filter(Boolean).join(' ');
      return `<button class="${classes}" data-cell="${cell}" aria-pressed="${selected === cell}"
        style="--card:${card?.color ?? '#7a7f86'}"
        aria-label="${coordinates(cell)}, ${card?.name ?? 'Empty'}${player ? ', '+escape(player.name) : ''}${extended ? ', uses Long Jump' : ''}"
        ${legal || developer ? '' : 'disabled'}>
        ${card && id !== 'blank' ? `<span class="symbol ${player ? 'occupied' : ''}">${icon(id)}</span>` : ''}
        ${player ? '<span class="piece" aria-hidden="true" style="--player:'+player.color+'"><i></i><b></b><em></em></span>' : ''}
      </button>`;
    }).join('');
  }
}

class PlayerPanel extends HTMLElement {
  draw(player, ready, active, winner) {
    this.style.setProperty('--player', player.color);
    this.classList.toggle('eliminated', player.hp === 0);
    this.classList.toggle('active-player', active);
    const status = !player.hp ? 'Eliminated' : winner ? 'Winner' : ready ? 'Ready' : '';
    this.innerHTML = `<div class="player-head"><strong><span class="dot"></span>${escape(player.name)}</strong>
      <span>${player.hp}/10</span></div>
      <div class="health" aria-label="${player.hp} health">${Array.from({length:10}, (_, i) =>
        `<i class="${i < player.hp ? 'full' : ''}"></i>`).join('')}</div>
      <div class="held" aria-label="Held cards">${player.held.map(id =>
        `<span title="${CARDS[id].name}" role="img" aria-label="${CARDS[id].name}">${icon(id)}</span>`).join('')}
        ${status ? `<small>${status}</small>` : ''}</div>`;
  }
}

class PhaseIndicator extends HTMLElement {
  draw(active) {
    this.innerHTML = PHASES.map((name, index) => `<span class="phase ${index === active ? 'active' : ''}"
      ${index === active ? 'aria-current="step"' : ''} style="--phase:${phaseColors[index]}">${name}</span>`).join('');
  }
}

customElements.define('bombast-board', BombastBoard);
customElements.define('bombast-player-panel', PlayerPanel);
customElements.define('bombast-phase-indicator', PhaseIndicator);
