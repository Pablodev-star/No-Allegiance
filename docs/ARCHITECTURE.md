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
│   ├── CityScene.ts     Builds the city from CityData: ground, chunked structures, instanced props, water, clouds
│   ├── TrafficSignals.ts  Signal poles, mast arms, lamp heads and walk lights, coloured from the road network
│   ├── city/            City building blocks
│   │   ├── Ground.ts    Layered ground: land, sand, pads, roads, paint, decks, pools, fences, wires
│   │   ├── Kit.ts       Low-level mesh kit (boxes, prisms, roofs, signs) with per-material buckets
│   │   ├── Buildings.ts One builder per structure kind (shops, houses, gas stations, hangars…)
│   │   ├── Props.ts     Decoration models, instanced per kind and chunk
│   │   └── Boats.ts     Static boats at real scale
│   ├── vehicles/        Vehicle rendering
│   │   ├── VBuilder.ts  Mesh kit for car bodies: lofted shells, glass, trim, lamps, wheels
│   │   ├── VehicleModel.ts  One model per spec: body, doors, lids, wheels, light slots (cached geometry)
│   │   ├── VehicleView.ts   A vehicle instance: paint, wheels, suspension pose, doors, lights, dents
│   │   ├── Skidmarks.ts     Ring buffer of tyre marks on the road
│   │   └── Particles.ts     Smoke, sparks, fire and debris
│   ├── CinematicDirector.ts  Camera shots for the menu and intro
│   ├── CharacterModel.ts     Voxel-style characters + 2D portraits from an Appearance; actions, poses, held items
│   ├── WeaponModels.ts  Voxel weapon models (shared geometry per weapon)
│   ├── InteriorModel.ts Furnished shop interiors with walls that rise or drop with the camera
│   ├── StudioScene.ts   The character creator's turntable studio
│   ├── Cutaway.ts       Shader patch that opens a dithered hole in occluders, and cuts open the building you are in
│   └── Materials.ts / Textures.ts / MeshBuilder.ts / pixelFont.ts
├── world/               Game state and simulation
│   ├── CityData.ts      Builds the map once and answers spatial queries (walkable, groundY, rays)
│   ├── map/             The map as data
│   │   ├── types.ts     Districts, roads, pads, structures, props, fences, boats, decks
│   │   ├── layout.ts    Hand-placed district shapes, coastline and road network
│   │   ├── generate.ts  Fills each district: lots, buildings, landmarks, decoration
│   │   └── geom.ts      Polylines, frames, polygons and a seeded RNG
│   ├── World.ts         The living city: road network, vehicles, signals and residents, updated together
│   ├── roads/RoadNet.ts Lanes, junction control, traffic lights, routing for drivers and pedestrians
│   ├── vehicles/        Vehicle simulation
│   │   ├── catalog.ts   Every vehicle as data: shape, doors, lamps, performance, colours, rarity
│   │   ├── physics.ts   Rigid-body car model: tyres, drift, suspension, box collisions
│   │   ├── Vehicle.ts   One vehicle: body, fuel, health, condition, lights, signals
│   │   ├── Driver.ts    AI driving along lanes: speed control, lights, queues, stop junctions, parking
│   │   ├── VehicleSystem.ts  Spawning (parked and traffic), collisions, damage effects, sounds
│   │   └── wheels.ts    Wheel positions per model
│   ├── people/Population.ts  Residents, weekly schedules, shop crews, passers-by, actors; health, fighting, fleeing, dying
│   ├── combat/Combat.ts Player weapons: melee, guns, explosives, tracers, NPC gunfire
│   ├── crime/Wanted.ts  Crimes, witnesses, stars, escape clock
│   ├── police/Police.ts Police units by star level: routing, pursuit, roadblocks, officers on foot, arrests
│   ├── interiors/       shops.ts (what each place sells, hours, shifts) and Interiors.ts (walk-in shops at runtime)
│   ├── Destruction.ts   Knocked-down props and fences, their debris and their return
│   ├── air/             Aircraft: catalogue and models (aircraft.ts), arcade flight (flight.ts), AirSystem (parked craft, boarding, police helicopter, passengers, engine damage)
│   ├── airport/         Solmera International: plan.ts, schedule.ts (timetable), route.ts (ground and air autopilot), Airport.ts (terminal, tickets, security, flights), AirDefense.ts (fighters)
│   ├── missions/        The story at runtime: MissionRunner, steps.ts, places.ts, Stealth.ts and the pocket levels (prison, vault)
│   ├── PlayerVehicle.ts Entering, stealing, driving and leaving vehicles; crashes and explosions for the player
│   ├── Gps.ts           Route planning, progress, call-outs and travel estimates
│   ├── weather.ts       Hour-to-hour weather changes
│   ├── GameSession.ts   One playthrough: plain JSON data + typed events
│   ├── SaveSystem.ts    Slot saves with an index for fast menus
│   └── Sandbox.ts       The player on foot, the camera, interactions, GPS, refuelling, crime and shopping; hosts the MissionRunner
├── data/                Content as data: appearance options, dialogues, story, missions, businesses, items, tutorials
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
2. Update the **world** (vehicles, traffic lights, residents). Outside `game` mode it keeps running behind the menus so the backdrop has traffic. In `game` mode, update the **sandbox** (player, driving, markers, cut-away, GPS). It receives a `dt` of 0 while a pausing screen is open. Autosave runs every three minutes of play. In the menu, intro and boot modes, the **cinematic director** drives the camera instead.
3. Update the **environment** (clock, weather) and render either the city or the creator's studio through the **PixelRenderer**.
4. Update the HUD and the notifications.

