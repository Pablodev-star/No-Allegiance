# Architecture

No Allegiance is a single-page TypeScript app. There is no UI framework and no game engine beyond three.js. Everything is small and explicit, so later phases can grow it without fighting abstractions.

```
src/
├── main.ts              Entry: loads fonts and CSS, waits for fonts, starts App
├── App.ts               Composition root: owns every system, the frame loop and the app modes
├── version.ts           Version and build label
├── core/                Engine-agnostic plumbing
│   ├── Input.ts         Keyboard, mouse and gamepad → UI actions + game actions (rebindable)
│   ├── actions.ts       Action ids, default bindings, key labels
│   ├── Settings.ts      Typed settings store (versioned, merged, debounced persistence)
│   ├── Storage.ts       Namespaced, failure-tolerant localStorage wrapper
│   ├── Audio.ts         WebAudio mixer, procedural SFX, music and ambience
│   ├── EventBus.ts      Tiny typed pub/sub
│   └── math.ts          Easing, damping and formatting helpers
├── render/              Everything that touches three.js
│   ├── PixelRenderer.ts Low-res target → normal/depth pass → composite shader
│   ├── IsoCamera.ts     Orthographic rig, snapped to the pixel grid (no shimmer)
│   ├── Environment.ts   Time of day, weather, lights, fog, rain, lightning
│   ├── CityScene.ts     Builds the city meshes from CityData (instanced)
│   ├── CinematicDirector.ts  Camera shots for the menu and intro
│   ├── CharacterModel.ts     Voxel-style characters + 2D portraits from an Appearance
│   ├── StudioScene.ts   The character creator's turntable studio
│   ├── Cutaway.ts       Shader patch that opens a dithered hole in occluders
│   └── Materials.ts / Textures.ts / MeshBuilder.ts / pixelFont.ts
├── world/               Game state and simulation
│   ├── CityData.ts      Deterministic procedural city + spatial queries
│   ├── GameSession.ts   One playthrough: plain JSON data + typed events
│   ├── SaveSystem.ts    Slot saves with an index for fast menus
│   └── Sandbox.ts       Phase 1 on-foot sandbox: player, NPCs, prologue mission
├── data/                Content as data: appearance options, dialogues, items, missions, tutorials
├── ui/
│   ├── core/            dom.ts (hyperscript), Screen, ScreenManager, Focus (spatial navigation)
│   ├── components/      Buttons, selectors, sliders, toggles, tabs, hint bars, icons, logo
│   ├── screens/         One file per screen
│   ├── hud/             The in-game HUD
│   └── systems/         Notifications, tutorial, interaction prompt, map renderer
└── styles/              base.css (tokens and components), screens.css, hud.css
```

## The frame

`App.frame` runs once per animation frame:

1. Poll input and update the **screen stack**.
2. In `game` mode, update the **sandbox** (player, NPCs, markers, cut-away). It receives a `dt` of 0 while a pausing screen is open. Autosave runs every three minutes of play. In the menu, intro and boot modes, the **cinematic director** drives the camera instead.
3. Update the **environment** (clock, weather) and render either the city or the creator's studio through the **PixelRenderer**.
4. Update the HUD and the notifications.

`App.mode` (`boot`, `menu`, `creator`, `intro` or `game`) decides which of these are active.

## Rendering: pixel art that doesn't flicker

The scene renders into a render target at a fraction of the screen size. The *pixel density* setting picks the fraction. The orthographic camera is snapped so that world-space movement is always a whole number of target pixels. Without that, edges crawl as the camera moves.

A second pass renders view-space normals with `scene.overrideMaterial`. The composite shader then combines:

- colour,
- depth and normal edge detection, for outlines and crease highlights,
- 4×4 Bayer dithering,
- colour grading,
- colour-blind correction,
- fades and flashes.

The result is upscaled with nearest-neighbour filtering. Objects on `FX_LAYER` (beams, x-ray silhouettes) skip the normal pass, so they get no outlines.

**Cut-aways.** `Cutaway.ts` patches every city material's shader. When the sandbox's ray test finds a building between the player and the camera, fragments that are closer to the camera than the player, inside a dithered circle around them, are discarded. The circle animates open and closed. A flat x-ray silhouette (`depthFunc: GreaterDepth`) covers smaller occluders.

## UI

- **`h(tag.class, props, ...children)`** creates DOM. Screens build their DOM once in `build()`.
- **`Screen`** has a lifecycle (`onEnter`, `onExit`, `onCover`, `onUncover`, `update`, `handle`, `onBack`) and flags (`opaque`, `pausesGame`, `showsHud`, `transition`).
- **`ScreenManager`** is a stack with `push`, `pop`, `replace` and `clear`, plus `fade`, `slide` and `zoom` transitions. Input goes to the top screen only.
- **`FocusNavigator`** gives spatial up/down/left/right navigation over elements marked with `focusable()`. Selectors and sliders take left/right through `adjust`.
- **Styling** uses CSS custom properties. `--u` is one *UI pixel*, recalculated from the window size and the UI-scale setting, so the pixel look stays crisp at any resolution.

### Adding a screen

```ts
export class MyScreen extends Screen {
  constructor() { super('my-screen'); this.transition = 'slide'; }
  protected build(): void {
    this.root.append(h('div.panel', null, button({ label: 'Hello', autofocus: true, onClick: () => this.onBack() })));
  }
}
// app.screens.push(new MyScreen());
```

## Input routing

`Input` turns raw events into a `press` with an optional UI action (`uiConfirm`, `uiBack`, …) and any game actions bound to that key. `App` gives the press to the screen stack. The `GameScreen` sits at the bottom during play. It handles menu keys (pause, map, phone…) and passes everything else to `Sandbox.onPress`. A key that closes a dialogue is therefore never seen by the game as well.

## Saves and settings

- `GameSession.data` is plain JSON. `GameSession.fromJSON` rebuilds a session from **untrusted** input: it clamps numbers, drops unknown items and resets invalid fields. Old or edited saves never crash the game.
- `SaveSystem` stores each slot under its own key, plus a small index for the menus. If the quota is full, it retries without the thumbnail.
- `SettingsStore` merges stored settings onto the defaults key by key, ignoring unknown or mistyped values. It writes back to storage after a 250 ms debounce.

## Tests

`npm test` runs Vitest under jsdom. The tests cover:

- city generation and queries,
- session logic and save sanitising,
- persistence,
- settings merging,
- data integrity (dialogue graphs, unique ids, default bindings without conflicts).
