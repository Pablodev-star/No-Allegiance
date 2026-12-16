/**
 * Every rebindable gameplay action. UI navigation actions are fixed (arrows,
 * Enter, Escape) but also accept WASD so menus feel natural with either hand.
 */
export const GAME_ACTIONS = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'sprint',
  'walk',
  'interact',
  'attack',
  'weaponWheel',
  'reload',
  'handbrake',
  'horn',
  'engine',
  'headlights',
  'siren',
  'driveby',
  'cameraLeft',
  'cameraRight',
  'zoomIn',
  'zoomOut',
  'pause',
  'map',
  'inventory',
  'phone',
  'journal',
  'skip',
] as const;

export type GameAction = (typeof GAME_ACTIONS)[number];

export type UIAction =
  | 'uiUp'
  | 'uiDown'
  | 'uiLeft'
  | 'uiRight'
  | 'uiConfirm'
  | 'uiBack'
  | 'uiTabPrev'
  | 'uiTabNext'
  | 'uiAlt'
  | 'uiRandom';

export type Binding = [primary: string | null, secondary: string | null];

export const DEFAULT_BINDINGS: Record<GameAction, Binding> = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', null],
  walk: ['AltLeft', null],
  interact: ['KeyE', null],
  attack: ['Mouse0', 'KeyF'],
  weaponWheel: ['KeyC', null],
  reload: ['KeyZ', null],
  handbrake: ['Space', null],
  horn: ['KeyH', null],
  engine: ['KeyX', null],
  headlights: ['KeyL', null],
  siren: ['KeyG', null],
  driveby: ['KeyB', null],
  cameraLeft: ['KeyQ', null],
  cameraRight: ['KeyR', null],
  zoomIn: ['WheelUp', 'Equal'],
  zoomOut: ['WheelDown', 'Minus'],
  pause: ['Escape', 'KeyP'],
  map: ['KeyM', null],
  inventory: ['Tab', 'KeyI'],
  phone: ['KeyT', null],
  journal: ['KeyJ', null],
  skip: ['Backspace', null],
};

export const ACTION_LABELS: Record<GameAction, string> = {
  moveUp: 'Move Forward',
  moveDown: 'Move Back',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  sprint: 'Sprint',
  walk: 'Walk (Slow)',
  interact: 'Interact / Enter Vehicle',
  attack: 'Attack / Fire',
  weaponWheel: 'Weapon Wheel (hold)',
  reload: 'Reload',
  handbrake: 'Handbrake',
  horn: 'Horn',
  engine: 'Engine On / Off',
  headlights: 'Headlights',
  siren: 'Siren / Hazards',
  driveby: 'Drive-by (lean out and shoot)',
  cameraLeft: 'Rotate Camera Left',
  cameraRight: 'Rotate Camera Right',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  pause: 'Pause Menu',
  map: 'Map',
  inventory: 'Inventory',
  phone: 'Phone',
  journal: 'Journal',
  skip: 'Skip Cutscene / Advance',
};

export const ACTION_GROUPS: { title: string; actions: GameAction[] }[] = [
  { title: 'On Foot', actions: ['moveUp', 'moveDown', 'moveLeft', 'moveRight', 'sprint', 'walk', 'interact'] },
  { title: 'Combat', actions: ['attack', 'weaponWheel', 'reload'] },
  { title: 'Vehicle', actions: ['handbrake', 'horn', 'engine', 'headlights', 'siren', 'driveby'] },
  { title: 'Camera', actions: ['cameraLeft', 'cameraRight', 'zoomIn', 'zoomOut'] },
  { title: 'Menus', actions: ['pause', 'map', 'inventory', 'phone', 'journal', 'skip'] },
];

/** Actions that may never be left without a binding. */
export const REQUIRED_ACTIONS: GameAction[] = ['moveUp', 'moveDown', 'moveLeft', 'moveRight', 'interact', 'pause'];

const KEY_NAMES: Record<string, string> = {
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Bksp',
  ShiftLeft: 'L-Shift',
  ShiftRight: 'R-Shift',
  ControlLeft: 'L-Ctrl',
  ControlRight: 'R-Ctrl',
  AltLeft: 'L-Alt',
  AltRight: 'R-Alt',
  MetaLeft: 'L-Meta',
  MetaRight: 'R-Meta',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  CapsLock: 'Caps',
  Equal: '=',
  Minus: '-',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Backslash: '\\',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Mouse0: 'LMB',
  Mouse1: 'MMB',
  Mouse2: 'RMB',
  Mouse3: 'M4',
  Mouse4: 'M5',
  WheelUp: 'Wheel ↑',
  WheelDown: 'Wheel ↓',
};

/** Human-friendly label for a KeyboardEvent.code / pseudo mouse code. */
export function keyLabel(code: string | null | undefined): string {
  if (!code) return '—';
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
