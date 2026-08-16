# Coil

Coil is a neon, grid-locked serpent game for the browser. The snake moves on a fixed 30 x 18 board, eats pellets to grow, and scores through a timed combo window that rewards fast routing.

## Install

```sh
npm ci
```

## Development

```sh
npm run dev
```

Open the URL Vite prints. The game is keyboard-only.

## Production Build

```sh
npm run build
```

The static site is written to `dist/` with page-relative asset URLs, so it can be served from any base path.

## Controls

- Menus: `Up`/`Down` or `W`/`S` moves, `Enter` or `Space` selects, `Esc` goes back.
- Playing: arrow keys or `WASD` steer.
- Pause: `Esc` or `P`.
- Mute: `M`.
- Debug overlay: backtick.

The game exposes `window.__coil` for deterministic automation and debugging.
