import {CARDS, MAX_HEALTH, PHASES, distance} from './engine.js';
import {coordinates} from './game-log.js';
import {icon} from './icons.js';

const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
export const escape = value => String(value).replace(/[&<>"']/g, char => entities[char]);
const phaseColors = ['health','portal','shield','bomb','mine'].map(id => CARDS[id].color);
const cube = player => `<span class="piece" aria-hidden="true" style="--player:${player.color}"><i></i><b></b><em></em></span>`;
const choiceCards = {portal:'portal', control:'control'};
const pipCells = [[], [5], [1,9], [1,5,9], [1,3,7,9], [1,3,5,7,9], [1,3,4,6,7,9]];
const rollingFaces = [2,6,1,4,3,5,4];

export function screenDialog(id, title, content, closeLabel = 'Return to game') {
  return `<dialog id="${id}" class="screen-dialog" aria-labelledby="${id}-title">
    <div class="screen-dialog-content">
      <header class="screen-dialog-heading">
        <h1 id="${id}-title">${title}</h1>
        <button type="button" data-action="close-dialog" autofocus>${closeLabel}</button>
      </header>
      ${content}
    </div>
  </dialog>`;
}

function boardFace(id, occupied) {
  return id && id !== 'blank' ? `<span class="symbol ${occupied ? 'occupied' : ''}">${icon(id)}</span>` : '';
}

export function cardKey() {
  const descriptions = {
    health: `Gain 1 health, up to ${MAX_HEALTH}.`,
    portal: 'Choose another unoccupied Portal to move to.',
    shield: 'Hold until an opponent’s weapon hits you. Block the entire attack.',
    jump: 'Hold until you move outside your usual one-card range. Move up to two cards away.',
    rage: 'Double the damage of your next weapon attack.',
    disarm: 'Discard every opponent’s held cards.',
    freeze: 'Freeze an opponent for this round. They skip their unplayed card. Mines still detonate.',
    control: 'Move an opponent to a neighboring space. They play the card they land on.',
    grenade: 'Deal 1 damage to opponents within a one-card radius, including diagonals.',
    bomb: 'Deal 1 damage to opponents within a two-card radius, including diagonals.',
    nuke: 'Deal 1 damage to every opponent.',
    missile: 'Deal 1 damage to the opponent who rolls lowest. A lone opponent is targeted automatically.',
    laser: 'Deal 1 damage to opponents in your row or column.',
    cluster: 'Everyone rolls. Deal 1 damage to opponents whose rolls match yours as odd or even.',
    pilfer: 'Take 1 health from the opponent who rolls lowest. A lone opponent is targeted automatically.',
    mine: 'Lose 1 health. Shield offers no protection.',
    blank: 'No effect.',
  };
  return `<ul class="card-key-list" role="list">${Object.entries(CARDS).map(([id, {name, color}]) => `
    <li>
      <span class="tile" style="--card:${color}" aria-hidden="true">${boardFace(id)}</span>
      <div><strong>${name}</strong><p>${descriptions[id]}</p></div>
    </li>`).join('')}</ul>`;
}

function dieFace(value, step = 0) {
  const pips = pipCells[value].map(cell => {
    const row = Math.floor((cell - 1) / 3) + 1;
    const column = (cell - 1) % 3 + 1;
    return `<i style="grid-area:${row}/${column}"></i>`;
  }).join('');
  return `<span class="board-die-face" style="--face-step:${step}">${pips}</span>`;
}

function boardDie(player, die, duration) {
  const rolling = die.value === null;
  const classes = ['board-die', rolling && 'is-rolling', die.marked && 'is-marked',
    die.tied && 'is-tied', die.reference && 'is-reference', die.held && 'is-held'].filter(Boolean).join(' ');
  const faces = rolling ? rollingFaces.map((_, step) =>
    dieFace(rollingFaces[(step + player.id) % rollingFaces.length], step)).join('') : dieFace(die.value);
  const face = `<span class="${classes}" data-die-value="${die.value ?? 'rolling'}" aria-hidden="true"
    style="--player:${player.color}">${faces}${rolling ? '<b class="die-pending">?</b>' : ''}</span>`;
  return rolling ? `<span class="rolling-piece" aria-hidden="true"
    style="--roll-delay:${die.delay}ms;--roll-duration:${duration - die.delay}ms;--face-count:${rollingFaces.length}">
    ${cube(player)}${face}</span>` : face;
}

function liftedPiece(piece, id, reveal, target = false) {
  const color = CARDS[id]?.color;
  return `<span class="turn-focus ${target ? 'target-focus' : ''} ${color ? 'with-face' : ''}
    ${reveal ? 'lift-reveal' : ''}" aria-hidden="true"
    ${color ? `style="--face-color:${color}"` : ''}>${boardFace(id, true)}${piece}</span>`;
}

class BombastBoard extends HTMLElement {
  draw(view, selected, viewer, developer, frame) {
    const planner = view.stage === 'planning' ? view.players[viewer] : null;
    const dice = new Map(frame?.dice?.map(die => [die.player, die]));
    const damaged = new Set(frame?.results?.filter(event => event.type === 'damage')
      .map(event => view.players[event.player].pos));
    const choiceTarget = view.choice?.target;
    this.innerHTML = view.board.map((id, cell) => {
      const players = view.players.filter(player => player.hp && player.pos === cell);
      const shared = players.length > 1;
      const targeted = players.some(player => player.id === choiceTarget);
      const pieces = players.map(player => {
        const die = dice.get(player.id);
        const piece = die ? boardDie(player, die, frame.duration) : cube(player);
        const choiceClass = player.id === choiceTarget ? ' choice-target-piece'
          : player.id === view.choice?.player ? ' choice-actor-piece' : '';
        return `<span class="board-piece${choiceClass}" data-player="${player.id}" aria-hidden="true">${piece}</span>`;
      }).join('');
      const occupants = players.map(player => {
        const die = dice.get(player.id);
        const label = die ? die.value === null ? ', rolling a die' : `, rolled ${die.value}` : '';
        return escape(player.name) + label;
      });
      const card = CARDS[id];
      const legal = view.legal.includes(cell);
      const tutorialDestination = view.tutorialDestination === cell;
      const extended = legal && planner && distance(planner.pos, cell) > 1;
      const claims = frame?.claims?.filter(move => move.to === cell) ?? [];
      const claimNames = claims.map(move => view.players[move.player].name);
      const inArea = frame?.area?.includes(cell);
      const focused = frame?.focus?.includes(cell);
      const affected = frame?.affected?.includes(cell);
      const damage = damaged.has(cell) || (affected && frame?.kind === 'effect');
      const acting = players.length === 1 && players[0].id === (frame?.actor ?? view.choice?.player);
      const rememberedCard = frame?.cardCell === cell ? frame.card : choiceCards[view.choice?.type];
      const groupedPieces = shared ? `<span class="shared-pieces">${pieces}</span>` : pieces;
      const classes = ['tile', !card && 'empty', legal && 'legal', extended && 'extended',
        tutorialDestination && 'tutorial-destination',
        claims.length && 'revealed-destination', focused && 'playing-cell', affected && 'affected-cell', damage && 'damage-cell',
        affected && frame?.kind === 'refill' && 'dealing',
        acting && 'acting-tile', targeted && 'target-tile', shared && 'shared-tile',
        inArea && 'effect-area', frame?.kind === 'effect' && !inArea && !focused && !affected && !acting && 'outside-effect',
        selected === cell && 'selected', view.choice?.from === cell && 'choice-origin'].filter(Boolean).join(' ');
      return `<button class="${classes}" data-cell="${cell}" aria-pressed="${selected === cell}"
        style="--card:${card?.color ?? '#7a7f86'}"
        aria-label="${coordinates(cell)}, ${card?.name ?? 'Empty'}${occupants.length ? ', '+occupants.join('; ') : ''}${extended ? ', uses Long Jump' : ''}${claimNames.length ? ', chosen by '+escape(claimNames.join(', ')) : ''}"
        ${legal || developer ? '' : 'disabled'}>
        ${acting || targeted ? liftedPiece(groupedPieces, id ?? (acting ? rememberedCard : null), frame?.kind === 'card', targeted)
          : boardFace(id, players.length === 1) + groupedPieces}
        ${claims.length ? `<span class="move-claims" aria-hidden="true">${claims.map(move =>
          '<i style="--player:'+view.players[move.player].color+'"></i>').join('')}</span>` : ''}
      </button>`;
    }).join('');
  }
}

export function actionBanner(frame, status, emphasizeStatus = false, view, singleLineChoice = false) {
  if (!frame && view?.choice) {
    const {player, type} = view.choice;
    frame = {kind: 'choice', actor: player, card: choiceCards[type], view, title: status, singleLine: singleLineChoice};
  }
  if (!frame) {
    const copy = escape(status);
    return `<div class="status">${emphasizeStatus ? `<strong class="cue-text">${copy}</strong>` : copy}</div>`;
  }
  if (frame.kind === 'phase') return '<div class="status" data-beat="phase"></div>';
  const card = CARDS[frame.card];
  const player = frame.view.players[frame.actor];
  const copy = frame.statement ?? frame.title;
  const icons = card ? 'with-card' : player ? 'with-player' : '';
  return `<div class="status round-cue ${icons} ${frame.kind === 'card' ? 'card-reveal' : ''}" data-beat="${frame.kind}"
    style="--cue:${card?.color ?? '#f6b04b'}">
    ${player ? `<span class="cue-actor" aria-hidden="true">${cube(player)}</span>` : ''}
    ${card ? `<span class="played-card" aria-hidden="true">${icon(frame.card)}</span>` : ''}
    <div class="cue-copy"><strong class="cue-text${frame.singleLine ? ' single-line' : ''}"${frame.singleLine ? ` title="${escape(copy)}"` : ''}>${escape(copy)}</strong></div>
  </div>`;
}

class PlayerPanel extends HTMLElement {
  draw(player, ready, active, winner, acting) {
    this.style.setProperty('--player', player.color);
    this.classList.toggle('eliminated', player.hp === 0);
    this.classList.toggle('active-player', active);
    this.classList.toggle('acting-player', acting);
    const status = !player.hp ? 'Eliminated' : winner ? 'Winner' : acting ? 'Acting' : ready ? 'Ready' : '';
    const counts = new Map();
    for (const id of player.held) counts.set(id, (counts.get(id) ?? 0) + 1);
    const held = [...counts].map(([id, count]) => {
      const name = CARDS[id].name;
      const label = count > 1 ? `${count} ${name} cards` : name;
      return `<span class="held-card" title="${label}" role="img" aria-label="${label}">${icon(id)}
        ${count > 1 ? `<b aria-hidden="true">×${count}</b>` : ''}</span>`;
    }).join('');
    this.innerHTML = `<div class="player-head">
      <strong><span class="dot"></span><span class="player-name">${escape(player.name)}</span></strong>
      <small class="player-state presence-state" data-state="${status}" ${status ? '' : 'hidden'}>${status}</small>
    </div>
    <div class="player-resources">
      <div class="health" role="img" aria-label="${player.hp} of ${MAX_HEALTH} health">${Array.from({length:MAX_HEALTH}, (_, i) =>
        `<i class="${i < player.hp ? 'full' : ''}"></i>`).join('')}</div>
      <div class="held" role="group" aria-label="${held ? 'Held cards' : 'No held cards'}">${held}</div>
    </div>`;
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
