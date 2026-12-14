import * as THREE from 'three';
import type { Interactable } from '@/world/Sandbox';
import { StealthArea, type Guard, type StealthPlayer } from './Stealth';

/** A self-contained stealth level the player is moved into by a mission. */
export interface PocketLevel {
  readonly area: StealthArea;
  /** Where the player stands after a restart (the last checkpoint). */
  spawn: { x: number; z: number; heading: number };
  /** Name shown when entering. */
  readonly title: string;
  readonly subtitle: string;
  resolve(nx: number, nz: number, r: number): { x: number; z: number };
  interactables(): Interactable[];
  /** 'done' once the way out is reached. */
  update(dt: number, p: StealthPlayer): 'done' | null;
  objective(): { text: string; target?: { x: number; z: number } };
  /** Caught: back to the last checkpoint. */
  restart(): void;
  dispose(): void;
}

export interface LevelHost {
  toast(title: string, body?: string, icon?: string): void;
  sound(id: string, volume?: number): void;
  /** Starts the lock minigame; `done` on success. */
  pickLock(tier: number, name: string, at: { x: number; z: number }, done: () => void, passes?: number): void;
  give(item: string): void;
  has(item: string): boolean;
  hideIn(x: number, z: number, hidden: boolean): void;
  hidden(): boolean;
  /** Gives back what was taken at the door (prison). */
  returnBelongings(): void;
  money(n: number): void;
}

const it = (id: string, verb: string, label: string, hold?: number): Interactable => ({
  id,
  position: new THREE.Vector3(),
  radius: 1.6,
  verb,
  label,
  hold,
  enabled: () => true,
  onInteract: () => {},
});

// ====================================================================== prison

/**
 * Solmera County Correctional, on Gull Island off the west beaches. Cell
 * block, laundry, the guards' office, a long hall and the loading bay where
 * the night laundry van leaves from.
 */
export class PrisonLevel implements PocketLevel {
  readonly area: StealthArea;
  readonly title = 'Solmera County Correctional';
  readonly subtitle = 'Gull Island · 1:40 a.m.';
  spawn: { x: number; z: number; heading: number };
  private stage: 'cell' | 'block' | 'hall' | 'card' | 'bay' | 'out' = 'cell';
  private its: Interactable[] = [];
  private g1: Guard;
  private cart = { x: 0, z: 0 };
  private keyAt = { x: 0, z: 0 };
  private cardAt = { x: 0, z: 0 };
  private card: THREE.Mesh;
  private nico: THREE.Object3D | null = null;
  private checkpointStage: PrisonLevel['stage'] = 'cell';

