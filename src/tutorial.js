import {playLocal, startLocal} from './local-game.js';

export const TUTORIAL_DESTINATION = 24;
const HEALTH_DESTINATION = 25;

export function startTutorial() {
  const game = startLocal({count: 2, seed: 20261216});
  const {players, board, deck} = game.state;
  for (const [seat, cell] of [23, 26].entries()) {
    const player = players[seat];
    board[player.pos] = board[cell];
    board[cell] = null;
    player.pos = cell;
  }
  for (const [cell, card] of [[TUTORIAL_DESTINATION, 'bomb'], [HEALTH_DESTINATION, 'health']]) {
    const index = deck.indexOf(card);
    [board[cell], deck[index]] = [deck[index], board[cell]];
  }
  players[1].name = 'Captain Pip';
  players[1].hp = 8;
  return game;
}

export function playTutorial(game, cell) {
  return playLocal(game, cell, () => HEALTH_DESTINATION);
}
