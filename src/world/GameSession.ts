import type { Port, Ticket } from './airport/schedule';
import { cleanTune, type Tune } from '@/data/tuning';
import { EventBus } from '@/core/EventBus';
import { sanitizeAppearance, type Appearance } from '@/data/appearance';
import { STARTING_INVENTORY, ITEMS, type ItemStack } from '@/data/items';
import { MISSIONS, chapterName, missionById, type Objective } from '@/data/missions';
import type { WeatherType } from '@/render/Environment';
import { cleanTrunk, trunkSlots } from '@/data/trunk';
import { VEHICLE_BY_ID } from './vehicles/catalog';

export interface MissionProgress {
  active: string | null;
  objective: number;
  completed: string[];
}

export interface Message {
  id: string;
  from: string;
  text: string;
  time: number; // game minutes
  read: boolean;
}

/** A vehicle the player has taken: kept in the world and in saves. */
export interface SavedVehicle {
  spec: string;
  paint: { primary: number; secondary: number };
  x: number;
  z: number;
  yaw: number;
  fuel: number;
  health: number;
  condition: 'ok' | 'wrecked' | 'burning' | 'exploded' | 'sunk';
  /** The player was sitting in it. */
  driving: boolean;
  uid?: string;
  /** Items left in the trunk. */
  trunk?: ItemStack[];
  /** Workshop upgrades. */
  tune?: Tune;
  /** Officially yours (bought, or kept in your garage): never lost, never cleared. */
  titled?: boolean;
  /** Shot-out tyres and windows. */
  flat?: boolean[];
  windows?: string[];
}

export interface SessionData {
  version: number;
  id: string;
  createdAt: number;
  appearance: Appearance;
  money: number;
  health: number;
  armor: number;
  stamina: number;
  position: { x: number; z: number };
  heading: number;
  cameraYaw: number;
  /** Game minutes since midnight of day 1. */
  clock: number;
  weather: WeatherType;
  playTime: number;
  missions: MissionProgress;
  tutorialsDone: string[];
  inventory: ItemStack[];
  flags: Record<string, boolean>;
  waypoint: { x: number; z: number } | null;
  photos: string[];
  messages: Message[];
  stats: { distance: number; sprintTime: number; conversations: number; driven: number; crashes: number; stolen: number; burglaries: number; robberies: number };
  vehicles: SavedVehicle[];
  /** Weapon in hand (a WEAPONS id). */
  equipped: string;
  /** Rounds left in each gun's magazine. */
  clips: Record<string, number>;
  /** Residents who died: [resident id, world minute they return]. */
  dead: [number, number][];
  /** Shops held up: structure index → minute the till is full again. */
  robbed?: Record<number, number>;
  /** Parking spaces whose car the player took: space index → world minute. The owner replaces it after a few days. */
  taken?: Record<number, number>;
  /** Standing in the underworld: earned on missions, unlocks ranks. */
  respect: number;
  /** What was taken at booking (prison), until it's recovered. */
  stash?: ItemStack[];
  /** Businesses owned: id → world minute income was last collected. */
  businesses: Record<string, number>;
  /** Homes you own (structure indexes). */
  homes: number[];
  /** Rally park records. */
  rally: RallyRecords;
  /** The boarding pass you hold (with the 'ticket' item). */
  ticket?: Ticket | null;
}

export interface RallyRecords {
  /** Best single lap (seconds) and the car it was set in. */
  bestLap: number | null;
  bestLapCar: string;
  /** Best total time by number of laps. */
  bestRace: Record<string, number>;
  /** Best sector splits of the best lap (for the live delta). */
  splits: number[];
  races: number;
  wins: number;
}

export const emptyRally = (): RallyRecords => ({ bestLap: null, bestLapCar: '', bestRace: {}, splits: [], races: 0, wins: 0 });

