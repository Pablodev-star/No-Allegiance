# Roadmap

No Allegiance is built in six phases. Each phase ships a complete, working game that the next phase builds on.

The goal is not to be a cheaper version of the genre's giants. The goal is a game that is **fun, addictive and long**, with arcade pacing, dramatic moments and a strong visual identity.

## Phase 1: UI and first experience ✅

- [x] Main menu: Continue, New Game, Saved Games, Settings, Credits, over a live 3D city with a cinematic camera and changing weather and time of day
- [x] Character creation and customisation (identity, origin perks, body, face, hair, outfit, extras)
- [x] Intro cinematic
- [x] Interactive tutorial that follows your rebound keys
- [x] HUD and pause menu
- [x] Inventory, map, phone and mission log (functional placeholders)
- [x] Graphics, controls (rebinding), audio and accessibility settings
- [x] Notification, dialogue and interaction systems
- [x] Reusable UI architecture (screen stack, focus navigation, components)
- [x] Save slots, autosave and Continue
- [x] Placeholder city, pixel renderer without shimmer, cut-aways
- [x] Repository setup: docs, CI and GitHub Pages deploy

## Phase 2: The map ✅

- [x] A hand-laid Solmera Bay with an irregular road network instead of a grid
- [x] Eleven districts that each look different: town, beach strip, harbour, lighthouse point, island estates, suburbs, highway strip, trailer flats, farms, airfield and a reserved airport site
- [x] Low-rise buildings at real scale (shops, gas stations, diners, bars, hotels, a mall, a school, houses, mansions, farms) that never block the view for long
- [x] Landmarks: lighthouse, beaches, pier with Ferris wheel, harbour and marina with boats, a small airfield with runway and taxiways
- [x] Thousands of instanced decorations, fences, utility wires and a layered ground
- [x] Large plots kept free for the international airport and the hospital

## Phase 3: Driving and city simulation ✅

- [x] 26 original vehicles with detailed models, several paint colours each and weighted rarity (two rare supercars)
- [x] Arcade driving physics with per-wheel suspension, weight transfer, handbrake drifts, tyre smoke and skid marks
- [x] Automatic lights: headlights, brake and reverse lights, turn signals; sirens on police cars and the ambulance
- [x] Engine on and off, fuel use, running dry, and refuelling at gas stations by talking to the attendant
- [x] Vehicle damage: dents, scrapes, crashes, fire and explosions; driver injury; NPC cars repaired after a game day
- [x] Stealing parked cars, with door animations for everyone who gets in or out; opening trunks and hoods
- [x] A lane-level road network with working traffic lights, queues and walk signals
- [x] AI drivers on the same physics as the player
- [x] Residents with weekly routines (work, shopping, beach, pool, evenings out), many with their own cars
- [x] GPS navigation for walking and driving, with time, arrival time, traffic lights and turn call-outs
- [x] Weather: gusty wind, wind-driven rain and litter, thunderstorms with lightning, weather that changes naturally

Radio stations, garages and the character animation work (run, jump, climb, fall, ragdoll-lite) moved to Phase 4.

## Phase 4: Crime, combat and police ✅

- [x] Melee on one key (random slap, punch or kick) and ranged weapons aimed with the mouse
- [x] Eleven weapons with their own models, a slow-motion weapon wheel, clips, reloading and ammo in the inventory
- [x] Hidden health per person; people fight back or flee; death, bodies that fade, and a return to routine a week later
- [x] Pedestrians dive away from fast cars; hits hurt by speed and angle
- [x] Wanted stars that need a witness, with caps per crime, and escapes by distance, hiding and changing cars unseen
- [x] Police that escalate from one patrol car to a five-star swarm with roadblocks, ramming and flanking; arrests that load the last save
- [x] Breakable fences, lamp posts, benches, bins and hydrants
- [x] A lock-picking minigame that scales with the car's value, and carjacking
- [x] Harder drifting, a camera that follows the car's heading, and cars that keep their momentum when hit
- [x] Walk-in shops, diners and bars with no loading: opening hours, clerks on real shifts, buying through dialogue

Moved on: cover, lock-on, car alarms, robbing pedestrians, garages, radio stations, the new character animations (run, jump, climb, ragdoll-lite), the three families and heists. These come in Phase 5 alongside the story, (shop robbery, buying vehicles and the shop UI arrived in Phase 4.5).

## Phase 4.5: Heists and two wheels ✅

