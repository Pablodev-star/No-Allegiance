# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.3.0] — Phase 3: Driving and the living city

### Added
- 26 vehicles, all original designs, replacing the old traffic loops:
  - compacts, hatchbacks, sedans, wagons, coupés, a muscle car, luxury and sports cars, SUVs, a pickup, a minivan, a panel van, a box truck and a taxi,
  - a semi tractor with box and tanker trailers of several sizes, sometimes two at once,
  - a stretch limo, an ice-cream truck with its jingle, an ambulance, a police SUV and a classic police sedan,
  - two rare supercars; the hypercar is the rarest vehicle in the game.
- Each model has several typical colours, picked at random, and spawns are weighted so everyday cars dominate.
- Detailed vehicle models: shaped bodies, glass, mirrors, round animated wheels, opening doors, trunks and hoods, and an engine bay you can see on the hypercar.
- Driving physics: per-wheel suspension (exaggerated for drama), weight transfer, grip and slides, handbrake drifts with counter-steer help, tyre smoke and lasting skid marks, curb bumps and ramps.
- Automatic lights: headlights at night or in gloom, brake and reverse lights, turn signals for real turns only, hazard lights; lights and sirens on police cars and the ambulance; horn.
- Engine on and off; fuel use that depends on throttle and engine power, with a little at idle; running dry; refuelling at gas stations through a dialogue with the attendant, priced against your money.
- Vehicle damage with dents, sparks and debris; scrapes, crashes and head-on crashes scale with both speeds; small knocks stop counting once a car is badly damaged; wrecks, fires and explosions depending on the crash and the fuel left; injury and death for the driver; blast damage nearby.
- NPC vehicles keep hidden health and are repaired a full game day after their last hit. The player's cars are not.
- Stealing parked cars, getting in and out with door animations, up to three cars kept as yours and saved with the game.
- HUD: fuel and vehicle-health bars under the vitals, with low-fuel and low-health warnings.
- A lane-level road network built from the map, with stop junctions, roundabouts, working traffic lights on poles with mast arms, walk signals and crossings.
- AI drivers that use the same physics, follow lanes, stop at lights and stop junctions, queue, signal and recover after being hit.
- Residents with weekly routines: home, work hours on work days, evenings out, beach or park trips, shopping and home pools at weekends. Many drive their own car and park it at work and at home. Passers-by fill the streets during the day.
- GPS: walking and driving routes, distance, game-time estimate, arrival time, traffic lights on the way, turn call-outs and automatic recalculation; routes on the map and minimap; both estimates in the map's side panel.
- Weather: gusty wind that slants the rain and blows litter, heavier rain and splashes, thunderstorms with lightning bolts (hidden with reduced flashing) and weather that changes naturally from hour to hour.
- Camera lead and zoom-out at speed, and a pixel-snapped shake on crashes (respects the screen-shake and reduce-motion settings).
- New controls: handbrake, horn, engine, headlights and siren, on keyboard and gamepad.

### Changed
- Skip cinematic moved from `Space` to `Backspace`, because `Space` is now the handbrake.
- Interact also enters and leaves vehicles.
- The menu director follows real AI traffic.

### Fixed
- The stamina bar is clipped to its icon and sits with the other bars.

## [0.2.0] — Phase 2: The map

### Added
- A new, hand-laid Solmera Bay (1.8 km across) that replaces the old grid city:
  - an irregular road network with a divided highway (Route 9), avenues with parking bays, streets, rural roads, dirt tracks, cul-de-sacs, roundabouts and concrete bridges,
  - eleven districts that each look and play differently: Old Town, Sunset Strip, Old Harbor, Lighthouse Point, Marrow Keys, Palmcrest, Route 9, The Flats, Verde Valley, Cutter Field and Northgate.
- Low-rise, walk-around buildings at real scale, ready for seamless interiors later:
  - shops of many kinds, diners, bars, restaurants, a mall, motels, hotels, gas stations, a school, a church, a fire station, a police station, warehouses, barns, silos and a windmill,
  - houses, trailers and mansions with yards, pools and driveways.
- Landmarks: a lighthouse with a sweeping beam, a pier with a Ferris wheel, a working harbour and a marina with moored boats, the Marrow Keys club with tennis courts and a putting green, and Cutter Field, a small airfield with a runway, taxiways, hangars and a tower.
- Static boats at real scale: skiffs, trawlers, tugs, sailboats, cruisers, yachts and a ferry.
- Thousands of decorations, instanced per chunk: palms and trees, hedges, benches, bins, hydrants, umbrellas and lifeguard towers, street lamps with light pools at night, utility poles with sagging wires, hay bales, cows, tractors, scarecrows and more.
- A layered ground: land tinted per district, sand, wet sand, lawns, plazas, parking lots, courts, fields, road paint and crosswalks.
- Fences of eight kinds, from picket fences and hedges to chain-link and stone walls.
- Two large plots kept free for a later phase: Solmera International Airport and St. Agnes Medical Center.
- Walkable piers and decks: the player follows their height.

### Changed
- The cut-away circle now opens only when the player is fully hidden, so it shows up rarely.
- The minimap and the full map draw the new city: districts, beaches, plots, roads, piers, buildings and landmarks.
- The menu director, the intro cinematic, the district codex and the prologue mission use the new districts and locations.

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