function parseRally(raw: unknown): RallyRecords {
  const r = (raw ?? {}) as Partial<RallyRecords>;
  const pos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  return {
    bestLap: pos(r.bestLap) ? r.bestLap : null,
    bestLapCar: typeof r.bestLapCar === 'string' ? r.bestLapCar.slice(0, 32) : '',
    bestRace: r.bestRace && typeof r.bestRace === 'object' ? Object.fromEntries(Object.entries(r.bestRace).filter(([k, v]) => /^[1-9]$/.test(k) && pos(v))) : {},
    splits: Array.isArray(r.splits) && r.splits.every(pos) ? r.splits.slice(0, 12) : [],
    races: Number.isInteger(r.races) && (r.races as number) >= 0 ? (r.races as number) : 0,
    wins: Number.isInteger(r.wins) && (r.wins as number) >= 0 ? (r.wins as number) : 0,
  };
}

function parseTicket(raw: unknown): Ticket | undefined {
  const t = raw as Partial<Ticket> | null | undefined;
  if (!t || typeof t !== 'object') return undefined;
  const port = (p: unknown): p is Port => p === 'intl' || p === 'aurelia';
  if (typeof t.no !== 'string' || !port(t.from) || !port(t.to) || !Number.isFinite(t.dep) || !Number.isInteger(t.gate)) return undefined;
  return { no: t.no.slice(0, 12), from: t.from, to: t.to, dep: t.dep as number, gate: Math.max(0, Math.min(5, t.gate as number)), ...(t.scanned === true ? { scanned: true } : {}) };
}

export interface SessionEvents {
  money: { value: number; delta: number };
  health: { value: number };
  inventory: { stacks: ItemStack[] };
  mission: { progress: MissionProgress };
  waypoint: { point: { x: number; z: number } | null };
  message: { message: Message };
}

export const SESSION_VERSION = 1;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Live state of one playthrough. Serialises to/from plain JSON for saves. */
/** A { index: number } record from a save, keeping only sane entries. */
function numMap(raw: unknown): Record<number, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<number, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (/^\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[Number(k)] = v;
  return out;
}

export class GameSession {
  readonly events = new EventBus<SessionEvents>();
  data: SessionData;
  /** What the HUD shows for the running mission (set by the mission runner, not saved). */
  objective: Objective | null = null;

  constructor(data: SessionData) {
    this.data = data;
  }

  static create(appearance: Appearance, spawn: { x: number; z: number }): GameSession {
    return new GameSession({
      version: SESSION_VERSION,
      id: uid(),
      createdAt: Date.now(),
      appearance: sanitizeAppearance(appearance),
      money: 40,
      health: 100,
      armor: 0,
      stamina: 100,
      position: { ...spawn },
      heading: 0,
      cameraYaw: Math.PI / 4,
      clock: 16 * 60 + 10,
      weather: 'clear',
      playTime: 0,
      missions: { active: null, objective: 0, completed: [] },
      tutorialsDone: [],
      robbed: {},
      taken: {},
      inventory: STARTING_INVENTORY.map((s) => ({ ...s })),
      flags: { p4kit: true },
      waypoint: null,
      photos: [],
      messages: [
        { id: 'm1', from: 'SolTel', text: 'Welcome to Solmera Bay! Your prepaid line is active. 12 min of credit remaining.', time: 16 * 60 + 2, read: false },
        { id: 'm2', from: 'Nico (old)', text: "This number's dead. If anything happens, find Dez in the Flats.", time: 15 * 60 + 40, read: true },
      ],
      stats: { distance: 0, sprintTime: 0, conversations: 0, driven: 0, crashes: 0, stolen: 0, burglaries: 0, robberies: 0 },
      vehicles: [],
      equipped: 'fists',
      clips: {},
      dead: [],
      respect: 0,
      businesses: {},
      homes: [],
      rally: emptyRally(),
    });
  }

