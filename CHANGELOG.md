# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.7.0] — Phase 6b: Combat overhaul

### Added
- Directional vehicle damage on every car, truck and bike. Where you hit matters: a bullet in a tyre punctures it, a bullet in a window shatters it (cracked glass you can see, with a breaking sound and shards), and a bullet in the bodywork only dents it. Police fire at your car with the same rules.
- Flat tyres change the handling: grip falls on that axle, the car drags and pulls towards the flat side and the top speed drops. Two flats on the same side swing the car hard towards that side, and it blows up on its first real knock. Broken windows slow the car a little (the windscreen most) and let a draught push it.
- Shooting a driver through a broken window hurts or kills them from outside. A dead driver leaves the car rolling: it keeps its steering and coasts on until it hits something.
- Bodywork damage depends on the weapon: a pistol takes a long time to wreck a car, heavy rounds and blasts do it quickly, and a battered car can catch fire and explode.
- Drive-by mode (B by default): lean out of the nearest window and shoot while you steer. One-handed guns only (pistol, revolver, SMG).
- Shoot aircraft: put the cursor on a helicopter or plane and the bullet flies up to it. The part you aim at counts: hit a helicopter's rotor and it breaks off, or bends and shakes the machine out of control until it falls; shoot its tail rotor and it spins; hurt the body and it burns and explodes in the air. A plane that loses a second engine drops out of the sky. Falling aircraft trail fire and blow up depending on the height and where they land.
- Much bigger explosions: layered fireball, ground shockwave, climbing smoke column, embers and a long-lasting light. A car, a tanker and a plane are different sizes. Near a blast the screen shows glare, loss of colour as your eyes adapt, a fading afterimage and colour fringing (reduced by the reduce-flashing setting).

### Changed
- Stars are much closer to GTA V: a few shots or knocking things over is one star at most. Two stars for killing someone, hurting a cop, or blowing something up; three for killing a cop or robbing a shop; four for a bank robbery; five only for extreme things like hijacking a plane.
- Dying now loads your last save instead of jumping six hours ahead; damaged cars come back as they were saved.
- Lights (cars, street lamps, beams) are smooth instead of pixelated, like the character highlight.
- The police helicopter now flies behind you and always keeps its searchlight on you.

### Fixed
- Killing a shop clerk no longer makes a new one appear at once.

## [0.6.0] — Phase 6a: The archipelago and Solmera International

### Added
- A bigger world: the map is now 5 km across, with more sea around the bay and seven new islands of different sizes, all smaller than the main island. Westreach is joined to Verde Valley by a bridge. Port Aurelia, Cinder Isle, Mosswood, Fort Bell Cay, Coquina Cay, Gilded Cay and Pelican Rock can only be reached by air. Each has something of its own: a lighthouse, a ranger station, a grass strip and more.
- Solmera International Airport on Westreach, well away from Cutter Field. It has a 880 m runway, taxiways, an apron with six jetways, and a terminal with a modelled interior you walk into: check-in hall, info desk, café, duty free, security lanes, departure lounges, gate desks and jetways.
- Flights: Solmera Air flies a shuttle between Solmera International and Port Aurelia's regional airport every two hours each way. Other airlines' departures fill the boards but are scenery for now: they show as fully booked and their planes leave without you.
- Working flight boards in the hall and at every gate: times, destinations, gates and statuses (check-in, boarding, final call, gate closed, departed, cancelled) that follow the game clock.
- Buying a ticket: the check-in agents sell a boarding pass ($140) for the next shuttle. It goes into your inventory and expires once its gate closes.
- Security: the lane barriers only open with a valid boarding pass. Walk through an arch carrying a weapon and it beeps: two stars, guards come for you, and more stars if you keep going airside or into a jetway.
- Boarding: the gate agent scans your pass at your gate and the door opens. Walk down the jetway, which has its own interior, and board at the aircraft door.
- Real flights: the airliner pushes back, taxis, holds short while the runway is busy, takes off, flies to the other island, lands, taxis to its stand and lets you off. Nothing is skipped: the aircraft really travels, and other airliners use the same runways and taxiways at the same time.
- Hijacking: reach the aircraft door with a weapon and you can board or hijack. Hijacking gives five stars at once; the plane is pushed back and then it's yours to fly. Two fighters take off from Cutter Field, join up one on each side, warn you over the radio and then shoot at your engines. A hit engine smokes, catches fire and loses thrust, and with both engines gone the airliner is very hard to control. Fly low and jink to make them miss; stay under 40 m for long enough, or last until they run out of fuel, and they give up. A hijacked airliner is yours to fly but it doesn't go into your garage.
- Cinder Strip, a grass strip on Cinder Isle, with a few cars parked by its shack so you can drive to the rally park once you land.

