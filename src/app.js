import {distance} from './engine.js';
import {escape} from './components.js';
import {animateRound} from './effects.js';
import {coordinates} from './game-log.js';
import {localView, nextActor, playLocal, startLocal} from './local-game.js';
import {resumeLocal, saveLocal} from './storage.js';

const TEST_BUILD = import.meta.env?.MODE !== 'production';

class BombastApp extends HTMLElement {
  game = null;
  selected = null;
  handoff = false;
  message = '';
  developer = null;
  generation = 0;

  connectedCallback() {
    this.innerHTML = '<div class="screen"></div><div class="sr-only" role="status" aria-atomic="true"></div>';
    this.screen = this.querySelector('.screen');
    this.live = this.querySelector('[role="status"]');
    this.home();
    this.addEventListener('click', event => this.clicked(event));
    this.addEventListener('change', event => this.developer?.change(event, this));
    if (TEST_BUILD) {
      import('./dev-tools.js').then(({DeveloperTools}) => {
        this.developer = new DeveloperTools();
        if (this.game) this.render();
      }).catch(() => {});
    }
  }

  home() {
    this.generation++;
    this.game = null;
    this.handoff = false;
    this.screen.innerHTML = `<main class="home">
      <div class="brand"><h1>BOMBAST<span>!</span></h1><p>Strategize, attack, and survive!</p></div>
      <div class="menu">
        <label>Mode <select id="mode"><option value="solo">Single player</option><option value="pass">Pass &amp; play</option></select></label>
        <label>Total players <select id="count"><option>2</option><option>3</option><option selected>4</option></select></label>
        <button class="primary" data-action="start">Start game</button>
        <button data-action="resume">Resume last game</button>
        <p class="home-notice"></p>
      </div>
    </main>`;
  }

  get viewer() {
    return this.game.mode === 'solo' ? 0 : nextActor(this.game);
  }

  get editing() {
    return this.game.mode === 'solo' && this.developer?.open;
  }

  load(game, message = '') {
    this.generation++;
    this.game = game;
    this.handoff = game.mode === 'pass' && game.state.stage !== 'ended';
    this.developer?.reset();
    this.message = message;
    this.resetSelection();
    this.render();
  }

  resetSelection() {
    const view = localView(this.game, this.viewer);
    const position = view.players[this.viewer]?.pos;
    this.selected = view.stage === 'planning' && view.legal.includes(position) ? position : null;
  }

  notice(message) {
    this.message = message;
    this.render();
  }

  persist() {
    const savedGame = this.game;
    return saveLocal(savedGame).then(() => true, () => {
      if (savedGame === this.game) this.notice('This browser could not save the game.');
      return false;
    });
  }

  history(open = false) {
    const entries = this.game.log.slice(-22);
    if (!entries.length) return '';
    return `<details class="round-log" ${open ? 'open' : ''}>
      <summary>Round history</summary>
      <ol reversed>${[...entries].reverse().map(entry =>
        `<li><span>Round ${entry.round}</span> ${escape(entry.text)}</li>`).join('')}</ol>
    </details>`;
  }

  instruction(view) {
    const target = view.players[view.choice?.target]?.name ?? '';
    if (view.choice?.type === 'portal') return 'Select an available portal.';
    if (view.choice?.type === 'displace') return `Select a free neighboring cell for ${target}.`;
    if (view.choice?.type === 'control') return `Select a neighboring card for ${target}.`;
    if (view.stage === 'ended') {
      if (this.game.mode === 'solo' && view.winner === 0) return 'You won!';
      return view.winner === null ? 'The game ended in a draw.' : `${view.players[view.winner].name} wins!`;
    }
    if (this.game.mode === 'solo' && !view.players[0].hp) return 'You were eliminated. You can watch the remaining players.';
    return 'Select a destination, then commit.';
  }

