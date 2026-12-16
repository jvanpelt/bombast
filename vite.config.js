import {defineConfig} from 'vite';
import {localMultiplayer} from './server/local-multiplayer.js';

export default defineConfig({base: './', build: {sourcemap: false}, plugins: [localMultiplayer()]});