  constructor(
    private host: LevelHost,
    ox: number,
    oz: number,
    nicoModel: THREE.Object3D | null,
  ) {
    const a = (this.area = new StealthArea(ox, oz));
    const W = 0x8b8f99;
    const IN = 0x6f7580;
    // Island, yard and floors.
    a.floor(-14, -12, 62, 54, 0x5d6b4a);
    a.floor(-1, -1, 49, 41, 0x8a8d93);
    a.floor(0, 0, 20, 16, 0x9a9488);
    a.floor(20, 0, 34, 16, 0xb7c2c8);
    a.floor(34, 0, 48, 16, 0x7f6a55);
    a.floor(0, 16, 48, 22, 0xa39e90);
    a.floor(30, 22, 48, 40, 0x6f7276);
    a.floor(0, 22, 30, 40, 0x9a8a6a);
    // Outer walls.
    a.wall(0, 0, 48, 0, W, [], 3.2);
    a.wall(0, 0, 0, 40, W, [], 3.2);
    a.wall(48, 0, 48, 40, W, [[33, 38]], 3.2);
    a.wall(0, 40, 48, 40, W, [], 3.2);
    // Rows, with their doorways.
    a.wall(0, 16, 48, 16, IN, [[16, 18], [26, 28], [40, 42]]);
    a.wall(20, 0, 20, 16, IN);
    a.wall(34, 0, 34, 16, IN);
    a.wall(0, 22, 48, 22, IN, [[38, 40]]);
    a.wall(30, 22, 30, 40, W, [], 3.2);
    a.door('block', 16, 15.85, 18, 16.15, 0x4a5f7a);
    a.door('laundry', 26, 15.85, 28, 16.15, 0x6a7a8a, true);
    a.door('office', 40, 15.85, 42, 16.15, 0x6a5a4a, true);
    a.door('bay', 38, 21.85, 40, 22.15, 0x7a4a3a);
    a.door('gate', 47.85, 33, 48.15, 38, 0x4a4a52);

    // Cell block: four cells along the north wall with bars.
    for (let i = 0; i < 4; i++) {
      const x0 = 0.6 + i * 4.8;
      a.wall(x0 + 4.4, 0, x0 + 4.4, 4.2, IN);
      a.block(x0 + 0.4, 0.3, x0 + 2.4, 1.2, 0.55, 0xd8d0c0); // bunk
      a.deco(x0 + 3.2, 0, 0.3, x0 + 3.8, 0.5, 0.8, 0xe8e8e8); // toilet
      if (i === 1) continue;
      // Bars (see-through: low collision box plus thin posts for looks).
      a.block(x0, 4.1, x0 + 4.4, 4.3, 1.2, 0x3a3f4a);
      for (let k = 0; k < 9; k++) a.deco(x0 + k * 0.5, 0, 4.12, x0 + k * 0.5 + 0.06, 2.7, 4.28, 0x3a3f4a);
    }
    a.door('cell', 5.4, 4.1, 9.8, 4.3, 0x3a3f4a);
    a.block(0.2, 12.4, 3.4, 15.6, 1.0, 0x7a6a5a); // guard desk
    a.block(8, 8.6, 12, 9.4, 1.1, 0x5a5a62); // table
    // Laundry: two rows of machines, carts, lockers.
    a.block(23, 5.6, 31, 7.2, 1.6, 0xe0e4e8, 0x9aa4ac);
    a.block(23, 9.4, 31, 11, 1.6, 0xe0e4e8, 0x9aa4ac);
    a.block(21, 14, 23.2, 15.6, 1.1, 0x5d7fa8);
    a.deco(21.2, 0, 0.3, 22.4, 0.6, 1.4, 0x2a2a30); // vent grate
    for (const z of [3, 13]) a.block(33, z - 0.6, 33.8, z + 0.6, 2.2, 0x6a7a6a);
    a.hide(32.4, 3);
    a.hide(32.4, 13);
    // Office: desks, a locker, filing.
    a.block(43.5, 2, 47.4, 4, 1.0, 0x7a5a3a);
    a.block(35, 8, 37, 12, 1.0, 0x7a5a3a);
    a.block(46.6, 7, 47.6, 13, 2.2, 0x5a6a5a);
    a.deco(34.4, 0, 0.3, 35.6, 0.6, 1.4, 0x2a2a30); // vent grate
    // Hall: benches.
    a.block(6, 20.6, 11, 21.4, 0.5, 0x6a5a4a);
    a.block(22, 20.6, 27, 21.4, 0.5, 0x6a5a4a);
    // Loading bay: the van, crates, the laundry cart.
    a.block(38, 30, 44, 37.5, 2.6, 0xe8e4dc, 0xc8c4bc);
    a.block(32, 25, 35, 28, 1.6, 0x8a6a48);
    a.block(32, 36, 34.4, 39.4, 1.8, 0x8a6a48);
    a.block(44.8, 23, 47.6, 26, 1.0, 0x9a9aa0);
    a.block(30.2, 29.9, 31, 31.1, 2.2, 0x6a7a6a);
    a.hide(31.6, 30.5);
    this.cart = a.w(45.5, 38.4);
    a.deco(44.6, 0, 37.6, 46.6, 1.0, 39.4, 0x5d7fa8);
    // Yard: a fence line and a hoop.
    for (let x = 1; x < 30; x += 3) a.deco(x, 0, 24, x + 0.12, 2.4, 24.12, 0x9a9a9a);
    a.deco(14, 0, 37, 14.2, 3, 37.2, 0x6a6a6a);
    a.finish();

    // Guards.
    this.g1 = a.guard([{ x: 3, z: 10, wait: 2.5, look: Math.PI }, { x: 17.4, z: 10, wait: 3.2, look: Math.PI / 2 }], { speed: 1.3, range: 8 });
    a.guard([{ x: 2, z: 19, wait: 2, look: -Math.PI / 2 }, { x: 46, z: 19, wait: 2, look: Math.PI / 2 }], { speed: 1.6, range: 9 });
    a.guard([{ x: 22, z: 3, wait: 1 }, { x: 32, z: 3, wait: 1 }, { x: 32, z: 8.3, wait: 1.5, look: -Math.PI / 2 }, { x: 32, z: 13, wait: 1 }, { x: 22, z: 13, wait: 1 }, { x: 22, z: 8.3, wait: 1.5, look: Math.PI / 2 }], { speed: 1.4, range: 8 });
    a.guard([{ x: 41, z: 12.5, look: 0 }], { range: 7.5, fov: 0.5 });
    a.guard([{ x: 36.5, z: 24.5, wait: 2.5, look: 0 }, { x: 36.5, z: 38.8, wait: 2.5, look: Math.PI / 2 }], { speed: 1.4, range: 9 });
    a.cam(30.4, 39.6, Math.PI * 0.85, 0.5, 8, 10);

    const s = a.w(7.6, 2.4);
    this.spawn = { x: s.x, z: s.z, heading: Math.PI };
    this.keyAt = a.w(17.4, 10);
    this.cardAt = a.w(45.4, 3);
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 0.22), new THREE.MeshBasicMaterial({ color: 0x5ab8ff }));
    card.position.set(this.cardAt.x, 1.05, this.cardAt.z);
    a.group.add(card);
    this.card = card;
    if (nicoModel) {
      this.nico = nicoModel;
      const n = a.w(6.4, 1.2);
      nicoModel.position.set(n.x, 0, n.z);
      a.group.add(nicoModel);
    }
    this.build();
  }

  private build(): void {
    const a = this.area;
    const h = this.host;
    const lift = it('p:cell', 'Lift', 'Cell door', 1.2);
    const cellDoor = a.doors.get('cell')!;
    lift.position.set((cellDoor.x0 + cellDoor.x1) / 2, 0, cellDoor.z0 - 0.4);
    lift.radius = 2.2;
    lift.enabled = () => !cellDoor.open;
    lift.onInteract = () => {
      a.setDoor('cell', true);
      h.sound('doorOpen', 0.4);
      h.toast('The door gives', 'Quietly now. Stay out of the flashlights.', 'lock');
      if (this.stage === 'cell') this.stage = 'block';
    };
    const pick = it('p:pick', 'Pickpocket', 'Block key', 1.0);
    pick.enabled = () => !h.has('blockKey') && a.canPick(this.g1, this.px, this.pz);
    pick.onInteract = () => {
      this.g1.picked = true;
      h.give('blockKey');
      h.sound('pickup', 0.5);
      h.toast('Block key', 'Lifted off the guard\'s belt.', 'key');
    };
    const block = it('p:block', 'Unlock', 'Cell block door', 0.8);
    const bd = a.doors.get('block')!;
    block.position.set((bd.x0 + bd.x1) / 2, 0, bd.z0 - 0.3);
    block.radius = 1.8;
    block.enabled = () => !bd.open;
    block.onInteract = () => {
      if (!h.has('blockKey')) {
        h.toast('Locked', 'The guard on the block carries the key on his belt.', 'lock');
        return;
      }
      a.setDoor('block', true);
      h.sound('doorOpen', 0.5);
      this.checkpoint('hall', 17, 17.2, 0);
    };
    const vent = it('p:vent', 'Crawl', 'Air vent', 1.0);
    const v1 = a.w(21.8, 1.4);
    const v2 = a.w(35, 1.6);
    vent.position.set(v1.x, 0, v1.z);
    vent.onInteract = () => this.teleport(v2.x, v2.z + 0.4, 0);
    const ventBack = it('p:vent2', 'Crawl', 'Air vent', 1.0);
    ventBack.position.set(v2.x, 0, v2.z);
    ventBack.onInteract = () => this.teleport(v1.x, v1.z + 0.6, 0);
    const card = it('p:card', 'Take', 'Maintenance keycard', 0.6);
    card.position.set(this.cardAt.x, 0, this.cardAt.z);
    card.radius = 1.9;
    card.enabled = () => !h.has('keycard');
    card.onInteract = () => {
      h.give('keycard');
      this.card.visible = false;
      h.sound('pickup', 0.5);
      h.toast('Maintenance keycard', 'Opens the loading bay.', 'key');
      this.checkpoint('card', this.cardAt.x - a.ox, this.cardAt.z - a.oz + 1.2, 0);
    };
    const bay = it('p:bay', 'Swipe', 'Loading bay door', 0.6);
    const by = a.doors.get('bay')!;
    bay.position.set((by.x0 + by.x1) / 2, 0, by.z0 - 0.3);
    bay.radius = 1.8;
    bay.enabled = () => !by.open;
    bay.onInteract = () => {
      if (!h.has('keycard')) {
        h.toast('Keycard only', 'Maintenance cards are kept in the guards\' office.', 'lock');
        return;
      }
      a.setDoor('bay', true);
      h.sound('beep', 0.6);
      this.checkpoint('bay', 39, 23, 0);
    };
    const prop = it('p:prop', 'Search', 'Property cage', 1.2);
    const pc = a.w(46.2, 24.5);
    prop.position.set(pc.x, 0, pc.z);
    let looted = false;
    prop.enabled = () => !looted;
    prop.onInteract = () => {
      looted = true;
      h.returnBelongings();
      h.sound('pickup', 0.6);
    };
    const cart = it('p:cart', 'Climb in', 'Laundry cart', 1.2);
    cart.position.set(this.cart.x, 0, this.cart.z - 0.9);
    cart.radius = 1.8;
    cart.onInteract = () => {
      this.stage = 'out';
    };
    const lockers = a.hides.map((hd, i) => {
      const x = it(`p:hide${i}`, 'Hide', 'Locker', 0.4);
      x.position.set(hd.x, 0, hd.z);
      x.radius = 1.5;
      x.onInteract = () => {
        const inside = h.hidden();
        h.hideIn(hd.x, hd.z, !inside);
      };
      return x;
    });
    this.its = [lift, pick, block, vent, ventBack, card, bay, prop, cart, ...lockers];
  }

  private px = 0;
  private pz = 0;
  private jump: { x: number; z: number; heading: number } | null = null;

  /** Asks the host to move the player (vents). */
  takeJump(): { x: number; z: number; heading: number } | null {
    const j = this.jump;
    this.jump = null;
    return j;
  }

  private teleport(x: number, z: number, heading: number): void {
    this.jump = { x, z, heading };
    this.host.sound('thud', 0.3);
  }

  private checkpoint(stage: PrisonLevel['stage'], lx: number, lz: number, heading: number): void {
    this.stage = stage;
    this.checkpointStage = stage;
    const p = this.area.w(lx, lz);
    this.spawn = { x: p.x, z: p.z, heading };
  }

  resolve(nx: number, nz: number, r: number): { x: number; z: number } {
    return this.area.resolve(nx, nz, r);
  }

  interactables(): Interactable[] {
    const pick = this.its[1];
    pick.position.set(this.g1.x, 0, this.g1.z);
    for (const x of this.its) if (x.id.startsWith('p:hide')) x.verb = this.host.hidden() ? 'Leave' : 'Hide';
    return this.host.hidden() ? this.its.filter((x) => x.id.startsWith('p:hide')) : this.its;
  }

  update(dt: number, p: StealthPlayer): 'done' | null {
    this.px = p.x;
    this.pz = p.z;
    if (this.nico) this.nico.rotation.y += Math.sin(performance.now() / 900) * dt * 0.2;
    if (this.stage === 'out') return 'done';
    return null;
  }

  objective(): { text: string; target?: { x: number; z: number } } {
    const a = this.area;
    const h = this.host;
    switch (this.stage) {
      case 'cell':
        return { text: 'Lift the cell door off its runners', target: this.its[0].position };
      case 'block':
        return h.has('blockKey') ? { text: 'Unlock the cell block door', target: this.its[2].position } : { text: "Sneak up behind the block guard and lift his key", target: this.keyAt };
      case 'hall':
        return { text: "Get the maintenance keycard from the guards' office (the laundry vent avoids the door)", target: this.cardAt };
      case 'card':
        return { text: 'Swipe into the loading bay', target: this.its[6].position };
      case 'bay':
        return { text: 'Hide in the laundry cart by the van', target: { x: this.cart.x, z: this.cart.z } };
      default:
        return { text: '', target: a.w(0, 0) };
    }
  }

  restart(): void {
    this.area.reset();
    this.stage = this.checkpointStage;
    this.g1.picked = false;
  }

  dispose(): void {
    this.card.geometry.dispose();
    (this.card.material as THREE.Material).dispose();
    if (this.nico) this.nico.removeFromParent();
    this.area.dispose();
  }
}

