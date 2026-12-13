<div align="center">

<img src="docs/screenshots/title.png" alt="No Allegiance title screen" width="860" />

# NO ALLEGIANCE

**An isometric, pixel-art, open-world crime sandbox built in real 3D.**

Solmera Bay, 1987. Three families split the city between them. You just got off the bus with a duffel bag, a debt and no allegiance. Not yet.

[![CI](https://github.com/Pablodev-star/No-Allegiance/actions/workflows/ci.yml/badge.svg)](https://github.com/Pablodev-star/No-Allegiance/actions/workflows/ci.yml)
![Phase](https://img.shields.io/badge/phase-1%20of%206-ff3e6c)
![Status](https://img.shields.io/badge/status-early%20development-ffb347)
![Built with](https://img.shields.io/badge/built%20with-three.js%20%C2%B7%20TypeScript%20%C2%B7%20Vite-2ee6c9)

[**▶ Play in your browser**](https://pablodev-star.github.io/No-Allegiance/) · [Roadmap](ROADMAP.md) · [Architecture](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md)

</div>

---

## What is this?

No Allegiance is an arcade-paced, dramatic open-world game in the tradition of big crime sandboxes, but with its own identity:

- **Real 3D, pixel-art output.** The world is rendered in 3D, then shown at a low internal resolution with a pixel-snapped orthographic camera, toon lighting, crisp outlines and ordered dithering. The result looks hand-pixelled and **never shimmers** when the camera moves.
- **An isometric view you can rotate,** with smart cut-aways that open a window through any tower that hides your character.
- **A living placeholder city:** eight districts, day and night, five weather types, traffic, boats, neon and rain.
- **Commercial-grade UI:** every menu is built for keyboard and controller, animated, readable and accessible.

The project is built in six phases. **Phase 1, UI and the first experience, is the current one.**

## Phase 1 highlights

| | |
|---|---|
| <img src="docs/screenshots/main-menu.png" alt="Main menu" /> | <img src="docs/screenshots/creator.png" alt="Character creator" /> |
| **Main menu.** A live, cinematic 3D city behind the menu, with director shots that change district, weather and time of day. Includes a news ticker and a last-played card. | **Character creator.** Six tabs: identity, body, face, hair, outfit and extras. A turntable studio and a live ID card, plus five origins with gameplay perks. |
| <img src="docs/screenshots/intro.png" alt="Intro" /> | <img src="docs/screenshots/gameplay.png" alt="Gameplay HUD" /> |
| **Intro.** A cinematic tour of the city's three families, with typewriter subtitles and hold-to-skip. | **HUD.** Minimap, clock and weather, money roll-up, wanted level, weapon, objective tracker, vitals and the interaction prompt. |
| <img src="docs/screenshots/dialogue.png" alt="Dialogue" /> | <img src="docs/screenshots/map.png" alt="Map" /> |
| **Dialogue.** Branching conversations with tone-tagged choices, portraits and voice blips. | **Map, inventory and journal.** Pan, zoom and place waypoints. Includes a 20-slot inventory, a mission log and a district codex. |
| <img src="docs/screenshots/pause.png" alt="Pause" /> | <img src="docs/screenshots/phone.png" alt="Phone" /> |
| **Pause.** A character status card, save slots with thumbnails, settings and quit. | **Phone.** Messages, contacts, camera, photos, bank, weather and wallpapers. |

Also in Phase 1:

- **Boot flow:** studio splash, then a content warning, then "press any key".
- **Six save slots:** five manual plus autosave, with thumbnails, a Continue option and corruption-tolerant loading.
- **Settings:**
  - **Graphics:** pixel density, outlines, shadows, bloom, dithering, FPS cap.
  - **Controls:** full key rebinding with conflict swapping.
  - **Audio:** six mixer buses.
  - **Accessibility:** UI scale, readable font, high contrast, colour-blind filters, reduce motion and flashing, subtitle options, text speed, hold-to-skip.
  - **Gameplay.**
- **Interactive tutorial** that follows your current key bindings, plus toasts, mission banners and location cards.
- **A playable prologue mission** to exercise all of the above.
- **Procedural audio:** UI sounds, ambience and music, all synthesised with WebAudio, with no audio files at all.

## Controls

All keys can be rebound in **Settings → Controls**. Basic gamepad support covers navigation, movement and interaction; full controller support is planned for Phase 6.

| Action | Keys | | Action | Keys |
|---|---|---|---|---|
| Move | `W A S D` / arrows | | Pause | `Esc` / `P` |
| Sprint / walk | `Shift` / `Alt` | | Map | `M` |
| Interact (hold for pick-ups) | `E` | | Inventory | `Tab` / `I` |
| Rotate camera | `Q` / `R` | | Journal | `J` |
| Zoom | Mouse wheel / `+` `-` | | Phone | `T` |
| Skip cinematic (hold) | `Space` | | | |

Menus: arrows or `WASD` to move, `Enter` to select, `Esc` to go back, `Q` / `E` to switch tabs.

## Running locally

You need **Node.js 20+**.

```bash
npm install
```

```bash
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

Other scripts:

| Script | What it does |
|---|---|
| `npm run build` | Type-checks, then builds to `dist/` |
| `npm run preview` | Serves the production build |
| `npm test` | Runs the unit tests (Vitest + jsdom) |
| `npm run typecheck` | Runs TypeScript only |

**Developer shortcut.** In development builds, run `devQuickStart()` in the browser console. It skips the menus and drops you straight into the game. `app` is also exposed for poking around.

## Tech

- **[three.js](https://threejs.org/)** for rendering, with a custom pipeline: low-resolution render target, a normal and depth pass, then a composite shader for outlines, creases, Bayer dithering, grading and colour-blind correction. The camera is pixel-snapped.
- **TypeScript (strict)** and **Vite**. The UI uses no framework: a tiny hyperscript helper, a screen stack with transitions, and a spatial focus navigator for keyboard and gamepad.
- **Procedural content:** the city, textures, character models, portraits and audio are all generated in code.

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for how it fits together.

## Roadmap

| Phase | Focus | Status |
|---|---|---|
| 1 | UI and first experience | ✅ **Current** |
| 2 | Engine, full map and characters | ⏳ |
| 3 | Driving and city simulation | ⏳ |
| 4 | Crime, combat and police | ⏳ |
| 5 | Missions, economy, progression and saves | ⏳ |
| 6 | Expansion, polish, controller support and optimisation | ⏳ |

Details are in **[ROADMAP.md](ROADMAP.md)**.

## Contributing

Bug reports and ideas are welcome. Please read **[CONTRIBUTING.md](CONTRIBUTING.md)** first.

## License

**No license has been chosen yet.** Until one is added, the code is all rights reserved by the author. Third-party fonts and libraries keep their own licenses, which are listed on the in-game Credits screen.

No Allegiance is an original work. Its city, characters and story are fictional.
