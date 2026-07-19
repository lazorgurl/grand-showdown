// Mutable singleton game context. Modules read/write at runtime (never at import time)
// to avoid circular-import headaches.
export const G = {
  renderer: null, scene: null, camera: null, canvas: null,
  world: null,            // cannon-es physics world
  chunks: null,           // destruction system
  nav: null,              // nav grid
  fx: null, audio: null, hud: null, menus: null, announcer: null,
  objectives: null, game: null,
  agents: [],             // all agents (player + bots)
  player: null,
  match: null,            // runtime match state
  time: 0,                // elapsed sim time (s)
  paused: false,
  options: { sound: true, voice: true },
};
