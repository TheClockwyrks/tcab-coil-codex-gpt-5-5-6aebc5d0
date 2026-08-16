# Coil — Gameplay: the mode

This file defines the game's playable mode and its main-menu entry. It builds on
the board in `specs/board.md`, the simulation in `specs/movement.md`, the scoring
in `specs/combo.md`, the produced assets in `specs/assets.md`, and the interface in
`specs/ui.md`.

## The mode and its menu entry

This build has a single playable mode. It adds one entry to the main menu (see Game
states in `specs/ui.md`), at the top, above `HOW TO PLAY`:

- `CLASSIC`

(`HOW TO PLAY` is a state defined in `specs/ui.md`, not a mode, and is always shown
last in the menu.)

Classic is the game on the fully enclosed 30 x 18 board from `specs/board.md`. The
four walls are solid and fatal, and exactly one pellet is on the board at a time.
The interior is open, with no obstacle cells.

Classic uses the tick interval (125 ms, see `specs/movement.md`), the
single-pellet placement (`specs/board.md`), the combo scoring (`specs/combo.md`),
and the collision and growth rules (`specs/movement.md`) exactly as those specs
define them.

The mode's HUD label reads `CLASSIC` (see the HUD in `specs/ui.md`).