`App.mode` (`boot`, `menu`, `creator`, `intro` or `game`) decides which of these are active.

## The map

The map is plain data, built once from a fixed seed, so every run sees the same Solmera Bay.

1. **`layout.ts`** holds what is placed by hand: the coastline, the eleven district polygons, and the road network as named polylines between shared nodes.
2. **`generate.ts`** walks each district and fills it. Roads become lots on either side, and each district has its own recipe: shop rows and plazas in Old Town, motels and beach props on the Sunset Strip, docks and boats in Old Harbor, farms in Verde Valley, and so on. Landmarks (lighthouse, pier, marina, airfield, the Keys club) are placed with local frames (`x`, `z`, `rot`), so their parts can be written in local `u`/`v` coordinates.
3. **`CityData`** keeps the result and answers queries for the sandbox: what is walkable, the ground height at a point (piers and decks are walkable above the water), collision against solid structures, and ray tests for the cut-away.

Buildings stay low (24 m at most) and keep their real size, so later phases can add seamless interiors. St. Agnes Medical Center has a reserved plot in Palmcrest for later.

4. **`islands.ts`** and **`archipelago.ts`** add the islands after the city has been generated, in a second pass. The city's spots, buildings and props keep their indices, so old saves still match. Each island has a real coastline in the land mask, so the ground, beaches, collision and the world map work there the same way they do on the main island.

### Building the scene

`CityScene` turns the data into meshes:

- **Ground.** Flat layers stacked 2 cm apart so they never z-fight: land (tinted per district), sand, pads (lawns, plazas, lots, courts, fields), sidewalks, asphalt, paint and markings. Land is cut into 48 m tiles, and coastal tiles are clipped against the shoreline.
- **Structures.** `Buildings.ts` builds each structure with the `Kit`, which sorts faces into a few shared materials (walls, roofs, glass, lit windows, signs). Structures are merged into 160 m chunks, which keeps the draw-call count low.
- **Props.** Each kind of decoration is one `InstancedMesh` per 448 m chunk, with per-instance colour. Street lamps add light pools at night on `FX_LAYER`.
- **Animated parts.** Water, moving boats, the Ferris wheel, the lighthouse beam and the clouds are updated each frame.

## The living city

`World` owns everything that moves on its own. It is updated once per frame with the game clock in **world minutes** (one game minute per real second; the clock never wraps, so day-of-week is `floor(minutes / 1440) % 7`).

### Roads

