<div align="center">

<img src="docs/screenshots/title.png" alt="No Allegiance title screen" width="860" />

# NO ALLEGIANCE

**An isometric, pixel-art, open-world crime sandbox built in real 3D.**

Solmera Bay, 1987. Three families split the city between them. You just got off the bus with a duffel bag, a debt and no allegiance. Not yet.

[![CI](https://github.com/Pablodev-star/No-Allegiance/actions/workflows/ci.yml/badge.svg)](https://github.com/Pablodev-star/No-Allegiance/actions/workflows/ci.yml)
![Phase](https://img.shields.io/badge/phase-3%20of%206-ff3e6c)
![Status](https://img.shields.io/badge/status-early%20development-ffb347)
![Built with](https://img.shields.io/badge/built%20with-three.js%20%C2%B7%20TypeScript%20%C2%B7%20Vite-2ee6c9)

[**▶ Play in your browser**](https://pablodev-star.github.io/No-Allegiance/) · [Roadmap](ROADMAP.md) · [Architecture](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md)

</div>

---

## What is this?

No Allegiance is an arcade-paced, dramatic open-world game in the tradition of big crime sandboxes, but with its own identity:

- **Real 3D, pixel-art output.** The world is rendered in 3D, then shown at a low internal resolution with a pixel-snapped orthographic camera, toon lighting, crisp outlines and ordered dithering. The result looks hand-pixelled and **never shimmers** when the camera moves.
- **An isometric view you can rotate,** with low-rise streets that rarely hide your character, and a cut-away that opens a window when something does.
- **A hand-laid city to explore:** eleven districts that each look different, from beach strips and harbours to farms, suburbs and a small airfield, with day and night, changing weather with storms and wind, boats and neon.
- **A city that lives on its own:** twenty-six drivable vehicles, traffic that obeys working traffic lights, and hundreds of residents with weekly routines, shop shifts included.
- **Crime with consequences:** fights, guns and explosives, wanted stars that need a witness, police that escalate from a patrol car to a five-star manhunt, and walk-in shops with no loading screens.
- **Commercial-grade UI:** every menu is built for keyboard and controller, animated, readable and accessible.

The project is built in six phases. **Phase 6, expansion and polish, is the current one** (now at 6a).

## Phase 6b highlights

- **Directional damage:** shoot a tyre, a window or the bodywork. Flat tyres and broken glass change how a car drives; two flat tyres on one side swing it into a crash; shooting a driver through broken glass leaves the car rolling on its own.
- **Drive-by (B):** lean out of the window and shoot with a one-handed gun while driving.
- **Shoot aircraft:** aim at a helicopter or plane and the bullet climbs to it. Rotors snap or bend, engines die, and wrecks fall and explode.
- **Bigger explosions** with glare, eye adaptation and an afterimage.

## Phase 6a highlights

- **An archipelago:** a 5 km world with seven new islands around the bay. Most of them are reached by air only.
- **Solmera International:** a modelled terminal with check-in, security, gates and jetways, plus working flight boards.
- **Real flights:** buy a ticket, pass security, board at your gate and fly to Port Aurelia. Pushback, taxi, take-off and landing all happen for real.
- **Hijacking:** bring a weapon to the aircraft door and take the plane. Then shake off two fighters that go for your engines.
- **Fixes:** hold-ups, endless stolen cars, sinking off the old map edge, and witnesses who now dial 911 on their phone.

## Phase 5.5 highlights

- **Rally:** take your own car to Gravel Point Rally Park and race bots or the clock, with sector deltas, records and prize money.
- **Homes and garages:** buy houses and mansions from a phone app, park your cars in their garages, and sell cars by condition. Your cars stay exactly where you leave them.
- **Closed garages:** force a garage door with the lock minigame to steal the car inside.
- **A longer story:** new main missions and side jobs, two new characters, a pink-slip race for Nico's car, and a clearer tutorial.

## Phase 5 highlights

- **A story in six chapters:** start with nothing, work your way up through cars, scams, races and a bank job, and find out who you can trust. Main missions push the story on; side jobs and free roam fill the gaps.
- **Things go wrong:** get arrested and break out of a modelled prison by stealth, chase down a con man, race rivals, fly out under fire.
- **Stealth heists:** guards with vision cones, cameras, hiding spots, keycards and a vault.
- **Money and rank:** buy businesses that pay every morning, earn respect and a street rank.
- **Aircraft:** seven planes and a police helicopter with arcade flight, doors and landing gear.

## Phase 4.6 highlights

- **Touch and phones:** on-screen stick, buttons and pedals, and responsive menus in landscape and portrait.
- **Getting around:** bus lines with stops, timetables and two new bus models; a taxi you call from the phone and ride to any spot on the map; a map you can search and zoom out far.
- **Trunks:** store items in your car, loaded visibly in the boot.
- **Workshops:** repair, respray and tune your car or bike; swap the engine, exhaust, wheels and brakes; hear pops and see flames.

## Phase 4.5 highlights

| | |
|---|---|
| <img src="docs/screenshots/burglary.png" alt="Burgling a house" /> | <img src="docs/screenshots/bank.png" alt="Inside a bank" /> |
| **Burglary.** Pick the lock at a front door, sweep the furnished rooms for cash and jewellery, and get out before anyone sees you or the owner comes home. | **Banks.** Every bank is different: marble lobby, teller counter, staff corridor, a vault with a round door, sweeping cameras and armed guards. |
| <img src="docs/screenshots/shop.png" alt="The new shop screen" /> | <img src="docs/screenshots/bikes.png" alt="Motorcycles" /> |
| **Shop screen.** Rotating 3D previews, stat bars, tabs and animations. The car lot sells cars and bikes. | **Motorcycles.** A sport bike, a cruiser and a scooter that lean into corners, ridden by NPCs or parked, with new animations for getting on and off. |

- **Interiors for every home,** from trailers to mansions, never twice the same.
- **Burglary:** harder locks on pricier homes, witnesses who call it in, a resident at home who always does. Loot turns into cash when you leave by the front door; no saving until then.
- **Robbery:** draw a gun at any counter and empty the till. Always reported. Banks pay most, with an alarm, guards and cameras.

## Phase 4 highlights

| | |
|---|---|
| <img src="docs/screenshots/police.png" alt="Five-star arrest" /> | <img src="docs/screenshots/interior.png" alt="Inside a diner" /> |
| **Police.** One star brings a patrol car that keeps to the rules; five bring a swarm that drifts, rams and boxes you in. Get caught and the last save is loaded. | **Interiors.** Shops, diners and bars are really there: walk in, the shell is cut away, and the clerk on shift serves you at the till. |

- **Fights:** one key throws a slap, punch or kick. People have hidden health, fight back or run, fall when they die and come back to their routine a week later.
- **Weapons:** bat, knife, pistol, revolver, SMG, shotgun, assault rifle, sniper rifle, dynamite and TNT, each with its own model, picked on a slow-motion weapon wheel. You start with a basic pistol.
- **Wanted stars that need a witness:** steal a car with nobody around and nothing happens. Seen by a passer-by, the owner or a passing driver, and the call goes in. A few shots or vandalism is one star; killing, hurting a cop or blowing things up is two or three; five is for extreme crimes like hijacking a plane.
- **Escaping:** leave the area, break line of sight, change cars unseen, hide in a shop or just drive calmly. Being seen resets the clock.
- **Breakable streets:** fences, lamp posts, benches, bins and hydrants topple when you hit them hard enough.
- **Car theft:** a lock-picking minigame that gets harder with the car's value, or pull the driver out of a stopped car and take it.
- **Shops:** opening hours, lights off when closed, clerks on real shifts, and buying through dialogue choices (weapons and ammo, explosives, snacks and bandages).

## Phase 3 highlights

| | |
|---|---|
| <img src="docs/screenshots/driving.png" alt="Drifting down the Sunset Strip" /> | <img src="docs/screenshots/night-traffic.png" alt="Traffic lights at night" /> |
| **Driving.** Arcade handling with exaggerated suspension on every wheel, handbrake drifts with tyre smoke and skid marks, and fuel and damage bars in the HUD. | **Traffic.** Working traffic lights, queues, turn signals, brake lights and headlights. Residents cross at the walk signal. |
| <img src="docs/screenshots/storm.png" alt="Thunderstorm" /> | <img src="docs/screenshots/gps.png" alt="GPS on the map" /> |
| **Weather.** Gusty wind that slants the rain and blows litter, thunderstorms with lightning bolts, and weather that changes naturally through the day. | **GPS.** Walking and driving routes with distance, time, arrival time and traffic lights, plus turn call-outs on the HUD. |

- **26 vehicles, all original designs:** compacts, hatchbacks, sedans, wagons, coupés, a muscle car, luxury and sports cars, SUVs, a pickup, a minivan, a panel van, a box truck, a semi with trailers of several sizes (or two at once), a stretch limo, an ice-cream truck, a taxi, an ambulance, two police cars (an SUV and a classic sedan) and two very rare supercars. Each comes in several colours typical of its kind.
- **Balanced spawns:** everyday cars are almost everything you see. The supercars turn up rarely, parked or driven, and the hypercar is the rarest vehicle in the game.
- **Detailed models:** shaped bodies, glass, mirrors, round animated wheels, working lights, doors that open when anyone gets in or out, and a trunk and hood you can open (the hypercar shows its engine).
- **Lights that run themselves:** headlights at night, brake and reverse lights, and turn signals that switch on for a real turn and off when it ends. Police cars and the ambulance have lights and sirens you can switch on.
- **Fuel:** every car burns fuel while the engine runs, more under power. Run dry and the car rolls to a stop. Gas stations sell fuel by the litre: talk to the attendant and pick how much you can afford.
- **Damage:** scrapes cost little and crashes cost a lot, depending on both speeds (head-on is worst). A badly damaged car ignores small knocks. When its health runs out, a car is wrecked, catches fire or explodes, depending on the crash and on whether it has fuel. Bad crashes can hurt you, and an explosion nearby can kill you. NPC cars repair themselves a full game day after the last hit; yours never do.
- **Stealing:** walk up to a parked car and press Interact (Phase 4 adds a lock to pick and witnesses).
- **Residents with routines:** people leave home, drive to work, park, work their hours, drive back and go to bed. At weekends they head to the beach, the park, the shops or their own pool. Days vary but repeat every week.
- **AI drivers** use the same physics as you, follow lanes, stop at lights, queue and signal. If you crash into them, they carry on with their day.

## Phase 2 highlights

Solmera Bay was rebuilt from scratch. The old grid of identical blocks is gone:

- **Irregular roads:** a divided highway, avenues with parking bays, winding streets, rural roads, dirt tracks, cul-de-sacs, roundabouts and bridges.
- **Eleven districts:** Old Town, the Sunset Strip, Old Harbor, Lighthouse Point, Marrow Keys, Palmcrest, Route 9, The Flats, Verde Valley, Cutter Field and Northgate.
- **Low-rise buildings at real scale:** shops, gas stations, diners, bars, hotels, a mall, a school, houses, trailers, mansions and farms. You can see over and walk around nearly everything, and every building is sized for the seamless interiors of a later phase.
- **Landmarks:** a lighthouse, beaches with lifeguard towers, a pier with a Ferris wheel, a harbour and a marina with moored boats, an island club, and a small airfield with a runway and taxiways.
- **Dense decoration:** palms, hedges, fences, street lamps, utility poles with wires, hay bales, beach umbrellas and more, instanced so it stays fast.
- **Room to grow:** plots for Solmera International Airport and St. Agnes Medical Center are fenced off for later.

## Phase 1 highlights (UI)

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
- **Procedural audio:** UI sounds, ambience and music, all synthesised with WebAudio, with no audio files at all.

## Controls

All keys can be rebound in **Settings → Controls**. Basic gamepad support covers navigation, movement and interaction; full controller support is planned for Phase 6.

| Action | Keys | | Action | Keys |
|---|---|---|---|---|
| Move | `W A S D` / arrows | | Pause | `Esc` / `P` |
| Sprint / walk | `Shift` / `Alt` | | Map | `M` |
| Interact / enter or leave a vehicle | `E` | | Inventory | `Tab` / `I` |
| Rotate camera | `Q` / `R` | | Journal | `J` |
| Zoom | Mouse wheel / `+` `-` | | Phone | `T` |
| Skip cinematic (hold) | `Backspace` | | Attack / fire | `F` / left mouse |
| Weapon wheel (hold) | `C` | | Reload | `Z` |

**In a vehicle:** `W` accelerate, `S` brake and reverse, `A` / `D` steer, `Space` handbrake, `H` horn, `X` engine on or off, `L` headlights (auto, on, off), `G` siren and lights on emergency vehicles (hazard lights on everything else). On a gamepad, the triggers accelerate and brake.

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
- **Procedural content:** the city layout is hand-placed data; buildings, props, textures, character models, portraits and audio are all generated in code.

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for how it fits together.

## Roadmap

| Phase | Focus | Status |
|---|---|---|
| 1 | UI and first experience | ✅ |
| 2 | The map | ✅ |
| 3 | Driving and city simulation | ✅ |
| 4 | Crime, combat and police | ✅ |
| 5 | Story, missions, economy and progression (5.5: rally, homes) | ✅ |
| 6 | Expansion, polish, controller support and optimisation (6a: archipelago, airport) | ⏳ **Current** |

Details are in **[ROADMAP.md](ROADMAP.md)**.

## Contributing

Bug reports and ideas are welcome. Please read **[CONTRIBUTING.md](CONTRIBUTING.md)** first.

## License

**No license has been chosen yet.** Until one is added, the code is all rights reserved by the author. Third-party fonts and libraries keep their own licenses, which are listed on the in-game Credits screen.

No Allegiance is an original work. Its city, characters and story are fictional.
