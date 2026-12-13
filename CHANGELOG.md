# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] — Phase 1: UI and first experience

### Added
- Pixel renderer that doesn't shimmer:
  - low-resolution target and a pixel-snapped orthographic camera,
  - outlines, crease highlights, Bayer dithering, colour grading and colour-blind filters.
- Procedural placeholder city:
  - eight districts, roads, beaches, a pier, a harbour, traffic and boats,
  - day and night cycle and five weather types.
- Cinematic director for the main-menu backdrop and the intro.
- Boot flow: studio splash, content warning, then the title screen.
- Main menu with:
  - a live camera caption,
  - the Solmera Sentinel news ticker,
  - a last-played card,
  - Continue, New Game, Saved Games, Settings and Credits.
- Character creator:
  - six tabs and five origins with perks,
  - a turntable studio and a live ID card,
  - randomise and name validation.
- Intro cinematic with typewriter subtitles and hold-to-skip.
- In-game HUD:
  - minimap, clock and weather, money, wanted level and weapon,
  - objective tracker, vitals and district cards,
  - dynamic and minimal modes.
- Pause menu with a status card; map, inventory and journal hub; phone with nine apps.
- Six save slots (five manual plus autosave) with thumbnails; Continue and Load.
- Settings across graphics, controls (full rebinding), audio, accessibility and gameplay.
- Notifications (toasts, banners, location cards), branching dialogue, hold-to-interact prompts.
- Interactive tutorial (ten steps) and a playable prologue mission.
- Cut-away: buildings that hide the player open a dithered window, and small occluders show an x-ray silhouette.
- Procedural WebAudio: UI sounds, ambience and music.
- Unit tests, CI, GitHub Pages deployment and project documentation.
