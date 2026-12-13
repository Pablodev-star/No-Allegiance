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

## Phase 3: Driving and city simulation ✅ (current)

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

## Phase 4: Crime, combat and police

- Melee and ranged combat, cover, lock-on
- Wanted levels (the HUD stars come alive), police response with the Phase 3 police cars, chases, escapes
- Fighting and robbing pedestrians; car alarms
- Buying vehicles, garages and radio stations
- Character animation: run, jump, climb, fall, ragdoll-lite
- Three families: territory, reputation and turf wars
- Heists and street crime

## Phase 5: Missions, economy, progression and saves

- A story campaign across the three families, with branching allegiances
- Side jobs, contacts and phone-driven missions
- Economy: income, businesses, properties, shops and clothing stores
- Skills and progression, achievements, extended save data and migrations

## Phase 6: Expansion and polish

- Seamless interiors, with no loading screens, for houses, shops and other buildings (they are already built at real scale)
- Large sites on their reserved plots: Solmera International Airport and St. Agnes Medical Center
- Boarding and driving the moored boats, and planes at Cutter Field
- Full controller support and remapping, UI prompts per device
- Performance pass: instancing, culling, worker offloading
- Content expansion, balancing, juice and effects
- Localisation-ready text, additional accessibility features