  /** Rebuilds a session from untrusted JSON (old versions, missing fields). */
  static fromJSON(raw: unknown, spawn: { x: number; z: number }): GameSession {
    const r = (raw ?? {}) as Partial<SessionData>;
    const base = GameSession.create(sanitizeAppearance(r.appearance), spawn).data;
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    const d: SessionData = {
      ...base,
      id: typeof r.id === 'string' ? r.id : base.id,
      createdAt: num(r.createdAt, base.createdAt),
      money: Math.max(0, num(r.money, base.money)),
      health: Math.min(100, Math.max(1, num(r.health, 100))),
      armor: Math.min(100, Math.max(0, num(r.armor, 0))),
      stamina: 100,
      position: r.position && Number.isFinite(r.position.x) && Number.isFinite(r.position.z) ? { x: r.position.x, z: r.position.z } : base.position,
      heading: num(r.heading, 0),
      cameraYaw: num(r.cameraYaw, base.cameraYaw),
      clock: num(r.clock, base.clock),
      weather: (['clear', 'cloudy', 'rain', 'storm', 'fog'] as const).includes(r.weather as WeatherType) ? (r.weather as WeatherType) : 'clear',
      playTime: num(r.playTime, 0),
      // Missions are never saved half-way; ids from older stories are dropped.
      missions: {
        active: null,
        objective: 0,
        completed: Array.isArray(r.missions?.completed) ? [...new Set(r.missions!.completed.filter((x) => typeof x === 'string' && !!missionById(x)))] : [],
      },
      respect: Math.max(0, num(r.respect, 0)),
      stash: Array.isArray(r.stash) ? r.stash.filter((s) => s && ITEMS[s.id] && s.qty > 0).map((s) => ({ id: s.id, qty: Math.floor(s.qty) })) : undefined,
      rally: parseRally(r.rally),
      ticket: parseTicket(r.ticket),
      robbed: numMap(r.robbed),
      taken: numMap(r.taken),
      homes: Array.isArray(r.homes) ? [...new Set(r.homes.filter((n: unknown) => Number.isInteger(n) && (n as number) >= 0))].slice(0, 32) as number[] : [],
      businesses: r.businesses && typeof r.businesses === 'object' ? Object.fromEntries(Object.entries(r.businesses).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) : {},
      tutorialsDone: Array.isArray(r.tutorialsDone) ? r.tutorialsDone.filter((x) => typeof x === 'string') : [],
      inventory: Array.isArray(r.inventory) ? r.inventory.filter((s) => s && ITEMS[s.id] && s.qty > 0).map((s) => ({ id: s.id, qty: Math.floor(s.qty) })) : base.inventory,
      flags: r.flags && typeof r.flags === 'object' ? { ...r.flags } : {},
      waypoint: r.waypoint && Number.isFinite(r.waypoint.x) ? { x: r.waypoint.x, z: r.waypoint.z } : null,
      photos: Array.isArray(r.photos) ? r.photos.filter((p) => typeof p === 'string').slice(0, 8) : [],
      messages: Array.isArray(r.messages) ? r.messages : base.messages,
      stats: { ...base.stats, ...(r.stats ?? {}) },
      vehicles: Array.isArray(r.vehicles)
        ? r.vehicles
            .filter((v) => v && typeof v.spec === 'string' && Number.isFinite(v.x) && Number.isFinite(v.z))
            // Titled cars are kept however many there are (within reason); taken ones, a handful.
            .filter((v, i, all) => v.titled === true || all.slice(0, i).filter((o) => o.titled !== true).length < 4)
            .slice(0, 60)
            .map((v) => ({
              spec: v.spec,
              paint: { primary: num(v.paint?.primary, 0xffffff), secondary: num(v.paint?.secondary, 0x222222) },
              x: v.x,
              z: v.z,
              yaw: num(v.yaw, 0),
              fuel: Math.max(0, num(v.fuel, 0.5)),
              health: Math.min(100, Math.max(0, num(v.health, 100))),
              condition: (['ok', 'wrecked', 'burning', 'exploded', 'sunk'] as const).includes(v.condition) ? (v.condition === 'burning' ? 'wrecked' : v.condition) : 'ok',
              driving: v.driving === true,
              uid: typeof v.uid === 'string' ? v.uid.slice(0, 24) : undefined,
              tune: cleanTune(v.tune),
              trunk: VEHICLE_BY_ID[v.spec] ? cleanTrunk(v.trunk, trunkSlots(VEHICLE_BY_ID[v.spec])) : [],
              titled: v.titled === true,
              flat: Array.isArray(v.flat) ? v.flat.slice(0, 12).map((f: unknown) => f === true) : undefined,
              windows: Array.isArray(v.windows) ? v.windows.filter((w: unknown): w is string => typeof w === 'string').slice(0, 6) : undefined,
            }))
        : [],
      equipped: typeof r.equipped === 'string' ? r.equipped : 'fists',
      dead: Array.isArray(r.dead) ? r.dead.filter((e) => Array.isArray(e) && Number.isFinite(e[0]) && Number.isFinite(e[1])).slice(0, 500) : [],
      clips: r.clips && typeof r.clips === 'object' ? Object.fromEntries(Object.entries(r.clips).filter(([, v]) => typeof v === 'number' && v >= 0)) : {},
    };
    // Saves from before weapons existed get the starting pistol once.
    if (!d.flags.p4kit) {
      d.flags.p4kit = true;
      if (!d.inventory.some((x) => x.id === 'pistol')) d.inventory.splice(1, 0, { id: 'pistol', qty: 1 }, { id: 'ammoPistol', qty: 18 });
      d.clips.pistol ??= 12;
    }
    if (!d.inventory.some((x) => x.id === d.equipped)) d.equipped = 'fists';
    return new GameSession(d);
  }

