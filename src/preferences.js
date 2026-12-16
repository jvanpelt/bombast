export const GAME_SPEEDS = {slow: 1.6, medium: 1.25, fast: 1, super: 0.65};

const GAME_SPEED_KEY = 'bombast-game-speed';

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
