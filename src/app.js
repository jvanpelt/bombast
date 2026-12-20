import {distance} from './engine.js';
import {BOT_LEVELS, DEFAULT_BOT_LEVEL} from './bots.js';
import {version} from '../package.json';
import {actionBanner, cardKey, escape, screenDialog} from './components.js';
import {animateBeat, captureMotionOrigins} from './effects.js';
import {buildPlayback} from './playback.js';
import {coordinates, describeEvent} from './game-log.js';
import {localView, nextActor, playLocal, startLocal} from './local-game.js';
import {formatInviteEntry, inviteInput} from './multiplayer-client.js';
import {
  GAME_SPEEDS, MAX_PLAYER_NAME_LENGTH, loadBotLevel, loadGameSpeed, loadPlayerName, saveBotLevel, saveGameSpeed, savePlayerName,
} from './preferences.js';
import {resumeLocal, saveLocal} from './storage.js';
import {narrateTutorial, playTutorial, startTutorial, TUTORIAL_DESTINATION} from './tutorial.js';

const TEST_BUILD = import.meta.env?.MODE !== 'production';
const DEVELOPMENT = import.meta.env.DEV;
const FIREBASE_MULTIPLAYER = !!import.meta.env.VITE_BOMBAST_FIREBASE_CONFIG;
const MULTIPLAYER = DEVELOPMENT || FIREBASE_MULTIPLAYER;
const NEXT_ROUND_MESSAGE = 'Next round! Select your move.';
const brandMark = `<svg viewBox="20 18 132 125" role="img" aria-label="Bombast!" focusable="false">
  <use href="${import.meta.env.BASE_URL}icons/bombast.svg#bombast-mark"></use>
</svg>`;
const menuButton = (disabled = false) => `<button data-action="menu" aria-haspopup="dialog" aria-controls="game-menu"
  ${disabled ? 'disabled' : ''}>Menu</button>`;
const setupModes = {
  multi: ['Multiplayer', '<g opacity=".6"><circle cx="6" cy="9" r="3.6"/><circle cx="26" cy="9" r="3.6"/><path d="M0 23v-3a6 6 0 1 1 12 0v3Zm20 0v-3a6 6 0 1 1 12 0v3Z"/></g><circle cx="16" cy="8" r="4.5"/><path d="M8 26v-4a8 8 0 0 1 16 0v4Z"/>'],
  solo: ['Vs Computer', '<circle cx="16" cy="9" r="5"/><path d="M7 25v-2a9 9 0 0 1 18 0v2Z"/>'],
  pass: ['Pass &amp; Play', '<circle cx="6" cy="10" r="3"/><circle cx="26" cy="10" r="3"/><path d="M1 23v-2.5a5 5 0 0 1 10 0V23Zm20 0v-2.5a5 5 0 0 1 10 0V23Z"/><rect x="12" y="6" width="8" height="16" rx="1.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M15 19h2" stroke="currentColor" stroke-linecap="round"/>'],
};

class BombastApp extends HTMLElement {
  game = null;
  tutorial = false;
  selected = null;
  handoff = false;
  message = '';
  developer = null;
  generation = 0;
  playback = null;
  multiplayer = null;
  match = null;
  matchUpdates = [];
  matchLog = [];
  multiplayerLog = [];
  playbackAck = null;
  playbackAckTimer = null;
  connectionMessage = '';
  startingLobby = false;
  lobbyPresence = null;
  lobbyMessage = '';
  sending = false;
  acceptedRevision = 0;
  onInviteChange = () => {
    if (this.inviteCode !== null) this.home();
  };
  onVisibilityChange = () => {
    if (this.match) this.recordMultiplayer(document.hidden ? 'page-hidden' : 'page-visible');
    if (!document.hidden && !this.playback) void this.acknowledgePlayback();
    if (!this.match || !this.playback) return;
    if (document.hidden) {
      clearTimeout(this.playback.timer);
      this.playback.timer = null;
    } else if (this.playback.timer === null) {
      this.presentFrame();
    }
  };