`RoadNet` turns the map's road polylines into **lanes** (one per direction, offset to the right) and **connectors** through junctions. Each junction has a control: none, stop, roundabout, or signal. A signal junction gives each approach in turn a green then a yellow, and ends every cycle with an all-red walk phase for pedestrians. `routeDrive` runs A* over lanes and connectors; `routeWalk` follows the pavement and crosses at junctions. Both return a polyline, a length, an estimated time and the number of lights on the way.

### Vehicles

- **`catalog.ts`** describes every vehicle as data: body shape, doors, lids, lamps, performance, paint palette and rarity. `pickVehicle` draws by rarity.
- **`physics.ts`** is a small rigid-body model. A sub-step loop at 120 Hz applies engine force, brakes, rolling and air drag, and a tyre model per axle with load transfer. The handbrake drops rear grip, so the tail slides; the player gets counter-steer help, AI drivers get none. Suspension is a spring per axis (heave, pitch, roll) driven by acceleration, tuned soft and bouncy. Collisions use oriented boxes, against static colliders and between vehicles, and report an `Impact` with normal and tangent speeds.
- **`Vehicle`** keeps fuel, health and condition. `hit` turns an impact into damage (scrapes are rate-limited, head-on hits count more, small knocks are ignored below 25 health) and decides the ending: wrecked, burning or exploded, never fire without fuel.
- **`Driver`** steers AI cars with a pure-pursuit controller along the lane polyline, picks a speed from the road type, curves ahead, the car in front and the light at the stop line, signals before turns and, when hit, waits and rejoins its route.
- **`VehicleSystem`** spawns parked cars from the map's parking spaces (each space has a stable record, so the same car is there when you come back) and traffic on lanes around the focus point, and despawns them out of range. It resolves collisions, turns impacts into sparks, dents, fire and explosions, and plays engine, skid, horn and siren sounds for the closest vehicles.

### People

`Population` builds residents from the map's homes. Each has a home, maybe a job with hours and work days, favourite places, and maybe a car on a home parking space. `schedule(resident, weekday)` is deterministic: the same weekday always gives the same plan, so routines repeat every week while days differ. Only residents near the player become **actors**: they walk along `routeWalk` (waiting for the walk signal), get into their car with the door animation, drive with a `Driver`, park at the destination and walk in. Residents far away exist only as their schedule, and their parked car is moved between their home and work spaces to match it.

### Crime and police

- **`Combat`** turns the attack key into a melee swing at the nearest person (or where you face), a shot towards the mouse (projected onto the ground with `IsoCamera.screenToGround`), or a thrown or placed explosive. The player's hit chance is generous; NPC gunfire uses the same code with a fairer one.
- **`Population`** gives every actor hidden health, a bravery value and a mood: calm, fight, flee, dive, thrown or dead. `hitPerson` hurts, `alarm` makes people nearby react, and the dead are kept in `deadUntil` for a game week (saved with the session).
- **`Wanted.report`** looks for witnesses with line of sight (or hearing, for loud crimes) and queues the call; certain crimes are known at once. Stars come from a running score, capped per crime. `update` runs the escape clock: it only advances while no officer sees you, faster when you are far from the last known position, hidden indoors or driving calmly.
- **`Police`** spawns units on lanes out of view, routes them with the ordinary `Driver` (with a speed boost and, at higher levels, permission to run lights), and switches to direct pursuit when they see you close by. Tactics per star level set the boost, lead, ramming, roadblocks, flanking and how hard the car assists the driver. Officers on foot are actors driven by `ctl` callbacks.
- **`Destruction`** listens to `VehicleSystem` for colliders hit above their break speed, hides the static prop or fence segment and animates a falling copy.

### Interiors

`shops.ts` gives every shop, store, diner, restaurant and bar a profile: category, hours, open days and stock. `Population` hires a crew for each and sets their shifts from the profile, so whoever stands at the till is a resident on their real schedule. Near the player, `Interiors` swaps the building's solid box for walls with a door gap (the door closes with the shop), builds the furnished interior (`InteriorModel`), puts the clerk on shift at the counter and lets in the regulars whose routine has them there. When you step inside, `setRoomCut` makes the city materials drop the building's roof and walls above waist height; the interior's own walls rise on the far sides so you never see into the empty shell next door.

