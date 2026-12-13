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
  { id: 'move', title: 'Getting Around', body: 'Use {moveUp} {moveLeft} {moveDown} {moveRight} to walk around Solmera Bay.', completeOn: 'tut:moved' },
  { id: 'sprint', title: 'Sprinting', body: 'Hold {sprint} while moving to sprint. Watch your stamina bar under the minimap.', completeOn: 'tut:sprinted', highlight: '.hud-vitals' },
  { id: 'camera', title: 'Camera', body: 'Press {cameraLeft} / {cameraRight} to rotate the view. Use {zoomIn} / {zoomOut} to zoom.', completeOn: 'tut:camera' },
  { id: 'talk', title: 'Talking', body: 'Walk up to Marisol (the marker by the taco truck) and press {interact} to talk.', completeOn: 'dialogue:start', highlight: '.hud-objective' },
  { id: 'objectives', title: 'Objectives', body: 'Your current objective is always shown on the right. Markers point the way on the minimap.', completeOn: 'never', timeout: 8, highlight: '.hud-objective' },
  { id: 'pickup', title: 'Picking Up', body: 'Hold {interact} near an item to pick it up.', completeOn: 'item:pickup' },
  { id: 'inventory', title: 'Inventory', body: 'Press {inventory} to check what you are carrying.', completeOn: 'hub:inventory' },
  { id: 'map', title: 'The Map', body: 'Press {map} to open the map. Place a waypoint with Enter or a click.', completeOn: 'map:waypoint', highlight: '.hud-minimap' },
  { id: 'phone', title: 'Your Phone', body: 'Press {phone} to take out your phone. Messages, contacts and more live here.', completeOn: 'phone:open' },
  { id: 'pause', title: 'Pause & Save', body: 'Press {pause} to pause, save your progress or change settings at any time.', completeOn: 'pause:open' },
];
