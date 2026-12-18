import {BOT_LEVELS, DEFAULT_BOT_LEVEL} from './bots.js';

export const GAME_SPEEDS = {slow: 1.6, medium: 1.25, fast: 1, super: 0.65};
export const MAX_PLAYER_NAME_LENGTH = 24;

const GAME_SPEED_KEY = 'bombast-game-speed';
const PLAYER_NAME_KEY = 'bombast-player-name';
const BOT_LEVEL_KEY = 'bombast-bot-level';

export function loadGameSpeed() {
  try {
    const speed = localStorage.getItem(GAME_SPEED_KEY);
    if (Object.hasOwn(GAME_SPEEDS, speed)) return speed;
  } catch {
    // Storage can be unavailable in a restricted browser session.
  }
  return 'fast';
}

export function saveGameSpeed(speed) {
  localStorage.setItem(GAME_SPEED_KEY, speed);
}

export function loadBotLevel() {
  try {
    const level = localStorage.getItem(BOT_LEVEL_KEY);
    if (level === 'mixed' || Object.hasOwn(BOT_LEVELS, level)) return level;
  } catch {
    // Storage can be unavailable in a restricted browser session.
  }
  return DEFAULT_BOT_LEVEL;
}

export function saveBotLevel(level) {
  localStorage.setItem(BOT_LEVEL_KEY, level);
}

export function loadPlayerName() {
  try {
    const name = localStorage.getItem(PLAYER_NAME_KEY)?.trim() ?? '';
    return name.length <= MAX_PLAYER_NAME_LENGTH ? name : '';
  } catch {
    return '';
  }
}

export function savePlayerName(name) {
  localStorage.setItem(PLAYER_NAME_KEY, name);
}