// ====================================================================== vault

/**
 * The back of the Bluefin bank after hours: the alley door, the security
 * office, the lobby, the vault corridor and the vault itself.
 */
export class VaultLevel implements PocketLevel {
  readonly area: StealthArea;
  readonly title = 'Bluefin Bank · after hours';
  readonly subtitle = 'Main Street · back rooms';
  spawn: { x: number; z: number; heading: number };
  private stage: 'card' | 'corridor' | 'vault' | 'loot' | 'exit' | 'out' = 'card';
  private checkpointStage: VaultLevel['stage'] = 'card';
  private its: Interactable[] = [];
  private carts: { x: number; z: number; taken: boolean; mesh: THREE.Mesh }[] = [];
  private box = { x: 0, z: 0, taken: false };
  private cardAt = { x: 0, z: 0 };
  private exitAt = { x: 0, z: 0 };
  private jump: { x: number; z: number; heading: number } | null = null;
  haul = 0;

  constructor(
    private host: LevelHost,
    ox: number,
    oz: number,
  ) {
    const a = (this.area = new StealthArea(ox, oz));
    const W = 0x8a7a6a;
    const IN = 0x9a8a78;
    a.floor(-10, -10, 50, 40, 0x15141a);
    a.floor(0, 0, 40, 5, 0x6a6a70);
    a.floor(0, 5, 12, 17, 0x5a6a7a);
    a.floor(12, 5, 40, 20, 0xd8ccb8);
    a.floor(0, 17, 12, 30, 0x4a4a52);
    a.floor(12, 20, 40, 23, 0x7a7a80);
    a.floor(26, 23, 40, 30, 0x8a8a90);
    a.wall(0, 0, 40, 0, W, [], 3.2);
    a.wall(0, 0, 0, 30, W, [[1, 4]], 3.2);
    a.wall(40, 0, 40, 30, W, [], 3.2);
    a.wall(0, 30, 40, 30, W, [], 3.2);
    a.wall(0, 5, 40, 5, IN, [[14, 16]]);
    a.wall(12, 5, 12, 30, IN, [[8, 10]]);
    a.wall(0, 17, 12, 17, IN);
    a.wall(12, 20, 40, 20, IN, [[30, 32]]);
    a.wall(12, 23, 40, 23, IN, [[32, 34]]);
    a.wall(26, 23, 26, 30, 0x5a5a62, [], 3);
    a.door('alley', -0.15, 1, 0.15, 4, 0x3a3a40);
    a.door('lobby', 14, 4.85, 16, 5.15, 0x8a6a48, true);
    a.door('sec', 11.85, 8, 12.15, 10, 0x6a5a4a, true);
    a.door('corridor', 30, 19.85, 32, 20.15, 0x4a5f7a);
    a.door('vault', 32, 22.8, 34, 23.2, 0x9a9aa8);
    // Security office.
    a.block(1, 6, 5, 8, 1.0, 0x5a4a3a);
    a.deco(1.2, 1.0, 6.1, 4.8, 1.8, 6.3, 0x1a2a3a);
    a.block(9, 14, 11.6, 16.6, 2.2, 0x5a6a5a);
    a.hide(10.8, 13.4);
    // Lobby: the counter, pillars, sofas, plants.
    a.block(16, 10, 30, 11.4, 1.15, 0x6a4a3a, 0xc8b89a);
    for (const [x, z] of [[18, 7.5], [24, 7.5], [30, 7.5], [36, 7.5], [18, 16], [24, 16], [30, 16], [36, 16]]) a.block(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 3, 0xe8e0d0);
    a.block(32, 8.6, 36, 9.6, 0.7, 0x3a5a4a);
    a.block(14, 17, 16.5, 19.5, 2.2, 0x5a6a5a);
    a.hide(15.2, 16.4);
    // Vault: shelves of deposit boxes, the carts.
    a.block(26.4, 29, 39.6, 29.8, 2.6, 0xa8a8b0);
    a.block(39, 23.4, 39.8, 29, 2.6, 0xa8a8b0);
    // The stairs/corridor at the west of the vault strip.
    a.block(0.5, 18, 11.5, 29.5, 3, 0x2a2a30);
    a.finish();

    a.guard([{ x: 7, z: 2.5, wait: 2, look: Math.PI / 2 }, { x: 38, z: 2.5, wait: 3, look: -Math.PI / 2 }], { speed: 1.4, range: 9 });
    a.guard([{ x: 3, z: 11, look: Math.PI / 2 }], { range: 7, fov: 0.5 });
    a.guard([{ x: 14, z: 13, wait: 1.5 }, { x: 38, z: 13, wait: 2 }, { x: 38, z: 18.5, wait: 1 }, { x: 14, z: 18.5, wait: 1.5 }], { speed: 1.5, range: 9 });
    a.guard([{ x: 14, z: 21.5, wait: 2.5, look: Math.PI / 2 }, { x: 39, z: 21.5, wait: 2.5, look: -Math.PI / 2 }], { speed: 1.3, range: 10 });
    a.cam(39.6, 5.4, -Math.PI * 0.8, 0.55, 7, 12);
    a.cam(12.4, 19.6, Math.PI * 0.75, 0.5, 8, 11);
    a.cam(39.6, 21.5, -Math.PI / 2, 0.25, 5, 14);

    const s = a.w(1.5, 2.5);
    this.spawn = { x: s.x, z: s.z, heading: Math.PI / 2 };
    this.exitAt = a.w(0.8, 2.5);
    this.cardAt = a.w(3, 7);
    const cartGeo = new THREE.BoxGeometry(1.2, 1.0, 0.8);
    const cartMat = new THREE.MeshBasicMaterial({ color: 0x4f9a5a });
    for (const [x, z] of [[28, 25], [28, 28], [36, 25], [36, 28]]) {
      const p = a.w(x, z);
      const m = new THREE.Mesh(cartGeo, cartMat);
      m.position.set(p.x, 0.5, p.z);
      a.group.add(m);
      this.carts.push({ x: p.x, z: p.z, taken: false, mesh: m });
    }
    const bp = a.w(33, 29);
    this.box.x = bp.x;
    this.box.z = bp.z;
    this.build();
  }

