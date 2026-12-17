import {playLocal, startLocal} from './local-game.js';

export const TUTORIAL_DESTINATION = 24;
const HEALTH_DESTINATION = 25;
const SHIELD_DESTINATION = 31;
const PHASE_LESSONS = [
  'Health restores one cube.',
  'Portals take you to an open Portal.',
  'Some strategy cards work immediately, others you hold until needed.',
  'Weapons attack opponents.',
  'Mines hurt whoever lands on them.',
];
const CARD_NARRATION = {
  health: 'Red takes Health first.',
  shield: 'Green picks up a Shield.',
  bomb: 'Blue attacks with a Bomb.',
};

export function startTutorial() {
  const game = startLocal({count: 3, seed: 20261216});
  const {players, board, deck} = game.state;
  for (const [seat, cell] of [23, 26, 32].entries()) {
    const player = players[seat];
    board[player.pos] = board[cell];
    board[cell] = null;
    player.pos = cell;
  }
  for (const [cell, card] of [
    [TUTORIAL_DESTINATION, 'bomb'], [HEALTH_DESTINATION, 'health'], [SHIELD_DESTINATION, 'shield'],
  ]) {
    const index = deck.indexOf(card);
    [board[cell], deck[index]] = [deck[index], board[cell]];
  }
  players[1].name = 'Captain Pip';
  players[1].hp = 8;
  players[2].name = 'Major Flint';
  return game;
}

export function playTutorial(game, cell) {
  return playLocal(game, cell, (_view, seat) => seat === 1 ? HEALTH_DESTINATION : SHIELD_DESTINATION);
}

export function narrateTutorial(frames) {
  const firstPhase = frames.findIndex(frame => frame.kind === 'phase');
  if (firstPhase < 1) return frames;
  const {view} = frames[firstPhase - 1];
  const explanations = PHASE_LESSONS.map((title, phase) => ({
    kind: 'tutorial-phase', title, view: {...view, phase}, duration: phase === 0 ? 3500 : 3000,
  }));
  const actions = frames.slice(firstPhase).map(frame => {
    const narration = CARD_NARRATION[frame.card];
    return narration ? {...frame, title: narration, statement: narration} : frame;
  });
  return [...frames.slice(0, firstPhase), ...explanations, ...actions];
}