### Homes, banks and heists

- **`homes.ts`** is pure data: which structures are homes, where the front door is, the home's tier (kind plus district wealth), its lock (tier and passes) and the loot table, counts and values.
- **`HomeModel`** builds a home's rooms and furniture from its seed with the shared `IKit` pieces, and places the loot meshes; **`HomeInteriors`** shows it near the player and opens the door. **`BankModel`** does the same for banks, and returns the guard posts, the vault spot and an `update` that sweeps the cameras.
- **`Burglary`** runs a break-in: the lock minigame at the door, witnesses and residents at home (`Wanted.report`), the owner who may come back, grabbing loot, and the cash-out at the door. `App.canSave` is false while it runs.
- **`Robbery`** runs an armed hold-up at a counter with the shared `HeistPanel`. `Interiors` raises the alarm, spawns bank guards (actors with a `ctl` that aims and shoots) and turns a gun-store clerk into a fighter. Crimes seen by a bank's cameras are certain.

### Shop screen

`ShopScreen` is an ordinary screen fed with `ShopEntry` items; `Sandbox.shop` builds them from the shop's stock or, at the car lot, from `dealerStock`. The numbers come from `shopStats.ts` (pure, so tests read the same values). `Preview3D` is a small separate WebGL renderer that spins a weapon mesh or a `VehicleView` on a stand.

### Motorcycles

Bikes are ordinary vehicles with `cls: 'moto'` and `track: 0`, so `wheels.ts` gives one centred wheel per axle and the suspension leans the body into the turn instead of rolling it out. `MotoModel` builds the geometry. `VehicleView.setRider` sits a `CharacterModel` in the `ride` pose for AI riders; for the player, `Sandbox.placeRider` blends the character from the kerb to the seat as `PlayerVehicle.mountK` goes from 0 to 1, and back when getting off.

### Transit
`src/world/transit/` holds the bus network (`TransitNet`: lines, stops, routes joined with `routeDrive`), `BusService` (timetable, spawning, dwell, boarding, riding) and `TaxiService` (call, pick up, destination, trip, drop-off). The pure parts (fares, timetable windows, trip planning) live in `src/data/transit.ts`. Vehicles run by a service are flagged `service` so the traffic system does not cull them.

### Trunks and workshops
`src/data/trunk.ts` holds the trunk rules (slots per model, transfers, what is lost on arrest). `src/data/tuning.ts` is the single source for workshop parts: `applyTune` turns a stock spec and a `Tune` into the spec a car drives and renders with (power, top speed, braking, grip, mass, rims), so physics, model cache key, sound and pops all read it. `src/world/garage/Garage.ts` places the mechanics and opens the garage, which reuses `ShopScreen`. Tunes are saved per vehicle in `SavedVehicle.tune` and sanitised on load.

### Touch
`src/ui/hud/TouchControls.ts` overlays a stick, buttons and pedals. It feeds `Input` as gamepad buttons (`virtualButton`) and axes (`input.touch`), so every system treats it as a pad; the `touch` device switches hints and aiming.

### Story and missions

- **Missions are data.** `src/data/missions.ts` lists chapters and missions; each mission is a list of `StepDef`s (goto, talk, call, car, chase, race, rob, burgle, fight, collect, fly, prison, heist, fade and more). Dialogue lives in `src/data/story.ts`. Places are named in `src/world/missions/places.ts` and resolved against the generated city by kind and sign, so the story survives map changes.
- **`MissionRunner`** shows start markers for the missions you can take, rings for phone missions, runs the active mission's `Step` objects (`steps.ts`), publishes the objective to the HUD, takes checkpoint snapshots (cars, cast, position) and handles fail, retry and give up. Missions are never saved half-way: saving is blocked while one runs and loading clears it.
- Steps reuse the game's systems: chases and races drive the ordinary `Driver`, robberies and burglaries listen for `crime:robbed` / `crime:burgled` on the session bus, flights use `AirSystem.stage`. Improving those systems improves the missions.
- **Pocket levels.** The prison and the vault are built out at sea, away from the city, from `StealthArea` (`Stealth.ts`): walls with door gaps, doors, hiding spots, guards with patrols, vision cones and a suspicion meter, and sweeping cameras. While a level is active the sandbox moves the player with the level's own collision.
- **Economy.** `src/data/businesses.ts` holds the properties and the daily payout rule; `MissionRunner` pays out, and the phone's Property app buys. Respect and ranks come from finished missions.

