/**
 * Interactive tutorial steps. Text tokens like {moveUp} are replaced with the
 * player's current key bindings at display time, so rebinding is respected.
 */
export interface TutorialDef {
  id: string;
  title: string;
  body: string;
  /** Event (from the game bus) that completes the step. */
  completeOn: string;
  /** Optional auto-complete after N seconds (information-only steps). */
  timeout?: number;
  /** CSS selector of a HUD element to spotlight. */
  highlight?: string;
}

export const TUTORIALS: TutorialDef[] = [
  {
    id: 'goal',
    title: 'Your Goal',
    body: 'Your brother Nico has vanished. Follow the objective on the right: first, find Dez at the garage in the Flats. The yellow marker on the minimap shows the way.',
    completeOn: 'never',
    timeout: 12,
    highlight: '.hud-objective',
  },
  { id: 'move', title: 'Getting Around', body: 'Use {moveUp} {moveLeft} {moveDown} {moveRight} to walk around Solmera Bay.', completeOn: 'tut:moved' },
  { id: 'sprint', title: 'Sprinting', body: 'Hold {sprint} while moving to sprint. Watch your stamina bar under the minimap.', completeOn: 'tut:sprinted', highlight: '.hud-vitals' },
  { id: 'camera', title: 'Camera', body: 'Press {cameraLeft} / {cameraRight} to rotate the view. Use {zoomIn} / {zoomOut} to zoom.', completeOn: 'tut:camera' },
  { id: 'objectives', title: 'Objectives', body: 'The box on the right always tells you what to do next, and how far away it is. If you get lost, read it again.', completeOn: 'never', timeout: 9, highlight: '.hud-objective' },
  { id: 'map', title: 'The Map', body: 'Press {map} to open the map. Place a waypoint with Enter or a click, and the GPS will guide you there.', completeOn: 'map:waypoint', highlight: '.hud-minimap' },
  { id: 'talk', title: 'Talking', body: 'Walk up to someone with a marker over their head and press {interact} to talk. Missions start this way.', completeOn: 'dialogue:start', highlight: '.hud-objective' },
  {
    id: 'steal',
    title: 'Stealing a Car',
    body: 'Walk up to a parked car and hold {interact}. A lock appears: tap {interact} when the moving marker is in the green. Red resets it. Cheap cars are easy, sports cars are hard.',
    completeOn: 'vehicle:enter',
  },
  {
    id: 'drive',
    title: 'Driving',
    body: '{moveUp} accelerates. {moveDown} brakes, and holding it reverses. Steer with {moveLeft} / {moveRight}. {handbrake} is the handbrake for tight turns, {horn} is the horn.',
    completeOn: 'never',
    timeout: 14,
    highlight: '.hud-vehicle',
  },
  { id: 'exit', title: 'Getting Out', body: 'Press {interact} to get out. Cars stay where you leave them. Bought cars are yours for good.', completeOn: 'vehicle:exit' },
  {
    id: 'wanted',
    title: 'Wanted Level',
    body: 'Crimes seen by witnesses earn stars. With stars, the police hunt you: break their line of sight and stay hidden until the stars fade. Hide before you go back to a safe place.',
    completeOn: 'never',
    timeout: 12,
    highlight: '.hud-wanted',
  },
  { id: 'pickup', title: 'Picking Up', body: 'Hold {interact} near an item or a search spot to pick it up.', completeOn: 'item:pickup', timeout: 20 },
  { id: 'inventory', title: 'Inventory', body: 'Press {inventory} to check what you are carrying.', completeOn: 'hub:inventory' },
  {
    id: 'phone',
    title: 'Your Phone',
    body: 'Press {phone} to take out your phone. Contacts call you with work, and apps let you call a taxi, buy a home or check your garage.',
    completeOn: 'phone:open',
  },
  { id: 'pause', title: 'Pause & Save', body: 'Press {pause} to pause, save your progress or change settings at any time.', completeOn: 'pause:open' },
];