- [x] Furnished interiors for every home, varied by kind, size and district
- [x] Bank interiors, each different: lobby, teller counter, corridors, office, vault, cameras and guards
- [x] Burglary: lock minigame at the door, witnesses, a resident at home, the owner coming back, loot fenced at the door, no saving mid-job
- [x] Armed robbery of shops and banks, always reported
- [x] A new animated shop screen with 3D previews and stats, and a car lot that sells vehicles
- [x] Motorcycles: three bikes with lean, NPC riders, parked bikes, theft and new mount and dismount animations

## Phase 4.6: Getting around, workshops and phones ✅

- [x] Touch controls, responsive menus and a better gamepad
- [x] Trunk storage with visible cargo
- [x] Buses: two models, lines, stops, timetables, GPS by bus, boarding and riding
- [x] Taxi from the phone with a map destination and price
- [x] Map search by kind of place, wider zoom, building names
- [x] Workshops: repair, paint, engine, exhaust, wheels, brakes, performance changes, pops and flames
- [x] Buildings that blocked roads moved; bots honk; loading a save clears world changes

## Phase 5: The story ✅

- [x] A new six-chapter story with main missions and side jobs, free roam between them
- [x] Mission framework: data-driven steps, checkpoints, fail and retry, phone calls, chapter cards
- [x] Prison break by stealth in a modelled prison; a stealth bank vault heist
- [x] Chases, races, flying missions, robberies, burglaries and fights inside the story
- [x] Businesses with daily income, respect and street rank, Jobs and Property apps
- [x] Aircraft: seven planes and a police helicopter, arcade flight, doors and gear
- [x] Police: delayed reports, distant units, harder escapes, door-aware officers
- [x] Fixes: bus doors, taxi map and taxi time limits

Moved on: branching allegiances between the three families, clothing stores, skills and achievements. These come in Phase 6.

### Phase 5.5: Rally, homes and a longer story ✅

- [x] Gravel Point Rally Park: island, gravel stage, paddock, grandstand (moved to Cinder Isle in 6a)
- [x] Rally time trials and races against bots, race HUD, sector deltas, records and prizes
- [x] Homes for sale, the Homes app, owned homes without minigames
- [x] Closed home garages with roller doors; forcing a garage to steal the car inside
- [x] Owned cars that keep their position and condition, delivery to your garage, the Garage app, selling cars
- [x] Story expansion: new main missions and side jobs, Rook and Rosa, story rally races
- [x] A clearer opening tutorial: the goal, stealing a car, driving, the wanted level
- [x] Richer bar and café interiors
- Later: a tow truck that takes your abandoned cars to the impound; customising your home

## Phase 6: Expansion and polish (current)

### Phase 6b: Combat overhaul ✅
- [x] GTA-like wanted stars (a few shots = one star; extreme crimes = five)
- [x] Directional vehicle damage: tyres, windows, bodywork, driver; handling changes; driverless cars coast
- [x] Drive-by shooting with one-handed guns
- [x] Shooting aircraft: aim-up, rotor snap/bend, engines, falling wrecks
- [x] Dramatic explosions with glare / adaptation / afterimage
- [x] Fixes: shop clerk respawn, death reloads the save, smooth lights, helicopter spotlight

### Phase 6a: The archipelago and Solmera International ✅

- [x] Fixes: hold-ups and walking into shops, endless stolen cars, sinking and invisible walls off the old map edge
- [x] 911 callers take out their phone and dial; victims can't call mid-beating; killing a caller cuts the call
- [x] A 5 km world with seven islands, real coastlines and a tiled world map
- [x] The rally park moved to Cinder Isle, reached by air
- [x] Solmera International: runway, apron, jetways and a terminal with a modelled interior
- [x] Timetable, flight boards, ticket desk, boarding pass, security lanes with metal detectors, gate scan
- [x] Real shuttle flights to Port Aurelia: pushback, taxi, runway hold, take-off, approach, landing, taxi-in
- [x] Hijacking, with two fighters that escort and then shoot out your engines
- Later: flights to the other destinations, aircraft interiors, a pushback tug, more on each island

### Still to come

- Seamless interiors for the remaining buildings (shops, diners and bars got theirs in Phase 4, homes and banks in Phase 4.5)
- St. Agnes Medical Center on its reserved plot
- Boarding and driving the moored boats
- Branching allegiances, clothing stores, skills and achievements
- Deeper robberies, races and stealth (the story's missions pick these up as they are)
- Full controller support and remapping, UI prompts per device
- Performance pass: instancing, culling, worker offloading
- Content expansion, balancing, juice and effects
- Localisation-ready text, additional accessibility features