### Changed
- Gravel Point Rally Park moved to Cinder Isle, north of Cutter Field. The causeway is gone, so fly there. Story texts were updated to match.
- The world map is drawn in tiles on demand, so the larger map stays quick to open and zoom.

### Fixed
- Hold-ups: an open shop now always has someone at the till, so you can rob it with a gun or walk in with your fists. This was blocking a mission.
- Stolen cars no longer reappear in the space they were taken from, which gave an endless supply of the same car.
- Far-off areas no longer let cars sink or run into invisible walls: islands are real land in the map, with beaches, collision and ground height.
- 911 calls: a witness now takes out a phone, dials and puts it to their ear before the call starts (on a bike you can see it; in a car you can't). Someone you are beating or robbing can't call until you leave them alone, and killing a caller cuts the call off.

## [0.5.5] — Phase 5.5: Rally, homes and a longer story

### Added
- Gravel Point Rally Park: an island east of Palmcrest, reached by a causeway off Harbor Road. It has a 2 km gravel stage with six sectors, tyre walls, a grandstand, pit garages, a control tower and a race desk. Drive your own car there, with its parts and paint, and stop on the start pad or talk to the desk.
- Rally events: a solo time trial or a race against up to five bot drivers, with 1 to 5 laps and a Club or Pro class (entry fee and prize money). The new race HUD shows position, lap, lap clock, last and best laps, a live delta against your record at each sector, a leaderboard and start lights. Lap, race and sector records are saved. Press R to put the car back on the stage. Turning back, or cutting across the grass, doesn't count.
- Homes for sale: some empty houses and a mansion in each district carry a FOR SALE sign. Buy them from the new Homes app on the phone. A home you own opens without a minigame: no loot, no stars.
- Garages: houses and mansions now have a closed garage with a roller door. Cars can be parked outside or locked inside. To steal a car from someone else's garage you have to force the door first, with the lock minigame. Your own garage opens by itself as you drive up.
- Owned cars: cars you buy are delivered into a free bay of one of your garages. Cars parked in your garages become yours for good. Your cars keep their exact position, damage and fuel wherever you leave them, even outside.
- Garage app: see every car and bike you own, grouped by home, with their condition and fuel. Take one out, find it on the map, or sell it for about half its value, depending on its condition.
- A longer story: new main missions (Dez's Lesson, Word on the Street, Dust Off, Pink Slip) and side jobs (Repo Season, Cold Chain, Club Night). Meet Rosa Quintero at the harbour tavern and Rook Varela, Halloran Development's rally driver. Find out how Nico raced at Gravel Point as the "Night Owl" and lost his car, and win it back in a pink-slip race. Story races can be against a target time or a named rival.
- A clearer opening: the tutorial now tells you what your goal is, then teaches stealing a car (the lock minigame), driving, getting out and the wanted level. Dez teaches you to steal a car in a new first mission.

### Changed
- Bars, cafés and restaurants have more detailed interiors: beer taps, bottles, round stools, a jukebox, barrels, a full pool table, an espresso machine, pastry cases and plants.

### Fixed
- The "Picking up" tutorial step could never finish.
- The prologue title card read "Prologue: Prologue".

## [0.5.0] — Phase 5: The story

### Added
- A brand new story in six chapters, from a prologue to the endgame: arrive in Solmera Bay, work for Dez Okafor's garage, get scammed, rob, race and fly for Nina Voss and Kiki Lau, go to prison, plan the Bluefin bank job with Augusto Ortega and find out who you can trust. Each chapter opens with its own title card.
- Main missions that move the story on and side jobs (export cars, a bail skipper, night races, a harbour sprint, a school run and pizza deliveries) that unlock as you meet people. Between missions you are free to roam; yellow markers show who has work, and some jobs only start at certain hours or with a phone call.
- Mission types built from reusable steps: drive somewhere, talk, take a call, steal or collect a car, chase and ram a car off the road, race rivals through gates, hold up a shop, burgle a house, collect an item, fight a crew, lose the police, fly through rings and land, pay, and full-screen story cards. Later work on robberies, races and stealth will improve these missions without rewriting them.
- Checkpoints, fail reasons and Retry / Give up. Saving is paused while a mission runs. Story cars and characters are kept in the world while a mission needs them.
- Prison: arrested by the story, you wake up in a modelled cell block on Gull Island at 1:40 a.m. with no belongings. Escape by stealth through the cell block, laundry, offices and loading bay: guard patrols with vision cones and a detection meter, a security camera, lockers to hide in, a guard to pickpocket, a vent and a keycard. You can't leave until you are out; getting seen sends you back to the last checkpoint. Your property bag is waiting outside.
- The Bluefin vault: pick the alley door at night and get through the service corridor, security office (loop the cameras), lobby and vault corridor to the vault without being seen. Grab the cash carts and the deposit box, then get away from a four-star alert.
- Businesses: seven properties go on sale as the story reaches them. Each pays its takings every morning at 6:00.
- Street rank: missions earn respect and a rank, from Nobody to Legend of the Bay.
- Phone apps: Jobs (what you can do now, with a map waypoint), Property (buy and find businesses) and a new Bank page with your rank, respect and income. Contacts appear as you meet people.
- Aircraft: a biplane, a light four-seater, a seaplane, a private jet, a twin-engine airliner, a heavy cargo jet and a fighter, plus a police helicopter that joins high-star pursuits. Arcade flight with take-off, landing, stalls, splashes and crashes; animated doors and landing gear. The smaller planes are at Cutter Field and the marina; the airliners and the fighter wait for the international airport. Stealing an aircraft brings a lot of stars.

### Changed
- The old prologue was removed; you start with less money and without a gun.
- The police take longer: people need 5 to 10 seconds to call a crime in, and units arrive from further away, but they chase harder and the escape clock is slower. You need to stay out of sight longer or hide better.
- The journal lists the story by chapter, with locked chapters hidden, and every step of a mission.

### Fixed
- The police no longer give up on you after a mansion burglary: officers on foot use doors instead of walking into walls.
- Bus doors open and close at stops instead of staying open.
- The taxi destination map is no longer empty, and taxis leave if you don't get in or pick a destination in time.

## [0.4.6] — Phase 4.6: Getting around, workshops and phones

### Added
- Mobile and touch: a floating stick, action buttons, gas and brake pedals, handbrake, horn, lights and engine buttons, camera rotation and Map / Bag / Phone / Pause shortcuts appear as soon as the screen is touched. Menus get a Back button, and dialogue an OK button. Pinch to zoom the map. Menus, the shop, trunk, workshop and map were made responsive for phones in landscape and portrait; on narrow screens a Find button opens the map's search, GPS and bus lines as a sheet.
- Gamepad: a flick of the right stick turns the camera a quarter turn; aiming and hints follow the last device used.
- Car trunk: store and take items out of a vehicle's trunk, with each model having its own capacity. Items show up inside the open boot (or on a pickup's bed). A destroyed car takes its trunk with it; getting arrested costs you your bag but not the trunk.
- Buses: two new models (a single-section city bus and a two-section articulated bus joined by a bellows), six lines with timetables (including a night line), bus stops with shelters and waiting people, and bots boarding and alighting. Press the prompt at a stop, pay the fare and ride along; get off at the next stops through the rear doors. The map draws the lines, stops and live buses, and the GPS plans a trip by bus, with a change if needed.
- Taxi: call one from the phone. It drives to you with its hazards on while stopped, lets you in, and lets you pick a destination on the map with the price shown. Pay, and it drives itself following the rules of the road, then stops at the destination and lets you out.
- Map: search for a kind of place (food, shops, car dealers, workshops, banks, airport, bus stops and more) or by name, zoom out much further, and building names appear on the map when you zoom in.
- Workshops: a new high-quality workshop building in the oldtown, flats and Route 9, with a mechanic outside. Bring your car or bike close and talk to them: repair it (priced by its damage), respray it in its colours, or fit an engine, exhaust, wheels and brakes. Parts change weight, power, top speed, braking, grip and sound, show on the model and are saved with the car.
- Much more detailed engine bays that vary by car and by engine, visible under the hood.
- Exhaust pops and flames: sporty cars pop when you lift off the throttle; the sport exhaust adds pops to any car and the race headers spit flames.
- Bots honk when someone cuts in front of them and they have to brake hard.

### Fixed
- Buildings and houses that sat in the middle of a road were moved off it.
- Loading a save (for example after being arrested) now clears everything you changed in the world: stolen cars, wrecks and police cars no longer carry over.

## [0.4.5] — Phase 4.5: Heists and two wheels

### Added
- Furnished interiors for every home: houses, bungalows, cottages, farmhouses, trailers and mansions. Layouts, rooms, palettes and furniture vary from home to home, and richer districts get better furniture.
- Banks with full interiors, each one different: a marble lobby with queue ropes and waiting chairs, a teller counter behind glass, a staff corridor with a barred door, a manager's office, and a vault with a round door, safe-deposit boxes, a cash cart and gold bars. Sweeping CCTV cameras with blinking lights, and armed guards at their posts.
- Burglary. At the front door of a home that isn't yours, hold Interact to break in. It uses the car lock minigame, harder and with more locks on pricier homes and mansions. Anyone who sees you can report it, and a resident at home always does. With nobody home and nobody watching, nothing happens.
- Inside, grab cash, wallets, watches, rings, bracelets, necklaces, jewellery boxes, laptops, consoles and cameras. Jewellery is more common in expensive homes; some mansions have gold bars and a small wall safe to crack. There is no timer, but people walk past and the owner may come home.
- Leave by the front door and the door is shut behind you: everything you took is fenced for cash and the game saves again. From the moment the break-in starts, the game does not save. Once the door is closed, being seen no longer counts.
- Shop robbery. Draw a gun at a counter and hold Rob. The clerk empties the till while your gun stays on them. Always reported. Gun stores may fight back; jewellers and the car lot pay more; tills take three days to refill.
- Bank robbery: the alarm goes off as soon as you start, the guards draw, the cameras put you on record, and the vault money is the best payout in town.
- A new shop screen for every counter, replacing the dialogue menu (the clerk still greets you and says goodbye). It shows a rotating 3D preview of each weapon or vehicle, animated stat bars (damage, rate, range, clip; or top speed, acceleration, handling, consumption, tank and seats), category tabs, an animated wallet and a SOLD stamp. Works with keyboard, mouse and gamepad.
- The used car lot sells cars and bikes. A bought vehicle is waiting in a nearby space with a full tank, marked on the map.
- Motorcycles: the Kaido Zephyr 600 (sport), the Halberd Drifter (cruiser) and the Brennan Putter 125 (scooter), each with its own detailed model. They lean into corners, turn up parked and in traffic with a rider (cars are still far more common), and can be stolen, or knocked off when the rider is stopped. New animations for getting on and off.
- New crimes: attempted burglary, burglary, robbery and bank robbery.

### Changed
- The owner of a home that is being burgled may already be walking nearby, and comes straight back.

## [0.4.0] — Phase 4: Crime, combat and police

### Added
- Fighting on foot: one attack key throws a random slap, punch or kick at whoever is nearest, or where you face.
- People have hidden health that varies a little from person to person. Hit them and they fight back or run, depending on how brave they are and on whether you are in a car or armed.
- Death: people fall with an animation, lie there for a while, then fade out. A week of game time later they are back in their routine as if nothing happened.
- Pedestrians dive out of the way of fast cars, towards the nearest side. A hit still hurts, depending on speed and on where they were struck, and can kill.
- Weapons, all with their own voxel models: fists, ball bat, knife, pistol, revolver, SMG, pump shotgun, assault rifle, sniper rifle, dynamite and TNT charges. Guns aim at the mouse, with generous hit chances for the player and fairer ones for NPCs. Clips, reloading and ammo live in the inventory.
- A weapon wheel (hold `C`) that slows time while it is open.
- A new game starts with a basic pistol and a few rounds; older saves get them too.
- Wanted stars. Crimes only count if someone notices: a passer-by, the owner, the victim, a driver going past or the police. Witnesses call it in after a short delay. Each crime has its own star cap, so knocking down a lamp post is worth one star, a spree of vandalism two at most.
- Escaping: get away from the scene, out of sight, and the stars wear off over time (slower for worse crimes). Calm driving, changing cars unseen and hiding indoors all help; being seen resets the clock. The game cannot be saved while you are wanted.
- Police that scale with the stars: a few patrol cars that follow the rules at one star; faster, siren-on, light-running units at more; roadblocks ahead of you, flanking and boxing you in at four; at five, many units that drift, ram, dodge traffic and cut you off. Officers get out and run at you with long stamina, and they shoot at three stars or more.
- Being arrested: officers who reach you cuff you, and the last save is loaded, so anything gained while wanted is lost.
- Breakable street furniture: fences, lamp posts, benches, bins, hydrants (with a jet of water), signs and more topple when hit hard enough for what they are; otherwise the car stops and takes a little damage. Broken things count as vandalism and come back later.
- Car theft is harder: a lock-picking minigame with a moving marker. Tap in the green to open it, tap in the red to start again. Pricier cars have a smaller green, more red, a faster marker and sometimes two locks in a row. Being seen while picking is a crime too.
- Carjacking: walk up to an occupied car that is stopped or crawling and you pull the driver out and take it. Always reported, but no minigame. Expensive cars add a star, whether stolen quietly and seen, or carjacked.
- Walk-in shops, with no loading: every shop, store, diner, restaurant and bar has a furnished interior. Step inside and the roof and walls near the camera are cut away.
- Opening hours per kind of place, with an OPEN / CLOSED sign at the door; the lights go off when it closes, and if you are still inside you are shown out with a quick fade.
- Clerks are residents with real shifts: weekday and weekend crews, early and late. The one on shift stands at the till, and on their day off you might see them at the beach. Regulars drop in when their routine says so.
- Buying at the counter through dialogue choices, priced against your money: weapons and ammunition at the gun store and pawn shops, explosives at the fireworks store, snacks, drinks and bandages at marts, pharmacies, diners and bars.
- New sounds: punches, slaps, gunshots per weapon, ricochets, reloads, screams, a radio squawk when the police are called, cuffs, the lock minigame and purchases.
- New controls: attack (`F` / left mouse), weapon wheel (`C`), reload (`Z`), with gamepad buttons.

### Changed
- Driving: drifting takes more than a normal turn now, for you and for AI drivers.
- While driving, the camera slowly turns to follow the car's heading instead of being rotated with `Q` / `R`.
- Cars that are hit keep their momentum and slide on instead of stopping dead.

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
