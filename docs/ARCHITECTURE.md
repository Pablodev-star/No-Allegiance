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
│   ├── CityScene.ts     Builds the city from CityData: ground, chunked structures, instanced props, water, traffic
│   ├── city/            City building blocks
│   │   ├── Ground.ts    Layered ground: land, sand, pads, roads, paint, decks, pools, fences, wires
│   │   ├── Kit.ts       Low-level mesh kit (boxes, prisms, roofs, signs) with per-material buckets
│   │   ├── Buildings.ts One builder per structure kind (shops, houses, gas stations, hangars…)
│   │   ├── Props.ts     Decoration models, instanced per kind and chunk
│   │   └── Boats.ts     Static boats at real scale
│   ├── CinematicDirector.ts  Camera shots for the menu and intro
│   ├── CharacterModel.ts     Voxel-style characters + 2D portraits from an Appearance
│   ├── StudioScene.ts   The character creator's turntable studio
│   ├── Cutaway.ts       Shader patch that opens a dithered hole in occluders
│   └── Materials.ts / Textures.ts / MeshBuilder.ts / pixelFont.ts
├── world/               Game state and simulation
│   ├── CityData.ts      Builds the map once and answers spatial queries (walkable, groundY, rays)
│   ├── map/             The map as data
│   │   ├── types.ts     Districts, roads, pads, structures, props, fences, boats, decks
│   │   ├── layout.ts    Hand-placed district shapes, coastline and road network
│   │   ├── generate.ts  Fills each district: lots, buildings, landmarks, decoration
│   │   └── geom.ts      Polylines, frames, polygons and a seeded RNG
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

## The map

The map is plain data, built once from a fixed seed, so every run sees the same Solmera Bay.

1. **`layout.ts`** holds what is placed by hand: the coastline, the eleven district polygons, and the road network as named polylines between shared nodes.
2. **`generate.ts`** walks each district and fills it. Roads become lots on either side, and each district has its own recipe: shop rows and plazas in Old Town, motels and beach props on the Sunset Strip, docks and boats in Old Harbor, farms in Verde Valley, and so on. Landmarks (lighthouse, pier, marina, airfield, the Keys club) are placed with local frames (`x`, `z`, `rot`), so their parts can be written in local `u`/`v` coordinates.
3. **`CityData`** keeps the result and answers queries for the sandbox: what is walkable, the ground height at a point (piers and decks are walkable above the water), collision against solid structures, and ray tests for the cut-away.

Buildings stay low (24 m at most) and keep their real size, so later phases can add seamless interiors. Two plots are reserved for large sites that arrive later: the international airport in Northgate and St. Agnes Medical Center in Palmcrest.

### Building the scene

`CityScene` turns the data into meshes:

- **Ground.** Flat layers stacked 2 cm apart so they never z-fight: land (tinted per district), sand, pads (lawns, plazas, lots, courts, fields), sidewalks, asphalt, paint and markings. Land is cut into 48 m tiles, and coastal tiles are clipped against the shoreline.
- **Structures.** `Buildings.ts` builds each structure with the `Kit`, which sorts faces into a few shared materials (walls, roofs, glass, lit windows, signs). Structures are merged into 160 m chunks, which keeps the draw-call count low.
- **Props.** Each kind of decoration is one `InstancedMesh` per 448 m chunk, with per-instance colour. Street lamps add light pools at night on `FX_LAYER`.
- **Animated parts.** Water, traffic, moving boats, the Ferris wheel, the lighthouse beam and the clouds are updated each frame.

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

**Cut-aways.** `Cutaway.ts` patches every city material's shader. The city is low-rise, so this is rare: the cut-away opens only when rays to both the player's feet and head are blocked by a building between them and the camera. Then fragments that are closer to the camera than the player, inside a dithered circle around them, are discarded. The circle animates open and closed. A flat x-ray silhouette (`depthFunc: GreaterDepth`) covers smaller occluders.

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
