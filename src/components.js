import {CARDS, PHASES, distance} from './engine.js';
import {coordinates} from './game-log.js';
import {icon} from './icons.js';

const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
export const escape = value => String(value).replace(/[&<>"']/g, char => entities[char]);
const phaseColors = ['health','portal','shield','bomb','mine'].map(id => CARDS[id].color);
const cube = player => `<span class="piece" aria-hidden="true" style="--player:${player.color}"><i></i><b></b><em></em></span>`;
const choiceCards = {portal:'portal', control:'control'};

function boardFace(id, occupied) {
  return id && id !== 'blank' ? `<span class="symbol ${occupied ? 'occupied' : ''}">${icon(id)}</span>` : '';
}

function liftedPiece(player, id, reveal) {
  const color = CARDS[id]?.color;
  return `<span class="turn-focus ${color ? 'with-face' : ''} ${reveal ? 'lift-reveal' : ''}" aria-hidden="true"
    ${color ? `style="--face-color:${color}"` : ''}>${boardFace(id, true)}${cube(player)}</span>`;
}

class BombastBoard extends HTMLElement {
  draw(view, selected, viewer, developer, frame) {
    const planner = view.stage === 'planning' ? view.players[viewer] : null;
    this.innerHTML = view.board.map((id, cell) => {
      const player = view.players.find(player => player.hp && player.pos === cell);
      const card = CARDS[id];
      const legal = view.legal.includes(cell);
      const extended = legal && planner && distance(planner.pos, cell) > 1;
      const claims = frame?.claims?.filter(move => move.to === cell) ?? [];
      const claimNames = claims.map(move => view.players[move.player].name);
      const inArea = frame?.area?.includes(cell);
      const focused = frame?.focus?.includes(cell);
      const affected = frame?.affected?.includes(cell);
      const acting = player && player.id === (frame?.actor ?? view.choice?.player);
      const rememberedCard = frame?.cardCell === cell ? frame.card : choiceCards[view.choice?.type];
      const classes = ['tile', !card && 'empty', legal && 'legal', extended && 'extended',
        claims.length && 'revealed-destination', focused && 'playing-cell', affected && 'affected-cell',
        acting && 'acting-tile',
        inArea && 'effect-area', frame?.kind === 'effect' && !inArea && !focused && !affected && !acting && 'outside-effect',
        selected === cell && 'selected', view.choice?.from === cell && 'choice-origin'].filter(Boolean).join(' ');
      return `<button class="${classes}" data-cell="${cell}" aria-pressed="${selected === cell}"
        style="--card:${card?.color ?? '#7a7f86'}"
        aria-label="${coordinates(cell)}, ${card?.name ?? 'Empty'}${player ? ', '+escape(player.name) : ''}${extended ? ', uses Long Jump' : ''}${claimNames.length ? ', chosen by '+escape(claimNames.join(', ')) : ''}"
        ${legal || developer ? '' : 'disabled'}>
        ${acting ? liftedPiece(player, id ?? rememberedCard, frame?.kind === 'card')
          : boardFace(id, Boolean(player)) + (player ? cube(player) : '')}
        ${claims.length ? `<span class="move-claims" aria-hidden="true">${claims.map(move =>
          '<i style="--player:'+view.players[move.player].color+'"></i>').join('')}</span>` : ''}
      </button>`;
    }).join('');
  }
}

export function actionBanner(frame, status) {
  if (!frame) return `<div class="status">${escape(status)}</div>`;
  if (frame.kind === 'phase') return '<div class="status" data-beat="phase"></div>';
  const card = CARDS[frame.card];
  const player = frame.view.players[frame.actor];
  const copy = (frame.kind === 'dice' || frame.kind === 'result') && frame.detail
    ? frame.detail : frame.statement ?? frame.title;
  const rolls = frame.rolls?.map(({player, value}) => {
    const roller = frame.view.players[player];
    return `<span class="die-result" style="--player:${roller.color}">${escape(roller.name)} <b>${value}</b></span>`;
  }).join('') ?? '';
  const icons = card ? 'with-card' : player ? 'with-player' : '';
  return `<div class="status round-cue ${icons} ${frame.kind === 'card' ? 'card-reveal' : ''}" data-beat="${frame.kind}"
    style="--cue:${card?.color ?? '#f6b04b'}">
    ${player ? `<span class="cue-actor" aria-hidden="true">${cube(player)}</span>` : ''}
    ${card ? `<span class="played-card" aria-hidden="true">${icon(frame.card)}</span>` : ''}
    <div class="cue-copy">
      <strong>${escape(copy)}</strong>
      ${rolls ? `<span class="dice-results">${rolls}</span>` : ''}
    </div>
  </div>`;
}

class PlayerPanel extends HTMLElement {
  draw(player, ready, active, winner, acting) {
    this.style.setProperty('--player', player.color);
    this.classList.toggle('eliminated', player.hp === 0);
    this.classList.toggle('active-player', active);
    this.classList.toggle('acting-player', acting);
    const status = !player.hp ? 'Eliminated' : winner ? 'Winner' : acting ? 'Acting' : ready ? 'Ready' : '';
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
    this.classList.toggle('has-active-phase', Boolean(PHASES[active]));
    this.innerHTML = PHASES.map((name, index) => `<span class="phase ${index === active ? 'active' : ''}"
      ${index === active ? 'aria-current="step"' : ''} style="--phase:${phaseColors[index]}">${name}</span>`).join('');
  }
}

customElements.define('bombast-board', BombastBoard);
customElements.define('bombast-player-panel', PlayerPanel);
customElements.define('bombast-phase-indicator', PhaseIndicator);
