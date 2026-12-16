import {BOARD_SIZE, CARDS, HELD_CARDS, die} from './engine.js';
import {escape} from './components.js';
import {decodeSave} from './save-format.js';

const numberInRange = (value, max) => Math.min(max, Math.max(0, Math.trunc(Number(value)) || 0));

function takeCard(state, id) {
  for (const pile of [state.deck, state.discard]) {
    const index = pile.lastIndexOf(id);
    if (index < 0) continue;
    pile.splice(index, 1);
    return;
  }
  throw Error(`All copies of ${CARDS[id].name} are in play.`);
}

export class DeveloperTools {
  open = false;
  cell = 0;
  player = 0;
  previewPhase = null;

  reset() {
    this.cell = 0;
    this.player = 0;
    this.previewPhase = null;
  }

  canEdit(game) {
    return game.state.stage === 'planning' && game.state.commits.every(cell => cell === null);
  }

  markup(game) {
    if (!this.open) return '';
    const state = game.state;
    const player = state.players[this.player] ?? state.players[0];
    const disabled = this.canEdit(game) ? '' : 'disabled';
    const options = Object.entries(CARDS).map(([id, card]) => `<option value="${id}">${card.name}</option>`).join('');
    return `<section class="dev"><h2>Developer tools</h2>
      <fieldset class="dev-grid" ${disabled}>
        <label>Board cell <input id="dev-cell" type="number" min="0" max="48" value="${this.cell}"></label>
        <label>Card <select id="dev-card">${options}<option value="empty">Empty</option></select></label>
        <button data-action="dev-place">Set card</button>
        <label>Player <select id="dev-player">${state.players.map(p =>
          `<option value="${p.id}" ${p.id === player.id ? 'selected' : ''}>${escape(p.name)}</option>`).join('')}</select></label>
        <label>HP <input id="dev-hp" type="number" min="0" max="10" value="${player.hp}"></label>
        <button data-action="dev-hp">Set HP</button>
        <button data-action="dev-position">Move player to cell</button>
        <label>Held card <select id="dev-held">${HELD_CARDS.map(id => `<option value="${id}">${CARDS[id].name}</option>`).join('')}</select></label>
        <button data-action="dev-add">Add held card</button>
        <button data-action="dev-clear">Clear held cards</button>
        <label>Queued dice rolls <input id="dev-dice" value="${state.dice.join(', ')}" placeholder="6, 2, 4"></label>
        <button data-action="dev-queue">Set dice queue</button>
      </fieldset>
      <div class="dev-grid">
        <button data-action="dev-roll">Preview die</button>
        <button data-action="dev-phase">Preview next phase</button>
        <button data-action="dev-missile">Preview missile</button>
        <button data-action="dev-export">Export state</button>
        <label class="file">Import JSON<input type="file" id="dev-import" accept="application/json,.json"></label>
      </div>
      <p>${disabled ? 'Board edits are available between rounds.' : 'Click a cell to target it for editing. Queued rolls run before seeded random rolls.'}
        Deck ${state.deck.length}, discard ${state.discard.length}.</p>
    </section>`;
  }

  action(action, app) {
    const {game} = app;
    const state = game.state;
    if (action === 'dev-export') {
      const object = new Blob([JSON.stringify(game, null, 2)], {type:'application/json'});
      const url = URL.createObjectURL(object);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'bombast-state.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (action === 'dev-roll') {
      app.notice(`Preview roll: ${die(structuredClone(state))}.`);
      return;
    }
    if (action === 'dev-phase') {
      this.previewPhase = ((this.previewPhase ?? -1) + 1) % 5;
      app.notice('Phase preview.');
      return;
    }
    if (action === 'dev-missile') {
      const target = state.players.find(p => p.id !== this.player && p.hp);
      if (target) app.previewMissile(state.players[this.player].pos, target.pos);
      return;
    }
    if (!this.canEdit(game)) return;
    const field = id => app.querySelector('#dev-'+id).value;
    const player = state.players[this.player];
    switch (action) {
      case 'dev-place': {
        const card = field('card') === 'empty' ? null : field('card');
        const previous = state.board[this.cell];
        if (previous === card) return;
        if (card) takeCard(state, card);
        if (previous) state.discard.push(previous);
        state.board[this.cell] = card;
        break;
      }
      case 'dev-position':
        if (state.players.some(p => p !== player && p.hp > 0 && p.pos === this.cell)) throw Error('Cell is occupied.');
        player.pos = this.cell;
        app.resetSelection();
        break;
      case 'dev-hp': {
        const hp = numberInRange(field('hp'), 10);
        if (hp && state.players.some(p => p !== player && p.hp && p.pos === player.pos)) throw Error('Move this player to a free cell first.');
        player.hp = hp;
        break;
      }
      case 'dev-add':
        takeCard(state, field('held'));
        player.held.push(field('held'));
        break;
      case 'dev-clear':
        state.discard.push(...player.held);
        player.held = [];
        break;
      case 'dev-queue': {
        const values = field('dice').trim().split(/[\s,]+/).filter(Boolean);
        if (values.length > 200 || values.some(value => !/^[1-6]$/.test(value))) throw Error('Enter up to 200 rolls between 1 and 6.');
        state.dice = values.map(Number);
        break;
      }
    }
    app.persist();
    app.render();
  }

  async change(event, app) {
    const input = event.target;
    if (input.id === 'dev-cell') {
      this.cell = numberInRange(input.value, BOARD_SIZE - 1);
      input.value = this.cell;
    }
    if (input.id === 'dev-player') {
      this.player = Number(input.value);
      app.render();
    }
    if (input.id === 'dev-import' && input.files[0]) {
      const file = input.files[0];
      const sourceGame = app.game;
      try {
        if (file.size > 250_000) throw Error('File is too large for a local save.');
        const game = decodeSave(JSON.parse(await file.text()));
        if (app.game === sourceGame) {
          app.load(game);
          app.persist();
        }
      } catch (error) {
        if (app.game === sourceGame) app.notice(`Invalid state. ${error.message}`);
      }
    }
  }
}