  render() {
    if (!this.game) return;
    const view = localView(this.game, this.viewer);
    const focused = document.activeElement;
    const focusSelector = this.contains(focused) && (
      focused.id && `#${focused.id}` ||
      focused.dataset.cell !== undefined && `[data-cell="${focused.dataset.cell}"]` ||
      focused.dataset.action && `[data-action="${focused.dataset.action}"]`
    );
    const logOpen = this.querySelector('.round-log')?.open;
    const homeButton = '<button data-action="home" aria-label="Home">‹</button>';
    if (this.handoff) {
      const name = view.players[this.viewer]?.name;
      this.screen.innerHTML = `<main class="home handoff">${homeButton}
        <div class="menu"><h1>Pass to ${escape(name)}</h1>
          <p>Hand over the device before continuing.</p>
          <button class="primary" data-action="ready">Ready</button>
        </div>${this.history(logOpen)}</main>`;
      this.focusAfter(focusSelector, '[data-action="ready"]');
      return;
    }

    const watching = this.game.mode === 'solo' && !view.players[0].hp;
    const ended = view.stage === 'ended';
    const stage = ended ? 'Game over' : view.stage === 'planning' ? 'Planning' : 'Resolving';
    const phase = this.editing && this.developer.previewPhase !== null
      ? this.developer.previewPhase : view.choice?.type === 'portal' ? 1 : view.phase;
    const instruction = this.instruction(view);
    const status = this.message || instruction;
    let label = 'Commit move';
    if (view.choice) label = 'Confirm choice';
    if (watching) label = 'Watch next round';
    if (ended) label = 'Rematch';
    this.screen.innerHTML = `<main class="game">
      <header>${homeButton}<strong>BOMBAST!</strong>${this.game.mode === 'solo' && this.developer
        ? `<button data-action="dev" aria-pressed="${Boolean(this.editing)}">DEV</button>` : '<span></span>'}</header>
      <div class="round"><b>Round ${view.round}</b><span>${stage}</span></div>
      <bombast-phase-indicator></bombast-phase-indicator>
      <div class="panels top"></div>
      <div class="board-wrap"><bombast-board></bombast-board><div class="fx" aria-hidden="true"></div></div>
      <div class="panels bottom"></div>
      <div class="status">${escape(status)}${view.choice && status !== instruction ? ' '+escape(instruction) : ''}</div>
      <div class="actions"><button class="primary" data-action="${ended ? 'rematch' : 'play'}"
        ${ended || watching || view.legal.includes(this.selected) ? '' : 'disabled'}>${label}</button>
        <button data-action="save">Save</button></div>
      ${this.history(logOpen)}${this.editing ? this.developer.markup(this.game) : ''}
    </main>`;
    this.screen.querySelector('bombast-phase-indicator').draw(phase);
    this.screen.querySelector('bombast-board').draw(view, this.selected, this.viewer, this.editing);
    for (const id of [0,2,3,1]) {
      const player = view.players[id];
      if (!player) continue;
      const panel = document.createElement('bombast-player-panel');
      panel.style.gridColumn = id === 0 || id === 3 ? '1' : '2';
      this.screen.querySelector(id === 0 || id === 2 ? '.top' : '.bottom').append(panel);
      panel.draw(player, view.stage === 'planning' && view.ready[id], id === this.viewer && !ended, ended && view.winner === id);
    }
    const announcement = view.choice && status !== instruction ? `${status} ${instruction}` : status;
    if (this.live.textContent !== announcement) this.live.textContent = announcement;
    this.focusAfter(focusSelector, null);
  }

  focusAfter(previous, fallback) {
    const aim = previous && this.screen.querySelector(previous);
    if (aim && !aim.disabled) aim.focus({preventScroll:true});
    else if (fallback) this.screen.querySelector(fallback)?.focus({preventScroll:true});
  }