### Homes and garages

- **`realEstate.ts`** (pure) picks which empty homes are for sale and prices them; **`resale.ts`** prices a used car by its condition.
- **`garageGeom.ts`** gives each house and mansion garage its box, door and bays. `Buildings` builds the garage hollow, and `CityData` adds a collider for each door.
- **`Homes`** (`src/world/homes/`) owns the roller doors, which are built near the player and opened, forced or closed. It also handles the FOR SALE signs, the front-door prompts, buying, delivering a bought car into a free bay, and titles for cars parked in your bays. It feeds the phone's Homes and Garage apps. `Burglary.skip` keeps homes for sale and owned homes out of burglary.
- Owned and titled vehicles are saved by `GameSession` with their position and state, and never despawn.

### Rally

- **`track.ts`** (pure) defines the island (Cinder Isle), its west gate and the stage: a Catmull-Rom loop sampled every 2 m, with `nearest`, `along`, grid slots and sectors.
- **`RallyWorld`** builds the island scenery, adds its land to `CityQuery` (`addLand`) and its colliders.
- **`RallyRace`** runs a race: grid, countdown, progress with anti-cut, sector splits, laps, results, and the bot drivers (pure pursuit, corner speeds from curvature, recovery, rubber band).
- **`RallyPark`** ties it together: the desk and pad open `RallyScreen`, a `surfaceHook` on `VehicleSystem` gives gravel, verge and grass their grip, fees and prizes are paid, records go to `session.data.rally`, and `RallyHud` draws the race. Story missions use `startStory` through the `rally` step.

### Airport and flights

- **`schedule.ts`** (pure) is the timetable: shuttle departures from both ports, scenery departures, flight statuses against the clock, ticket validity.
- **`route.ts`** (pure) builds each flight as a list of legs (push, taxi, roll, climb, final, rollout) along sampled tracks with rounded corners. `Flight` moves along them with speed limits from braking distance and corner grip, holds short until the runway is clear, and waits behind aircraft that are in the way.
- **`Airport`** runs the terminal: it spawns each departure's aircraft at its gate before boarding and runs the flight when the doors close. It also handles the desks (dialogues), the boarding pass, the security arches and barriers, the gate scan, jetway doors, staff and guards, the flight boards and the FIDS overlay, boarding as a passenger (`AirSystem.ride`) and getting off on arrival, and hijacking (`AirSystem.takeControl`).
- **`AirDefense`** flies two fighters with the normal flight model and a simple pilot. They climb, join, escort, warn, then attack: bursts with tracers that hit engines (`AirSystem.hitEngine`), with a hit chance that drops as you jink, fly low or open the range. A damaged engine loses thrust, pulls the aircraft towards its side, smokes and burns.

### GPS

`Gps.plan` routes to the waypoint by car or on foot and builds cues from the turns. `update` tracks progress along the route, recalculates after the player strays, and calls out turns at fixed distances. The HUD shows the next turn, distance, time, arrival time and lights left; the map shows both estimates.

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
- the road network, junction lights and routing,
- vehicle catalogue rarity, driving physics, fuel, damage outcomes and repairs,
- resident schedules, the GPS and the weather chain,
- the lock minigame, wanted levels and escapes, vehicle value, weapons as items, shop hours, staff shifts and the counter dialogue,
- home tiers, locks and loot, robbery payouts and goods, shop-screen stats and prices, the dealer's stock, and motorcycle wheels and rarity,
- session logic and save sanitising (saved vehicles included),
- persistence,
- settings merging,
- data integrity (dialogue graphs, unique ids, default bindings without conflicts).