  connectedCallback() {
    this.gameSpeed = loadGameSpeed();
    this.botLevel = loadBotLevel();
    this.playerName = loadPlayerName();
    this.innerHTML = `<div class="screen"></div><div class="sr-only" role="status" aria-atomic="true"></div>
      ${screenDialog('game-menu', 'Menu', `
          <div class="game-save">
            <button type="button" data-action="save">Save current game</button>
            <p class="menu-feedback" role="status"></p>
          </div>
          <section class="game-preferences" aria-labelledby="game-preferences-title">
            <h2 id="game-preferences-title">Preferences</h2>
            <form class="name-control">
              <label for="menu-player-name">Player name</label>
              <div class="name-fields">
                <input id="menu-player-name" type="text" autocomplete="nickname" maxlength="${MAX_PLAYER_NAME_LENGTH}">
                <button type="submit">Set name</button>
              </div>
              <p class="menu-feedback" role="status"></p>
            </form>
            <fieldset class="speed-control">
              <legend>Game speed</legend>
              <div class="speed-options">${Object.keys(GAME_SPEEDS).map(speed => `<label>
                <input class="sr-only" type="radio" name="game-speed" value="${speed}" ${speed === this.gameSpeed ? 'checked' : ''}>
                <span>${speed[0].toUpperCase() + speed.slice(1)}</span>
              </label>`).join('')}</div>
            </fieldset>
            <p class="menu-feedback speed-feedback" role="status"></p>
          </section>
          <div class="menu-actions">
            <button data-action="card-key" aria-haspopup="dialog" aria-controls="card-key">Card key</button>
            <button data-action="copy-multiplayer-log" hidden>Copy multiplayer diagnostics</button>
            <button data-action="home">Home</button>
            ${TEST_BUILD ? '<button data-action="dev" aria-haspopup="dialog" aria-controls="game-developer" hidden>Developer mode</button>' : ''}
          </div>
          <p class="menu-feedback multiplayer-feedback" role="status" hidden></p>
          <textarea class="multiplayer-log" aria-label="Multiplayer diagnostics" readonly hidden></textarea>
          <div class="menu-history"></div>`)}
      ${screenDialog('card-key', 'Card key', cardKey(), 'Back to menu')}`;
    this.screen = this.querySelector('.screen');
    this.live = this.querySelector('[role="status"]');
    this.gameMenu = this.querySelector('#game-menu');
    this.cardKeyDialog = this.querySelector('#card-key');
    this.saveFeedback = this.gameMenu.querySelector('.game-save .menu-feedback');
    this.speedFeedback = this.gameMenu.querySelector('.speed-feedback');
    this.nameForm = this.gameMenu.querySelector('.name-control');
    this.nameInput = this.nameForm.querySelector('input');
    this.nameSubmit = this.nameForm.querySelector('button[type="submit"]');
    this.nameFeedback = this.nameForm.querySelector('.menu-feedback');
    this.menuHistory = this.gameMenu.querySelector('.menu-history');
    this.gameMenu.addEventListener('close', () => this.focusAfter(null, '[data-action="menu"]'));
    this.nameForm.addEventListener('submit', event => {
      event.preventDefault();
      void this.setPlayerName();
    });
    this.home();
    window.addEventListener('hashchange', this.onInviteChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.addEventListener('click', event => this.clicked(event));
    this.screen.addEventListener('input', event => {
      const input = event.target;
      if (input.id !== 'join-code' || event.isComposing) return;
      const {value, caret} = formatInviteEntry(input.value, input.selectionStart);
      if (input.value === value) return;
      input.value = value;
      input.setSelectionRange(caret, caret);
    });
    this.screen.addEventListener('submit', event => {
      if (event.target.id !== 'join-game') return;
      event.preventDefault();
      const form = event.target;
      const code = inviteInput(form.querySelector('#join-code').value);
      const button = event.submitter ?? form.querySelector('button[type="submit"]');
      if (button.value === 'spectate') void this.connectMultiplayer('spectate', {code}, button);
      else void this.connectMultiplayer('join', {code, name: form.querySelector('#join-name').value}, button);
    });
    this.addEventListener('change', event => {
      if (event.target.name === 'setup-mode' || event.target.name === 'setup-count') {
        this.updateHomeSetup();
      } else if (event.target.name === 'bot-level') {
        this.botLevel = event.target.value;
        const notice = this.screen.querySelector('.home-notice');
        notice.textContent = '';
        try { saveBotLevel(this.botLevel); }
        catch { notice.textContent = 'This browser could not remember your computer player difficulty.'; }
      } else if (event.target.name === 'game-speed') {
        this.gameSpeed = event.target.value;
        this.speedFeedback.textContent = '';
        try { saveGameSpeed(this.gameSpeed); }
        catch { this.speedFeedback.textContent = 'This browser could not remember your game speed.'; }
      } else {
        this.developer?.change(event, this);
      }
    });
    if (TEST_BUILD) {
      import('./dev-tools.js').then(({DeveloperTools}) => {
        this.insertAdjacentHTML('beforeend', screenDialog('game-developer', 'Developer tools', '<div class="dev-content"></div>'));
        this.devDialog = this.querySelector('#game-developer');
        this.devDialog.addEventListener('close', () => this.focusAfter(null, '[data-action="menu"]'));
        this.developer = new DeveloperTools(this.devDialog.querySelector('.dev-content'));
        if (this.gameMenu.open && this.game?.mode === 'solo' && !this.tutorial) {
          this.gameMenu.querySelector('[data-action="dev"]').hidden = false;
        }
      }).catch(() => {});
    }
  }

  disconnectedCallback() {
    window.removeEventListener('hashchange', this.onInviteChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.stopPlayback();
    this.stopMultiplayer();
  }

  home(join = false) {
    this.stopPlayback();
    this.stopMultiplayer();
    this.cardKeyDialog.close();
    this.gameMenu.close();
    this.devDialog?.close();
    this.generation++;
    this.game = null;
    this.tutorial = false;
    this.handoff = false;
    if (MULTIPLAYER && (join || this.inviteCode !== null)) {
      this.screen.innerHTML = `<main class="home"><form class="menu" id="join-game">
        <h2>Join multiplayer game</h2>
        <label for="join-code">Invite code</label>
        <input id="join-code" type="text" required autocomplete="off" autocapitalize="characters" spellcheck="false"
          value="${escape(this.inviteCode ?? '')}">
        <label for="join-name">Player name</label>
        <input id="join-name" type="text" autocomplete="nickname" maxlength="${MAX_PLAYER_NAME_LENGTH}"
          value="${escape(this.playerName)}">
        <button class="primary" type="submit">Join game</button>
        <button type="submit" value="spectate">Join as spectator</button>
        <button type="button" data-action="home">Home</button>
        <p class="home-notice" role="status"></p>
      </form></main>`;
      return;
    }
    const modes = Object.entries(setupModes).filter(([mode]) => MULTIPLAYER || mode !== 'multi');
    const defaultMode = MULTIPLAYER ? 'multi' : 'solo';
    this.screen.innerHTML = `<main class="home home-setup-page">
      <div class="brand">
        <h1>${brandMark}</h1>
      </div>
      <div class="menu home-setup">
        <fieldset>
          <legend>Mode</legend>
          <div class="setup-choices setup-modes">${modes.map(([mode, [label, art]]) => `<label>
            <input class="sr-only" type="radio" name="setup-mode" value="${mode}" ${mode === defaultMode ? 'checked' : ''}>
            <span><svg viewBox="0 0 32 30" aria-hidden="true" fill="currentColor">${art}</svg>${label}</span>
          </label>`).join('')}</div>
        </fieldset>
        <fieldset class="setup-count">
          <legend>Total players</legend>
          <div class="setup-choices">${[2, 3, 4].map(count => `<label>
            <input class="sr-only" type="radio" name="setup-count" value="${count}" ${count === 4 ? 'checked' : ''}>
            <span>${count}</span>
          </label>`).join('')}</div>
        </fieldset>
        <fieldset class="setup-difficulty">
          <legend>Computer player difficulty</legend>
          <div class="setup-choices">${Object.entries({...BOT_LEVELS, mixed: 'Mixed'}).map(([level, label]) => `<label>
            <input class="sr-only" type="radio" name="bot-level" value="${level}" ${level === this.botLevel ? 'checked' : ''}>
            <span>${label}</span>
          </label>`).join('')}</div>
        </fieldset>
        <button class="primary" data-action="start">Start game</button>
        <div class="home-secondary-actions">
          ${MULTIPLAYER ? '<button data-action="open-join">Join multiplayer game</button>' : ''}
          <button data-action="resume">Resume last game</button>
          <button data-action="tutorial">How to play</button>
        </div>
        <p class="home-notice" role="status"></p>
      </div>
    </main>`;
    this.updateHomeSetup();
  }

  updateHomeSetup() {
    const setup = this.screen.querySelector('.home-setup');
    const mode = setup.querySelector('[name="setup-mode"]:checked').value;
    const multiplayer = mode === 'multi';
    const solo = mode === 'solo';
    const count = setup.querySelector('.setup-count');
    count.hidden = count.disabled = multiplayer;
    count.querySelector('legend').textContent = solo ? 'Computer players' : 'Total players';
    for (const input of count.querySelectorAll('input')) {
      input.nextElementSibling.textContent = Number(input.value) - (solo ? 1 : 0);
    }
    const singleOpponent = count.querySelector(':checked').value === '2';
    const difficulty = setup.querySelector('.setup-difficulty');
    difficulty.hidden = difficulty.disabled = !solo;
    difficulty.querySelector('[value="mixed"]').disabled = singleOpponent;
    const level = singleOpponent && this.botLevel === 'mixed' ? DEFAULT_BOT_LEVEL : this.botLevel;
    difficulty.querySelector(`[value="${level}"]`).checked = true;
    setup.querySelector('[data-action="start"]').textContent = multiplayer ? 'Create lobby' : 'Start game';
  }

  get viewer() {
    if (this.match) return this.match.seat;
    return this.game.mode === 'solo' ? 0 : nextActor(this.game);
  }

  get spectating() { return this.match?.seat === null; }

  get inviteCode() {
    return MULTIPLAYER ? new URLSearchParams(location.hash.slice(1)).get('join') : null;
  }

  clearInvite() {
    if (this.inviteCode !== null) history.replaceState(history.state, '', `${location.pathname}${location.search}`);
  }

  currentView() {
    const view = this.match ? this.match.view : localView(this.game, this.viewer);
    if (!this.tutorial) return view;
    return view.round === 1 ? {...view, tutorialDestination: TUTORIAL_DESTINATION} : {...view, legal: []};
  }

  get timeScale() {
    return this.tutorial ? 1 : GAME_SPEEDS[this.gameSpeed];
  }

  load(game, message = '', {tutorial = false} = {}) {
    this.stopPlayback();
    this.stopMultiplayer();
    this.cardKeyDialog.close();
    this.gameMenu.close();
    this.devDialog?.close();
    this.menuHistory.replaceChildren();
    this.generation++;
    this.game = game;
    this.tutorial = tutorial;
    this.handoff = game.mode === 'pass' && game.state.stage !== 'ended';
    this.developer?.reset();
    this.message = message;
    this.resetSelection();
    this.render();
  }

  resetSelection() {
    if (this.tutorial) {
      this.selected = null;
      return;
    }
    const view = this.currentView();
    const position = view.players[this.viewer]?.pos;
    this.selected = view.stage === 'planning' && view.legal.includes(position) ? position : null;
  }

  notice(message) {
    this.message = message;
    this.render();
  }

  async setPlayerName() {
    if (!this.gameMenu.open || this.nameSubmit.disabled) return;
    const player = this.match ? this.match.view?.players[this.viewer] : this.game?.state.players[this.viewer];
    if (!player || this.tutorial) return;
    const name = this.nameInput.value.trim();
    if (name.length > MAX_PLAYER_NAME_LENGTH) {
      this.nameFeedback.textContent = `Use ${MAX_PLAYER_NAME_LENGTH} characters or fewer.`;
      return;
    }
    if (this.match) {
      const connection = this.multiplayer;
      if (!connection?.rename) return;
      this.nameSubmit.disabled = true;
      this.nameFeedback.textContent = 'Updating name…';
      try {
        const updated = await connection.rename(name);
        if (this.multiplayer !== connection) return;
        this.nameInput.value = updated;
        this.nameFeedback.textContent = 'Name updated.';
        this.rememberPlayerName(name, 'Name updated for this match. This browser could not remember it for future games.');
      } catch (error) {
        if (this.multiplayer === connection) this.nameFeedback.textContent = error.message;
      } finally {
        if (this.multiplayer === connection) this.nameSubmit.disabled = false;
      }
      return;
    }
    const solo = this.game.mode === 'solo';
    player.name = name || (solo ? 'You' : `Player ${player.id + 1}`);
    this.nameInput.value = player.name;
    this.nameFeedback.textContent = 'Name updated.';
    if (solo) this.rememberPlayerName(name, 'Name updated for this session.');
    this.render();
  }

  rememberPlayerName(name, fallback) {
    this.playerName = name;
    try { savePlayerName(name); }
    catch { this.nameFeedback.textContent = fallback; }
  }

  persist() {
    const savedGame = this.game;
    return saveLocal(savedGame).then(() => true, () => {
      if (savedGame === this.game) {
        this.message = 'This browser could not save the game.';
        if (!this.playback) this.render();
      }
      return false;
    });
  }

  history(open = false) {
    const entries = (this.match ? this.matchLog : this.game.log).slice(-22);
    if (!entries.length) return '';
    return `<details class="round-log" ${open ? 'open' : ''}>
      <summary>Round history</summary>
      <ol reversed>${[...entries].reverse().map(entry =>
        `<li><span>Round ${entry.round}</span> ${escape(entry.text)}</li>`).join('')}</ol>
    </details>`;
  }

  instruction(view) {
    if (this.tutorial) {
      if (view.round > 1) return 'Red took damage from Blue’s bomb, and Green’s was protected by the shield. To learn more, check the Card Key in the Menu.';
      if (this.selected === TUTORIAL_DESTINATION) return 'Commit your move, then everyone’s moves reveal together.';
      return 'Last player standing wins. Move your player one card in any direction, or stay put. For this tutorial choose the Bomb.';
    }
    if (this.match?.playback) {
      const pending = this.match.playback.pending;
      if (pending.includes(this.viewer)) return 'Syncing round results…';
      return `Waiting for ${pending.map(seat => this.match.players[seat]).join(', ')} to finish watching the round.`;
    }
    if (view.choice) {
      const {player, target, type} = view.choice;
      const choosing = player === this.viewer;
      const chooser = view.players[player].name;
      if (type === 'portal') {
        return choosing ? 'Choose your Portal exit.' : `${chooser} is choosing a Portal exit.`;
      }
      const mover = target === this.viewer ? 'you' : view.players[target].name;
      if (type === 'control') {
        return choosing ? `Move ${mover}.`
          : `${chooser} is choosing where to move ${mover} with Mind Control.`;
      }
      return choosing ? `Collision. Choose a free neighboring space for ${mover}.`
        : `${chooser} is choosing where to place ${mover} after the collision.`;
    }
    if (view.stage === 'ended') {
      if (!this.spectating && (this.match || this.game?.mode === 'solo') && view.winner === this.viewer) return 'You won!';
      return view.winner === null ? 'The game ended in a draw.' : `${view.players[view.winner].name} wins!`;
    }
    if (this.spectating) return 'Waiting for players to commit.';
    if ((this.match || this.game?.mode === 'solo') && !view.players[this.viewer]?.hp) {
      return 'You were eliminated. You can watch the remaining players.';
    }
    if (this.match && view.ready[this.viewer]) return 'Move committed. Waiting for the other players.';
    return 'Select a destination, then commit.';
  }

  render() {
    if (this.match?.status === 'waiting') {
      this.renderWaiting();
      return;
    }
    if (!this.game && !this.match) return;
    const frame = this.playback?.frames[this.playback.index];
    const view = frame?.view ?? this.currentView();
    const viewer = frame ? null : this.viewer;
    const committedCell = view.stage === 'planning' ? this.match?.ownCommit : null;
    const selected = frame ? null : committedCell ?? this.selected;
    const focused = document.activeElement;
    const focusSelector = this.contains(focused) && (
      focused.id && `#${focused.id}` ||
      focused.dataset.cell !== undefined && `[data-cell="${focused.dataset.cell}"]` ||
      focused.dataset.action && `[data-action="${focused.dataset.action}"]`
    );
    if (this.handoff && !frame) {
      const name = view.players[viewer]?.name;
      this.live.textContent = `Pass to ${name}.`;
      this.screen.innerHTML = `<main class="home handoff">
        <div class="menu"><h1>Pass to ${escape(name)}</h1>
          <p>Hand over the device before continuing.</p>
          <div class="actions"><button class="primary" data-action="ready">Ready</button>${menuButton()}</div>
        </div></main>`;
      this.focusAfter(focusSelector, '[data-action="ready"]');
      return;
    }

    const watching = this.game?.mode === 'solo' && !view.players[0].hp;
    const ended = view.stage === 'ended';
    const tutorialDone = this.tutorial && view.round > 1;
    const acting = frame?.actor ?? view.choice?.player;
    const instruction = this.instruction(view);
    const syncingAction = this.match && this.acceptedRevision > this.match.revision;
    const status = this.connectionMessage || (syncingAction ? 'Action received. Syncing…' : this.message || instruction);
    const statusMessage = view.choice && status !== instruction ? `${status} ${instruction}` : status;
    const singleLineChoice = status === instruction && view.choice?.player === this.viewer &&
      (view.choice.type === 'portal' || view.choice.type === 'control');
    let label = 'Commit move';
    if (view.choice) label = 'Confirm choice';
    if (watching) label = 'Watch next round';
    if (this.match && !view.legal.length && !ended) label = 'Waiting…';
    if (syncingAction) label = 'Waiting…';
    if (this.sending) label = 'Sending…';
    if (ended) label = 'Rematch';
    if (tutorialDone) label = 'Finish tutorial';
    if (frame) label = 'Resolving round…';
    const action = tutorialDone ? 'home' : ended ? 'rematch' : 'play';
    const destinationReady = view.legal.includes(this.selected) && (!this.tutorial || this.selected === TUTORIAL_DESTINATION);
    const canAct = !frame && (tutorialDone || ended || (!this.sending && !syncingAction && !this.connectionMessage &&
      (watching || destinationReady)));
    this.screen.innerHTML = `<main class="game${this.tutorial ? ' is-tutorial' : ''}" style="--time-scale:${this.timeScale}">
      <div class="game-brand" aria-hidden="true">${brandMark}</div>
      <bombast-phase-indicator></bombast-phase-indicator>
      <div class="panels top"></div>
      ${actionBanner(frame, statusMessage, this.tutorial || statusMessage === NEXT_ROUND_MESSAGE, view, singleLineChoice)}
      <div class="board-wrap"><bombast-board></bombast-board><div class="fx" aria-hidden="true"></div></div>
      <div class="panels bottom"></div>
      <div class="actions">${this.spectating ? '' : `<button class="primary" data-action="${action}" ${canAct ? '' : 'disabled'}>${label}</button>`}
        ${menuButton(Boolean(frame))}</div>
    </main>`;
    this.screen.querySelector('bombast-phase-indicator').draw(view.phase);
    this.screen.querySelector('bombast-board').draw(view, selected, viewer, false, frame);
    for (const id of [0,2,3,1]) {
      const player = view.players[id];
      if (!player) continue;
      const panel = document.createElement('bombast-player-panel');
      panel.dataset.seat = id;
      this.screen.querySelector(id === 0 || id === 2 ? '.top' : '.bottom').append(panel);
      panel.draw(player, view.stage === 'planning' && view.ready[id], !frame && id === viewer && !ended,
        ended && view.winner === id, id === acting);
    }
    this.renderMatchPresence();
    const announcement = frame
      ? frame.spoken ?? [frame.title, frame.detail].filter(Boolean).join('. ')
      : statusMessage;
    if (this.live.textContent !== announcement) this.live.textContent = announcement;
    this.focusAfter(focusSelector, null);
  }

  focusAfter(previous, fallback) {
    const aim = previous && this.screen.querySelector(previous);
    if (aim && !aim.disabled) aim.focus({preventScroll:true});
    else if (fallback) this.screen.querySelector(fallback)?.focus({preventScroll:true});
  }

  async connectMultiplayer(action, data, button) {
    if (!MULTIPLAYER || button.disabled) return;
    const generation = ++this.generation;
    const notice = this.screen.querySelector('.home-notice');
    const buttons = button.form?.id === 'join-game' ? button.form.querySelectorAll('button[type="submit"]') : [button];
    for (const control of buttons) control.disabled = true;
    if (notice) notice.textContent = 'Connecting…';
    else button.textContent = 'Opening rematch…';
    try {
      const openMatch = FIREBASE_MULTIPLAYER
        ? (await import('./multiplayer-firebase.js')).openFirebaseMatch
        : (await import('./multiplayer-preview.js')).openMultiplayerPreview;
      const connection = await openMatch(action, data);
      if (generation !== this.generation) {
        connection.close();
        return;
      }
      this.stopMultiplayer();
      this.multiplayer = connection;
      this.multiplayerLog = [];
      this.menuHistory.replaceChildren();
      this.clearInvite();
      connection.remember();
      this.connectionMessage = connection.catchingUp ? 'Catching up…' : 'Connecting to multiplayer…';
      this.recordMultiplayer('match-opened', {action, catchingUp: connection.catchingUp, visibility: document.visibilityState});
      this.updateMatch(connection.match);
      void connection.watch(match => {
        if (this.multiplayer === connection) this.updateMatch(match);
      }, (message, code) => {
        if (this.multiplayer !== connection || message === this.connectionMessage) return;
        this.connectionMessage = message;
        this.recordMultiplayer('feed-status', {status: code ?? (message ? 'connecting' : 'current')});
        if (!this.playback) this.render();
      }, seats => {
        if (this.multiplayer !== connection) return;
        this.lobbyPresence = seats && new Set(seats);
        if (this.match?.status === 'waiting') this.renderWaiting();
        else this.renderMatchPresence();
      });
    } catch (error) {
      if (generation === this.generation) {
        const message = error.message.replace(/\s*\[\d{3}\]$/, '');
        for (const control of buttons) control.disabled = false;
        if (notice) {
          notice.textContent = (action === 'join' || action === 'spectate') && ['Invite unavailable.', 'Not Found', ''].includes(message)
            ? 'Invite not found. Check the code or ask the host for a fresh invite.'
            : message;
        } else {
          this.message = message;
          this.render();
        }
      }
    }
  }

  stopMultiplayer() {
    clearTimeout(this.playbackAckTimer);
    this.playbackAckTimer = null;
    this.playbackAck = null;
    this.multiplayer?.close();
    this.multiplayer = null;
    if (this.nameSubmit) this.nameSubmit.disabled = false;
    this.match = null;
    this.matchUpdates = [];
    this.matchLog = [];
    this.connectionMessage = '';
    this.startingLobby = false;
    this.lobbyPresence = null;
    this.lobbyMessage = '';
    this.sending = false;
    this.acceptedRevision = 0;
  }

  renderWaiting() {
    const {players, count, openLobby, seat} = this.match;
    const {joinCode} = this.multiplayer;
    const focused = document.activeElement?.dataset.action;
    const hasGuest = players.some((_, index) => index > 0 && this.playerConnected(index) !== false);
    const canStart = hasGuest && !this.startingLobby;
    this.screen.innerHTML = `<main class="home"><div class="menu">
      <h2>Waiting for players</h2>
      <p role="status">${players.length} of ${count} players joined</p>
      <ul class="match-roster">${players.map((name, index) => `<li>${escape(name)}
        <span class="lobby-connection" data-seat="${index}" aria-live="polite"></span></li>`).join('')}</ul>
      ${joinCode ? `<label for="match-code">Invite code</label>
        <input id="match-code" readonly value="${escape(joinCode)}">
        <button data-action="copy-code">Copy invite code</button>` : ''}
      ${openLobby ? seat === 0 ? `<button class="primary" data-action="start-lobby" ${canStart ? '' : 'disabled'}>Start game</button>`
        : '<p>Waiting for the host to start the game.</p>' : ''}
      <button data-action="home">Home</button>
      <p class="home-notice" role="status">${escape(this.lobbyMessage || this.connectionMessage)}</p>
    </div></main>`;
    this.renderLobbyPresence();
    if (focused) this.focusAfter(`[data-action="${focused}"]`, null);
  }

  renderLobbyPresence() {
    for (const status of this.screen.querySelectorAll('.lobby-connection')) {
      const connected = this.playerConnected(Number(status.dataset.seat));
      const label = connected === undefined ? '' : connected ? 'Connected' : 'Reconnecting';
      if (status.textContent !== label) status.textContent = label;
    }
  }

  playerConnected(seat) {
    const id = this.match?.presenceIds?.[seat];
    return id === undefined ? undefined : this.lobbyPresence?.has(id);
  }

  renderMatchPresence() {
    for (const status of this.screen.querySelectorAll('bombast-player-panel .presence-state')) {
      const seat = Number(status.closest('bombast-player-panel').dataset.seat);
      const alive = this.match?.status === 'playing' && this.match.view.players[seat]?.hp;
      const label = alive && this.playerConnected(seat) === false ? 'Reconnecting' : status.dataset.state;
      if (status.textContent !== label) status.textContent = label;
      status.hidden = !label;
    }
  }

  async startMultiplayerLobby() {
    const connection = this.multiplayer;
    if (!connection?.start || this.match?.status !== 'waiting' || !this.match.openLobby ||
        this.match.seat !== 0 || this.match.players.length < 2 || this.startingLobby) return;
    this.startingLobby = true;
    this.lobbyMessage = 'Starting game…';
    this.renderWaiting();
    try {
      await connection.start();
    } catch (error) {
      if (this.multiplayer !== connection || this.match.status !== 'waiting') return;
      this.startingLobby = false;
      this.lobbyMessage = error.message;
      this.renderWaiting();
    }
  }

  updateMatch(match) {
    const latest = this.matchUpdates.at(-1) ?? this.match;
    if (latest && match.revision <= latest.revision) return;
    const {view} = match;
    this.recordMultiplayer('revision-received', {
      seat: match.seat === null ? null : match.seat + 1, revision: match.revision, round: view?.round, stage: view?.stage ?? match.status,
      choice: view?.choice?.type, choiceSeat: view?.choice ? view.choice.player + 1 : undefined,
      publishedAt: match.publishedAt,
      transport: match.transport,
      queuedRevisions: this.matchUpdates.length, playingRevision: this.playback ? this.match.revision : undefined,
      committed: view?.ready, waitingForPlayback: match.playback?.pending.map(seat => seat + 1),
    });
    this.matchUpdates.push(match);
    this.playMatchUpdates();
  }

  playMatchUpdates() {
    while (this.matchUpdates.length && !this.playback) {
      const previous = this.match;
      const next = this.matchUpdates.shift();
      this.match = next;
      this.message = '';
      if (next.view) {
        const before = previous?.view;
        if (before && (next.view.round > before.round || previous.playback && !next.playback) &&
            next.view.stage === 'planning' && next.view.legal.length) {
          this.message = NEXT_ROUND_MESSAGE;
        }
        const sameChoice = before?.stage === next.view.stage && before.round === next.view.round &&
          before.choice?.id === next.view.choice?.id;
        if (!sameChoice || !next.view.legal.includes(this.selected)) this.resetSelection();
        if (before && next.revision === previous.revision + 1) {
          const entries = next.events.flatMap(event => {
            const text = describeEvent(event, next.view.players);
            return text ? [{round: before.round, text}] : [];
          });
          this.matchLog = [...this.matchLog, ...entries].slice(-120);
          this.beginPlayback(buildPlayback(before, next.view, next.events, this.timeScale));
          continue;
        }
      }
      this.finishRevision();
    }
  }

  finishRevision() {
    this.render();
    if (this.match) {
      const choice = this.match.view?.choice;
      this.recordMultiplayer('revision-shown', {choice: choice?.type, choiceSeat: choice ? choice.player + 1 : undefined});
      this.multiplayer.finish(this.match.revision);
      void this.acknowledgePlayback();
    }
  }

  async acknowledgePlayback() {
    const connection = this.multiplayer;
    const roundEnd = this.match?.playback;
    if (!connection?.acknowledgePlayback || !roundEnd?.pending.includes(this.match.seat) || this.playback || document.hidden ||
        this.playbackAck === roundEnd.revision || this.playbackAckTimer !== null) return;
    this.playbackAck = roundEnd.revision;
    this.recordMultiplayer('playback-confirmation-sent');
    try {
      await connection.acknowledgePlayback(roundEnd.revision);
      if (this.multiplayer === connection) this.recordMultiplayer('playback-confirmed', {roundEnd: roundEnd.revision});
    } catch (error) {
      if (this.multiplayer !== connection || this.playbackAck !== roundEnd.revision) return;
      this.recordMultiplayer('playback-confirmation-error', {code: error.code ?? error.status ?? 'unknown'});
      this.playbackAck = null;
      this.playbackAckTimer = setTimeout(() => {
        this.playbackAckTimer = null;
        void this.acknowledgePlayback();
      }, 4000);
    }
  }

  recordMultiplayer(event, details) {
    this.multiplayerLog.push({
      time: new Date().toISOString(), elapsedMs: Math.round(performance.now()),
      event, revision: this.match?.revision, ...details,
    });
    if (this.multiplayerLog.length > 120) this.multiplayerLog.shift();
  }

  async copyMultiplayerLog() {
    const feedback = this.gameMenu.querySelector('.multiplayer-feedback');
    const field = this.gameMenu.querySelector('.multiplayer-log');
    const report = JSON.stringify({version, seat: this.spectating ? null : this.match.seat + 1, events: this.multiplayerLog}, null, 2);
    feedback.hidden = false;
    try {
      await navigator.clipboard.writeText(report);
      field.hidden = true;
      feedback.textContent = 'Multiplayer diagnostics copied.';
    } catch {
      field.value = report;
      field.hidden = false;
      field.select();
      feedback.textContent = 'Copy the selected diagnostics.';
    }
  }

  async playMultiplayer() {
    const connection = this.multiplayer;
    const view = this.match?.view;
    if (!connection?.play || !view || this.sending || this.acceptedRevision > this.match.revision ||
        this.connectionMessage || !view.legal.includes(this.selected)) return;
    const action = view.choice ? 'choose' : 'commit';
    const revision = this.match.revision;
    this.recordMultiplayer('action-sent', {action});
    this.sending = true;
    this.message = '';
    this.render();
    try {
      const acceptedRevision = await connection.play(view, this.selected);
      if (this.multiplayer === connection) {
        this.acceptedRevision = acceptedRevision;
        this.recordMultiplayer('action-accepted', {action, revision, acceptedRevision});
      }
    } catch (error) {
      if (this.multiplayer === connection) {
        this.recordMultiplayer('action-error', {action, revision, code: error.code ?? error.status ?? 'unknown'});
        this.message = error.message;
      }
    } finally {
      if (this.multiplayer === connection) {
        this.sending = false;
        if (!this.playback) this.render();
      }
    }
  }

  async clicked(event) {
    const cell = event.target.closest('[data-cell]');
    if (cell && this.spectating) return;
    if (cell && this.devDialog?.open && this.devDialog.contains(cell)) {
      this.developer.selectCell(Number(cell.dataset.cell), this, cell);
      return;
    }
    if (cell && (this.game || this.match?.view) && !this.handoff && !this.playback && !this.sending &&
        (!this.match || this.acceptedRevision <= this.match.revision)) {
      const candidate = Number(cell.dataset.cell);
      const view = this.currentView();
      if (view.legal.includes(candidate)) {
        this.selected = candidate;
        if (view.choice || this.tutorial) {
          this.message = '';
        } else {
          const player = view.players[this.viewer];
          const extended = distance(player.pos, candidate) > 1;
          this.message = `Selected ${coordinates(candidate)}.${extended ? ' This move uses Long Jump.' : ''}`;
          if (view.board[candidate] === 'mine') this.message += ' Mine. Lose 1 HP.';
        }
      }
      this.render();
      return;
    }
    const button = event.target.closest('[data-action]');
    const action = button?.dataset.action;
    if (!action) return;
    if (action === 'home') {
      this.clearInvite();
      this.home();
      this.screen.querySelector('[data-action="start"]')?.focus();
      return;
    }
    if (action === 'start') {
      const mode = this.screen.querySelector('[name="setup-mode"]:checked').value;
      if (MULTIPLAYER && mode === 'multi') await this.connectMultiplayer('create', {name: this.playerName}, button);
      else this.load(startLocal({count: Number(this.screen.querySelector('[name="setup-count"]:checked').value), mode,
        playerName: this.playerName, botLevel: this.screen.querySelector('[name="bot-level"]:checked').value}));
      return;
    }
    if (action === 'start-lobby') {
      await this.startMultiplayerLobby();
      return;
    }
    if (action === 'tutorial') {
      this.load(startTutorial(), '', {tutorial: true});
      this.focusAfter(null, '.tile.tutorial-destination');
      return;
    }
    if (MULTIPLAYER && action === 'open-join') {
      this.home(true);
      this.screen.querySelector('#join-code').focus();
      return;
    }
    if (MULTIPLAYER && action === 'copy-code') {
      const input = this.screen.querySelector('#match-code');
      if (!input) return;
      const notice = this.screen.querySelector('.home-notice');
      try {
        await navigator.clipboard.writeText(input.value);
        notice.textContent = 'Invite code copied.';
      } catch {
        input.select();
        notice.textContent = 'Copy the selected code.';
      }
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
    if (action === 'close-dialog') {
      button.closest('dialog').close();
      return;
    }
    if (action === 'card-key' && this.gameMenu.open) {
      this.cardKeyDialog.showModal();
      this.cardKeyDialog.scrollTop = 0;
      return;
    }
    if (action === 'copy-multiplayer-log' && this.match && this.gameMenu.open) {
      await this.copyMultiplayerLog();
      return;
    }
    if ((!this.game && !this.match?.view) || this.playback) return;
    if (action === 'ready') {
      this.handoff = false;
      if (this.message !== NEXT_ROUND_MESSAGE) this.message = '';
      this.render();
      this.screen.querySelector('[data-cell]:not(:disabled)')?.focus({preventScroll:true});
    } else if (action === 'menu') {
      this.saveFeedback.textContent = '';
      this.saveFeedback.parentElement.hidden = Boolean(this.match) || this.tutorial;
      this.gameMenu.querySelector('[data-action="copy-multiplayer-log"]').hidden = !this.match;
      this.gameMenu.querySelector('.multiplayer-feedback').hidden = true;
      this.gameMenu.querySelector('.multiplayer-log').hidden = true;
      const player = this.match ? this.match.view?.players[this.viewer] : this.game?.state.players[this.viewer];
      this.nameForm.hidden = !player || this.tutorial;
      this.nameInput.value = player?.name ?? '';
      this.nameFeedback.textContent = '';
      this.menuHistory.innerHTML = this.history(Boolean(this.menuHistory.querySelector('.round-log')?.open));
      const devButton = this.gameMenu.querySelector('[data-action="dev"]');
      if (devButton) devButton.hidden = this.game?.mode !== 'solo' || this.tutorial || !this.developer;
      this.gameMenu.showModal();
    } else if (action === 'save' && this.game && !this.tutorial) {
      const saving = this.game;
      this.saveFeedback.textContent = 'Saving…';
      const saved = await this.persist();
      if (saving === this.game && this.gameMenu.open) {
        this.saveFeedback.textContent = saved ? 'Game saved.' : 'This browser could not save the game.';
      }
    } else if (action === 'dev' && this.game?.mode === 'solo' && !this.tutorial && this.developer) {
      this.gameMenu.close();
      this.developer.render(this);
      this.devDialog.showModal();
    } else if (action.startsWith('dev-') && this.devDialog?.open) {
      try { this.developer.action(action, this); }
      catch (error) { this.developer.notice(error.message); }
    } else if (action === 'rematch' && this.match?.status === 'ended') {
      await this.connectMultiplayer('rematch', {matchId: this.match.id}, button);
    } else if (action === 'rematch' && this.game) {
      this.load(startLocal({
        count: this.game.state.players.length, mode: this.game.mode, playerName: this.playerName, botLevel: this.game.botLevel,
      }));
    } else if (action === 'play') {
      if (this.match) await this.playMultiplayer();
      else this.play();
    }
  }

  play() {
    if (this.playback) return;
    try {
      const previousActor = this.viewer;
      const before = localView(this.game, previousActor);
      const {game, events} = this.tutorial ? playTutorial(this.game, this.selected) : playLocal(this.game, this.selected);
      const frames = buildPlayback(before, localView(game, null), events, this.timeScale);
      this.game = game;
      this.handoff = game.mode === 'pass' && game.state.stage !== 'ended' &&
        (this.viewer !== previousActor || game.state.round !== before.round);
      if (this.developer) this.developer.previewPhase = null;
      this.message = !this.tutorial && game.state.stage === 'planning' && game.state.round > before.round &&
        (game.mode === 'pass' || game.state.players[0].hp) ? NEXT_ROUND_MESSAGE : '';
      this.resetSelection();
      if (!this.tutorial) this.persist();
      this.beginPlayback(this.tutorial ? narrateTutorial(frames) : frames);
    } catch (error) {
      this.notice(error.message);
    }
  }

  beginPlayback(frames) {
    if (!frames.length) {
      this.finishRevision();
      return;
    }
    if (this.match) this.recordMultiplayer('playback-started', {
      speed: this.gameSpeed, frames: frames.length, plannedMs: frames.reduce((total, frame) => total + frame.duration, 0),
    });
    this.playback = {
      frames, index: 0, timer: null,
      moveFocus: document.activeElement?.matches('[data-action="play"]:focus-visible'),
    };
    this.presentFrame();
  }

  stopPlayback() {
    if (this.playback) clearTimeout(this.playback.timer);
    this.playback = null;
  }

  presentFrame() {
    const playback = this.playback;
    if (this.match && document.hidden) return;
    const frame = playback.frames[playback.index];
    if (!frame) {
      this.stopPlayback();
      this.finishRevision();
      if (this.tutorial) this.focusAfter(null, '[data-action="home"]');
      if (playback.moveFocus && !this.handoff && document.activeElement === document.body) {
        this.focusAfter(null, this.currentView().choice ? '.tile.legal' : '[data-action="play"], [data-action="rematch"]');
      }
      if (this.match) this.playMatchUpdates();
      return;
    }
    const origins = captureMotionOrigins(this.querySelector('.board-wrap'), frame.motion);
    this.render();
    if (this.match && (playback.index === 0 || frame.kind === 'travel')) {
      this.recordMultiplayer('frame-rendered', {frame: playback.index, kind: frame.kind, card: frame.card});
    }
    playback.timer = setTimeout(() => {
      if (this.playback !== playback) return;
      playback.timer = null;
      if (this.match && document.hidden) return;
      playback.index++;
      this.presentFrame();
    }, frame.duration);
    animateBeat(this.querySelector('.board-wrap'), frame, this.timeScale, origins);
  }

}

customElements.define('bombast-app', BombastApp);