  async clicked(event) {
    const cell = event.target.closest('[data-cell]');
    if (cell && this.game && !this.handoff) {
      const candidate = Number(cell.dataset.cell);
      const view = localView(this.game, this.viewer);
      if (this.editing) this.developer.cell = candidate;
      if (view.legal.includes(candidate)) {
        this.selected = candidate;
        const player = view.players[this.viewer];
        const extended = !view.choice && distance(player.pos, candidate) > 1;
        const card = view.board[candidate];
        this.message = `Selected ${coordinates(candidate)}.${extended ? ' This move uses Long Jump.' : ''}`;
        if (card === 'mine' && !view.choice) this.message += ' Mine. Lose 1 HP.';
      }
      this.render();
      return;
    }
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'home') {
      this.home();
      this.screen.querySelector('[data-action="start"]').focus();
      return;
    }
    if (action === 'start') {
      this.load(startLocal({count:Number(this.querySelector('#count').value), mode:this.querySelector('#mode').value}));
      return;
    }
    if (action === 'resume') {
      const generation = ++this.generation;
      try {
        const game = await resumeLocal();
        if (this.generation !== generation) return;
        if (game) this.load(game, 'Game restored.');
        else this.querySelector('.home-notice').textContent = 'There is no saved game.';
      } catch {
        if (this.generation === generation) this.querySelector('.home-notice').textContent = 'The saved game could not be restored.';
      }
      return;
    }
    if (!this.game) return;
    if (action === 'ready') {
      this.handoff = false;
      this.message = '';
      this.render();
      this.screen.querySelector('[data-cell]:not(:disabled)')?.focus({preventScroll:true});
    } else if (action === 'save') {
      const saving = this.game;
      if (await this.persist() && saving === this.game) this.notice('Game saved.');
    } else if (action === 'dev' && this.developer) {
      this.developer.open = !this.developer.open;
      this.render();
    } else if (action.startsWith('dev-') && this.editing) {
      try { this.developer.action(action, this); }
      catch (error) { this.notice(error.message); }
    } else if (action === 'rematch') {
      this.load(startLocal({count:this.game.state.players.length, mode:this.game.mode}));
    } else if (action === 'play') {
      this.play();
    }
  }

  play() {
    try {
      const previousActor = this.viewer;
      const previousPlayers = this.game.state.players;
      const previousRound = this.game.state.round;
      const {game, events} = playLocal(this.game, this.selected);
      this.game = game;
      this.handoff = game.mode === 'pass' && game.state.stage !== 'ended' &&
        (this.viewer !== previousActor || game.state.round !== previousRound);
      if (this.developer) this.developer.previewPhase = null;
      const choice = game.state.choice;
      const loss = events.filter(event => event.type === 'damage' && event.player === 0).reduce((sum, event) => sum + event.amount, 0);
      this.message = game.state.stage === 'ended' || choice ? '' :
        game.state.round !== previousRound ? (loss && game.mode === 'solo' ? `Round resolved. You lost ${loss} HP.` : 'Round resolved.') : '';
      this.resetSelection();
      this.render();
      this.persist();
      if (!this.handoff) animateRound(this.querySelector('.board-wrap'), previousPlayers, game.state.players, events);
      const missile = events.findLast(event => event.type === 'damage' && event.card === 'missile');
      if (missile && !this.handoff && !choice) {
        this.animateMissile(game.state.players[missile.attacker].pos, game.state.players[missile.player].pos);
      }
    } catch (error) {
      this.notice(error.message);
    }
  }

  previewMissile(from, to) {
    this.notice('Missile effect preview.');
    this.animateMissile(from, to);
  }

  animateMissile(from, to) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const overlay = this.querySelector('.fx');
    const bounds = overlay.getBoundingClientRect();
    const cells = this.querySelectorAll('.tile');
    const center = cell => {
      const rect = cells[cell].getBoundingClientRect();
      return [rect.x + rect.width / 2 - bounds.x, rect.y + rect.height / 2 - bounds.y];
    };
    const [x, y] = center(from);
    const [tx, ty] = center(to);
    const projectile = document.createElement('span');
    projectile.className = 'projectile';
    overlay.append(projectile);
    projectile.animate([
      {transform:`translate(${x}px,${y}px)`}, {transform:`translate(${tx}px,${ty}px)`},
    ], {duration:330, fill:'forwards'}).finished.then(() => {
      projectile.remove();
      if (!overlay.isConnected) return;
      const burst = document.createElement('span');
      burst.className = 'burst';
      burst.style.left = tx+'px';
      burst.style.top = ty+'px';
      overlay.append(burst);
      return burst.animate([
        {transform:'translate(-50%,-50%) scale(.1)', opacity:1}, {transform:'translate(-50%,-50%) scale(2.5)', opacity:0},
      ], {duration:240}).finished.then(() => burst.remove());
    }).catch(() => {});
  }
}

customElements.define('bombast-app', BombastApp);