  toJSON(): SessionData {
    return structuredClone(this.data);
  }

  addMoney(delta: number): void {
    this.data.money = Math.max(0, this.data.money + delta);
    this.events.emit('money', { value: this.data.money, delta });
  }

  setHealth(v: number): void {
    this.data.health = Math.max(0, Math.min(100, v));
    this.events.emit('health', { value: this.data.health });
  }

  addItem(id: string, qty = 1): boolean {
    const def = ITEMS[id];
    if (!def) return false;
    const s = this.data.inventory.find((x) => x.id === id);
    if (s) s.qty = Math.min(def.stack, s.qty + qty);
    else this.data.inventory.push({ id, qty: Math.min(def.stack, qty) });
    this.events.emit('inventory', { stacks: this.data.inventory });
    return true;
  }

  removeItem(id: string, qty = 1): boolean {
    const s = this.data.inventory.find((x) => x.id === id);
    if (!s || s.qty < qty) return false;
    s.qty -= qty;
    if (s.qty <= 0) this.data.inventory.splice(this.data.inventory.indexOf(s), 1);
    this.events.emit('inventory', { stacks: this.data.inventory });
    return true;
  }

  /** How many of an item are carried. */
  count(id: string): number {
    return this.data.inventory.find((s) => s.id === id)?.qty ?? 0;
  }

  hasItem(id: string): boolean {
    return this.data.inventory.some((s) => s.id === id && s.qty > 0);
  }

  get mission() {
    const m = this.data.missions;
    return m.active ? missionById(m.active) ?? null : null;
  }

  setWaypoint(p: { x: number; z: number } | null): void {
    this.data.waypoint = p;
    this.events.emit('waypoint', { point: p });
  }

  pushMessage(from: string, text: string): void {
    const msg: Message = { id: uid(), from, text, time: this.data.clock, read: false };
    this.data.messages.unshift(msg);
    this.events.emit('message', { message: msg });
  }

  get unreadMessages(): number {
    return this.data.messages.filter((m) => !m.read).length;
  }

  get missionTitle(): string {
    const m = this.mission;
    if (m) return `${chapterName(m.chapter)}: ${m.title}`;
    const main = this.data.missions.completed.map((id) => MISSIONS.find((x) => x.id === id)).filter((x) => x?.type === 'main');
    const lm = main[main.length - 1];
    if (!lm) return 'Prologue';
    return lm.id === 'c5b' ? 'Story complete' : `${chapterName(lm.chapter)} · after "${lm.title}"`;
  }
}