  private build(): void {
    const a = this.area;
    const h = this.host;
    const card = it('v:card', 'Take', 'Vault keycard', 0.6);
    card.position.set(this.cardAt.x, 0, this.cardAt.z);
    card.radius = 1.9;
    card.enabled = () => !h.has('keycard');
    card.onInteract = () => {
      h.give('keycard');
      h.sound('pickup', 0.5);
      h.toast('Vault keycard', 'Opens the vault corridor.', 'key');
      this.checkpoint('corridor', 6, 10, 0);
    };
    const loop = it('v:loop', 'Loop', 'Camera feed', 1.5);
    const lp = a.w(3, 6.5);
    loop.position.set(lp.x + 1.4, 0, lp.z);
    loop.enabled = () => a.camsOff <= 0;
    loop.onInteract = () => {
      a.camsOff = 120;
      h.sound('beep', 0.6);
      h.toast('Cameras looped', 'The feed replays an empty bank for two minutes.', 'eye');
    };
    const door = it('v:door', 'Swipe', 'Vault corridor', 0.6);
    const cd = a.doors.get('corridor')!;
    door.position.set((cd.x0 + cd.x1) / 2, 0, cd.z0 - 0.4);
    door.radius = 1.8;
    door.enabled = () => !cd.open;
    door.onInteract = () => {
      if (!h.has('keycard')) {
        h.toast('Keycard only', 'The security office keeps one.', 'lock');
        return;
      }
      a.setDoor('corridor', true);
      h.sound('beep', 0.6);
      this.checkpoint('vault', 31, 21.5, 0);
    };
    const vault = it('v:vault', 'Crack', 'Vault door', 0.3);
    const vd = a.doors.get('vault')!;
    vault.position.set((vd.x0 + vd.x1) / 2, 0, vd.z0 - 0.5);
    vault.radius = 1.8;
    vault.enabled = () => !vd.open;
    vault.onInteract = () =>
      h.pickLock(4, 'Vault dial', { x: vault.position.x, z: vault.position.z + 1 }, () => {
        a.setDoor('vault', true);
        h.sound('doorOpen', 0.9);
        h.toast('The vault is open', 'Take the cash carts and the deposit box.', 'money');
        this.checkpoint('loot', 33, 24.5, 0);
      }, 3);
    const carts = this.carts.map((c, i) => {
      const x = it(`v:cart${i}`, 'Bag', 'Cash cart', 1.6);
      x.position.set(c.x, 0, c.z);
      x.radius = 1.6;
      x.enabled = () => !c.taken;
      x.onInteract = () => {
        c.taken = true;
        c.mesh.visible = false;
        const n = 1500 + Math.round(Math.random() * 500);
        this.haul += n;
        h.sound('money', 0.6);
        h.toast(`+$${n.toLocaleString()}`, 'Bagged a cash cart', 'money');
      };
      return x;
    });
    const box = it('v:box', 'Open', 'Deposit box 1147', 1.4);
    box.position.set(this.box.x, 0, this.box.z - 0.6);
    box.radius = 1.6;
    box.enabled = () => !this.box.taken;
    box.onInteract = () => {
      this.box.taken = true;
      h.give('ledger');
      h.sound('pickup', 0.6);
      h.toast("Halloran's ledger", 'Every bribe, every judge. Get out.', 'journal');
    };
    const exit = it('v:exit', 'Leave', 'Alley door', 0.5);
    exit.position.set(this.exitAt.x, 0, this.exitAt.z);
    exit.radius = 1.8;
    exit.enabled = () => this.box.taken;
    exit.onInteract = () => (this.stage = 'out');
    const lockers = a.hides.map((hd, i) => {
      const x = it(`v:hide${i}`, 'Hide', 'Closet', 0.4);
      x.position.set(hd.x, 0, hd.z);
      x.radius = 1.5;
      x.onInteract = () => h.hideIn(hd.x, hd.z, !h.hidden());
      return x;
    });
    this.its = [card, loop, door, vault, ...carts, box, exit, ...lockers];
  }

  takeJump(): { x: number; z: number; heading: number } | null {
    const j = this.jump;
    this.jump = null;
    return j;
  }

  private checkpoint(stage: VaultLevel['stage'], lx: number, lz: number, heading: number): void {
    this.stage = stage;
    this.checkpointStage = stage;
    const p = this.area.w(lx, lz);
    this.spawn = { x: p.x, z: p.z, heading };
  }

  resolve(nx: number, nz: number, r: number): { x: number; z: number } {
    return this.area.resolve(nx, nz, r);
  }

  interactables(): Interactable[] {
    for (const x of this.its) if (x.id.startsWith('v:hide')) x.verb = this.host.hidden() ? 'Leave' : 'Hide';
    return this.host.hidden() ? this.its.filter((x) => x.id.startsWith('v:hide')) : this.its;
  }

  update(_dt: number, _p: StealthPlayer): 'done' | null {
    if (this.stage === 'loot' && this.box.taken && this.carts.every((c) => c.taken)) this.stage = 'exit';
    return this.stage === 'out' ? 'done' : null;
  }

  objective(): { text: string; target?: { x: number; z: number } } {
    switch (this.stage) {
      case 'card':
        return { text: 'Take the vault keycard from the security office', target: this.cardAt };
      case 'corridor':
        return { text: 'Swipe into the vault corridor (loop the cameras first if you like)', target: this.its[2].position };
      case 'vault':
        return { text: 'Crack the vault dial', target: this.its[3].position };
      case 'loot': {
        const left = this.carts.filter((c) => !c.taken).length;
        if (!this.box.taken) return { text: `Open deposit box 1147${left ? ` and bag the carts (${left} left)` : ''}`, target: this.box };
        return { text: `Bag the cash carts (${left} left) or leave now`, target: this.carts.find((c) => !c.taken) ?? this.exitAt };
      }
      default:
        return { text: 'Get out through the alley door', target: this.exitAt };
    }
  }

  restart(): void {
    this.area.reset();
    this.stage = this.checkpointStage;
  }

  dispose(): void {
    for (const c of this.carts) c.mesh.geometry.dispose();
    this.area.dispose();
  }
}
