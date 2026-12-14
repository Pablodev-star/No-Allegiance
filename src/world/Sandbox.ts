import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from './GameSession';
import { CharacterModel } from '@/render/CharacterModel';
import { toon } from '@/render/Materials';
import { MeshBuilder, hex } from '@/render/MeshBuilder';
import { FX_LAYER } from '@/render/PixelRenderer';
import { disableCutaway, setCutaway } from '@/render/Cutaway';
import { defaultAppearance, type Appearance } from '@/data/appearance';
import { DIALOGUES, SPEAKERS, FUEL_PRICE, refuelDialogue, type DialogueDef } from '@/data/dialogues';
import { ITEMS } from '@/data/items';
import { MISSIONS } from '@/data/missions';
import { angleLerp, clamp, damp, formatMoney, Rng } from '@/core/math';
import type { InteractionPrompt } from '@/ui/systems/InteractionPrompt';
import { InteractionPrompt as Prompt } from '@/ui/systems/InteractionPrompt';
import { DialogueScreen } from '@/ui/screens/DialogueScreen';
import { nextWeather } from './weather';
import { PlayerVehicle } from './PlayerVehicle';
import { Gps } from './Gps';
import { VEHICLE_BY_ID, pickPaint, vehicleName, vehicleTier } from './vehicles/catalog';
import { riderSeat } from '@/render/vehicles/MotoModel';

const Y_UP = new THREE.Vector3(0, 1, 0);
import type { Vehicle } from './vehicles/Vehicle';
import { Combat } from './combat/Combat';
import { Wanted, type CrimeKind } from './crime/Wanted';
import { Police } from './police/Police';
import { Destruction } from './Destruction';
import { LockMinigame } from '@/ui/hud/LockMinigame';
import { WeaponWheel } from '@/ui/hud/WeaponWheel';
import { AMMO, WEAPONS } from '@/data/weapons';
import type { Actor } from './people/Population';
import { Interiors, type Shop } from './interiors/Interiors';
import { clockText, type StockItem } from './interiors/shops';
import { shopDialogue } from '@/data/dialogues';
import { ShopScreen, type ShopEntry } from '@/ui/screens/ShopScreen';
import { BusService } from './transit/BusService';
import { Garage } from '@/world/garage/Garage';
import { TaxiService } from './transit/TaxiService';
import { AirSystem } from './air/AirSystem';
import { FlightHud } from '@/ui/hud/FlightHud';
import { TrunkScreen } from '@/ui/screens/TrunkScreen';
import { BAG_SLOTS, canStore, confiscate, transfer, trunkSlots } from '@/data/trunk';
import { dealerStock, vehiclePrice, vehicleStats, weaponStats } from '@/data/shopStats';
import { weaponMesh } from '@/render/WeaponModels';
import { VehicleView } from '@/render/vehicles/VehicleView';
import { Burglary, type LockRequest } from './crime/Burglary';
import { Robbery } from './crime/Robbery';

export interface Interactable {
  id: string;
  position: THREE.Vector3;
  radius: number;
  verb: string;
  label: string;
  hold?: number;
  enabled: () => boolean;
  onInteract: () => void;
}

const ZOOMS = [28, 40, 56, 78];
/**
 * PHASE 1 PLACEHOLDER GAMEPLAY. A minimal walkable slice of the city that
 * exists to exercise the HUD, tutorials, dialogue, interactions, missions and
 * saving. Phase 2 replaces movement/physics/animation with the real systems.
 */
export class Sandbox {
  readonly player: CharacterModel;
  readonly group = new THREE.Group();
  readonly interactables: Interactable[] = [];
  private npcs: { model: CharacterModel; home: THREE.Vector3; face: number }[] = [];
  private pickups: { mesh: THREE.Object3D; base: number; id: string }[] = [];
  private pos = new THREE.Vector3();
  private heading = 0;
  private speed = 0;
  private yawTarget: number;
  private camFlick = false;
  private zoomIndex = 0;
  private prompt: InteractionPrompt;
  private holdTime = 0;
  private focused: Interactable | null = null;
  private district = '';
  private stepTimer = 0;
  private sprinting = false;
  private sprintToggle = false;
  private staminaLock = 0;
  private moved = 0;
  private sprintTime = 0;
  private objectiveMarker: THREE.Group;
  private waypointMarker: THREE.Group;
  private weatherTimer = 240;
  private regenTimer = 0;
  private offs: (() => void)[] = [];
  dialogueOpen = false;
  /** A docked screen is up: the camera lifts the scene above it. */
  private liftWant = false;
  private lift = 0;
  private cutPoint = new THREE.Vector3();
  private cutAmount = 0;
  private occluded = false;
  private groundY = 0;
  private occlusionTimer = 0;
  private toCamera = new THREE.Vector3();
  /** Soft light that follows the player so narrow, shadowed streets stay readable. */
  private fill = new THREE.PointLight(0xffe2c4, 0, 16, 1.4);
  readonly drive: PlayerVehicle;
  readonly bus: BusService;
  readonly taxi: TaxiService;
  readonly air: AirSystem;
  private flightHud: FlightHud;
  readonly garage: Garage;
  readonly gps: Gps;
  private cueCool = 0;
  private shakeAmt = 0;
  private downTimer = 0;
  private hurtCooldown = 0;
  private camLead = new THREE.Vector2();
  readonly combat: Combat;
  readonly wanted: Wanted;
  readonly police: Police;
  readonly destruction: Destruction;
  readonly interiors: Interiors;
  private lock: LockMinigame;
  private wheel: WeaponWheel;
  private lockReq: LockRequest | null = null;
  private lockReport = 0;
  readonly burglary: Burglary;
  readonly robbery: Robbery;
  private bustT = 0;
  /** Seconds the player has been out of trouble driving calmly. */
  private calmT = 0;
  /** Camera yaw that follows the car while driving. */
  private carYaw = 0;
  private following = false;
  private settle = 0;

  constructor(
    private app: App,
    private session: GameSession,
  ) {
    const d = session.data;
    this.pos.set(d.position.x, 0, d.position.z);
    this.heading = d.heading;
    this.yawTarget = d.cameraYaw;
    this.player = new CharacterModel(d.appearance);
    this.player.root.position.copy(this.pos);
    this.addXray(this.player.root);
    this.group.add(this.player.root, this.fill);
    app.scene.add(this.group);
    this.prompt = new Prompt(app.layers.worldUi);

    app.rig.target.copy(this.pos).setY(1);
    app.rig.yaw = d.cameraYaw;
    app.rig.pitch = THREE.MathUtils.degToRad(35);
    app.rig.viewHeight = ZOOMS[this.zoomIndex];
    app.env.hour = (d.clock / 60) % 24;
    app.env.timeScale = 1 / 60; // 1 game minute per real second
    app.env.setWeather(d.weather, true);
    app.env.weatherBlendSpeed = 0.05;

    this.objectiveMarker = this.makeBeacon(0xffd24a);
    this.waypointMarker = this.makeBeacon(0xff3e6c);
    this.group.add(this.objectiveMarker, this.waypointMarker);
    this.buildPrologue();
    const self = this;
    this.drive = new PlayerVehicle(app, session, {
      pos: this.pos,
      get heading() {
        return self.heading;
      },
      set heading(v: number) {
        self.heading = v;
      },
      setVisible: (v) => (this.player.root.visible = v),
      hurt: (n, cause) => this.hurt(n, cause),
      freeSpot: (x, z) => this.freeSpot(x, z),
      shake: (k) => (this.shakeAmt = Math.max(this.shakeAmt, k)),
      refuel: (car) => this.refuel(car),
      lockpick: (v, done) => this.startLock(v, done),
      openTrunk: (v, done) => this.openTrunk(v, done),
      crime: (kind, x, z, bonus) => this.crime(kind, x, z, undefined, bonus),
      act: (k) => this.player.play(k),
    });
    // Crime, combat and the police.
    const pop = app.world.population;
    pop.deadUntil.clear();
    for (const [id, until] of d.dead) pop.deadUntil.set(id, until);
    this.wanted = new Wanted(pop);
    this.combat = new Combat(app, session, {
      pos: this.pos,
      get heading() {
        return self.heading;
      },
      set heading(v: number) {
        self.heading = v;
      },
      model: this.player,
      canAct: () => this.canAct(),
      crime: (kind, x, z, victim) => this.crime(kind, x, z, victim),
      hurtPlayer: (n, cause) => this.hurt(n, cause),
      shake: (k) => (this.shakeAmt = Math.max(this.shakeAmt, k * app.settings.accessibility.screenShake)),
      blast: (x, z, r) => this.destruction.blast(x, z, r, true),
    });
    this.destruction = new Destruction(app);
    this.destruction.onBreak = (_c, player, x, z) => player && this.crime('vandal', x, z);
    this.interiors = new Interiors(app, {
      pos: this.pos,
      inCar: () => this.drive.inVehicle,
      armed: () => this.combat.showingGun,
      watched: () => this.wanted.recentlySeen,
      fire: (from, yaw, w) => this.combat.npcFire(WEAPONS[w], from, yaw),
      crime: (kind, x, z) => this.crime(kind, x, z),
    });
    this.burglary = new Burglary(app, session, {
      pos: this.pos,
      inCar: () => this.drive.inVehicle,
      pickLock: (r) => this.pickLock(r),
      crime: (kind, x, z, o) => {
        this.calmT = 0;
        this.wanted.report(kind, x, z, o ?? {});
      },
      face: (x, z) => (this.heading = Math.atan2(x - this.pos.x, z - this.pos.z)),
      act: (k) => this.player.play(k),
    });
    this.robbery = new Robbery(app, session, this.interiors, this.burglary.panel, {
      pos: this.pos,
      armed: () => this.combat.showingGun,
      crime: (kind, x, z) => this.crime(kind, x, z),
    });
    this.interiors.events = {
      closed: (shop) => {
        const p = shop.prof;
        const next = p.days.some((d) => d) ? `Opens again at ${clockText(p.open)}.` : '';
        app.notify.toast({ kind: 'info', title: `${p.name} is closing`, body: `You were shown out. ${next}`, icon: 'lock' });
      },
      entered: (shop) => {
        const p = shop.prof;
        app.notify.toast({ kind: 'info', title: p.name, body: `Open ${clockText(p.open)}–${clockText(p.close % 1440)}`, icon: 'pin', duration: 2.5, silent: true });
      },
    };
    this.police = new Police(app, this.wanted, {
      pos: this.pos,
      car: () => (this.drive.inVehicle ? this.drive.car : null),
      hidden: () => this.isHidden(),
      bust: () => this.busted(),
      fire: (from, yaw, w) => this.combat.npcFire(WEAPONS[w], from, yaw),
      homeDoor: () => this.burglary.shutDoor(),
      airborne: () => this.air?.airborne ?? false,
    });
    this.wanted.events = {
      changed: (n, prev) => {
        if (n > prev) {
          app.audio.play('radio', { volume: 0.6 });
          if (prev === 0) app.notify.toast({ kind: 'warning', title: 'Wanted', body: 'Someone called the cops. Lose them to save the game again.', icon: 'star', duration: 4 });
        }
      },
      escaped: () => {
        app.audio.play('success');
        app.notify.toast({ kind: 'success', title: 'You lost them', body: 'The police have given up the search.', icon: 'starEmpty' });
      },
    };
    pop.hooks = {
      strikePlayer: (_a, dmg) => {
        if (this.drive.inVehicle) return;
        this.hurt(dmg, 'fight');
        this.player.play('hit');
        app.audio.play('punch', { volume: 0.7, pitch: 0.85 });
      },
      runOver: (a, v, killed) => {
        if (v.occupant !== 'player') return;
        this.crime(killed ? (a.role === 'cop' ? 'killCop' : 'kill') : a.role === 'cop' ? 'assaultCop' : 'runOver', a.pos.x, a.pos.z, a);
        pop.alarm(a.pos.x, a.pos.z, 30, true, a);
      },
    };
    pop.onSound = (kind, _at, vol) => app.audio.play(kind, { volume: vol, pitch: kind === 'scream' ? 0.85 + Math.random() * 0.5 : 0.8 + Math.random() * 0.4 });
    this.bus = new BusService(app, session, app.world.transit, this.drive);
    this.taxi = new TaxiService(app, session, this.drive);
    this.garage = new Garage(app, session, this.drive, { lock: (open) => (this.dialogueOpen = open) });
    this.air = new AirSystem(app, {
      pos: this.pos,
      get heading() {
        return self.heading;
      },
      set heading(v: number) {
        self.heading = v;
      },
      setVisible: (v) => (this.player.root.visible = v),
      canBoard: () => this.canAct(),
      crime: (kind, x, z, bonus) => this.crime(kind, x, z, undefined, bonus),
      hurt: (n, cause) => this.hurt(n, cause),
      explode: (x, y, z, dmg, r) => this.combat.explode(x, y, z, dmg, r, true),
      shake: (k) => (this.shakeAmt = Math.max(this.shakeAmt, k * app.settings.accessibility.screenShake)),
      wanted: this.wanted,
    });
    this.air.hiddenFrom = () => this.isHidden();
    this.flightHud = new FlightHud(app.layers.hud);
    this.lock = new LockMinigame(app.layers.hud, app.audio);
    this.wheel = new WeaponWheel(app.layers.hud);
    this.gps = new Gps(app.world.roads);
    this.gps.onCue = (text, urgent) => {
      if (this.cueCool > 0 && !urgent) return;
      this.cueCool = 2;
      app.audio.play(urgent ? 'notify' : 'tick', { volume: 0.7 });
      app.notify.toast({ kind: 'info', title: text, icon: 'pin', silent: true, duration: 2.2 });
    };
    if (this.drive.car) app.rig.target.set(this.drive.car.body.x, 1, this.drive.car.body.z);
    this.offs.push(app.input.events.on('release', (p) => p.game.includes('interact') && (this.holdTime = 0)));
  }

  // ----------------------------------------------------------------- props

  /**
   * Draws a flat silhouette of the player wherever buildings hide them, so the
   * player is never lost behind a tower in the isometric view.
   */
  private addXray(root: THREE.Object3D): void {
    const mat = new THREE.MeshBasicMaterial({ color: 0xff3e6c, depthWrite: false, depthFunc: THREE.GreaterDepth });
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      m.renderOrder = 2;
      const x = new THREE.Mesh(m.geometry, mat);
      x.renderOrder = 1;
      x.layers.set(FX_LAYER);
      m.add(x);
    }
  }

  private makeBeacon(color: number): THREE.Group {
    const g = new THREE.Group();
    const beamGeo = new THREE.CylinderGeometry(0.6, 0.6, 14, 6, 1, true);
    beamGeo.translate(0, 7, 0);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beam.layers.set(FX_LAYER);
    const ringGeo = new THREE.RingGeometry(1.1, 1.5, 12);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6) }));
    ring.position.y = 0.3;
    ring.layers.set(FX_LAYER);
    const chev = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.4) }));
    chev.position.y = 3.2;
    chev.name = 'chev';
    beam.name = 'beam';
    g.add(beam, ring, chev);
    g.visible = false;
    return g;
  }

  /** Nudges a point out of buildings/water so NPCs and props are reachable. */
  freeSpot(x: number, z: number): THREE.Vector3 {
    const q = this.app.cityQuery;
    for (let r = 0; r < 30; r += 1.5)
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (q.walkable(px, pz) && !q.buildingAt(px, pz, 1.2)) return new THREE.Vector3(px, q.groundY(px, pz), pz);
      }
    return new THREE.Vector3(x, 0, z);
  }

  private npc(speakerId: string, at: THREE.Vector3, face: number): CharacterModel {
    const a: Appearance = { ...defaultAppearance(), ...(SPEAKERS[speakerId].appearance ?? {}) } as Appearance;
    const m = new CharacterModel(a);
    m.root.position.copy(at);
    m.root.rotation.y = face;
    this.group.add(m.root);
    this.npcs.push({ model: m, home: at.clone(), face });
    return m;
  }

  private buildPrologue(): void {
    const s = this.session;
    const prologue = MISSIONS.find((m) => m.id === 'prologue')!;
    const [talk, bag, motel] = prologue.objectives.map((o) => this.freeSpot(o.target!.x, o.target!.z));
    // Keep mission data aligned with the reachable positions.
    prologue.objectives[0].target = { x: talk.x, z: talk.z };
    prologue.objectives[1].target = { x: bag.x, z: bag.z };
    prologue.objectives[2].target = { x: motel.x, z: motel.z };

    // Taco truck next to Marisol.
    const truck = new MeshBuilder();
    truck.box(-3, 0.5, -1.3, 3, 3.2, 1.3, { color: hex(0xf4f1ea) });
    truck.box(-3.02, 1.2, -1.32, 3.02, 1.6, 1.32, { color: hex(0xff3e6c), top: false });
    truck.box(1.4, 1.7, 1.28, 2.8, 2.8, 1.32, { color: hex(0x1f2a3a), top: false });
    truck.box(-2.4, 1.7, 1.28, 0.8, 2.8, 1.32, { color: hex(0x2a2236), top: false });
    truck.box(-2.6, 2.9, 1.3, 1.0, 3.0, 2.4, { color: hex(0xffb347) });
    for (const x of [-2, 2]) for (const z of [-1.35, 1.35]) truck.box(x - 0.45, 0, z - 0.15, x + 0.45, 0.9, z + 0.15, { color: hex(0x15151a) });
    truck.box(-3.2, 3.2, -0.5, -1.6, 4.2, 0.5, { color: hex(0xffd24a) });
    const truckMesh = new THREE.Mesh(truck.build(), toon({ vertexColors: true }));
    truckMesh.castShadow = truckMesh.receiveShadow = true;
    truckMesh.position.set(talk.x + 1, 0, talk.z - 4);
    this.group.add(truckMesh);
    const marisol = this.npc('marisol', talk, Math.PI * 0.85);

    // Bench + duffel bag.
    const bench = new MeshBuilder();
    bench.box(-1.6, 0.45, -0.4, 1.6, 0.6, 0.4, { color: hex(0x9b7653) });
    bench.box(-1.6, 0.6, -0.45, 1.6, 1.2, -0.3, { color: hex(0x9b7653) });
    for (const x of [-1.4, 1.4]) bench.box(x - 0.1, 0, -0.35, x + 0.1, 0.45, 0.35, { color: hex(0x3a3f4a) });
    const benchMesh = new THREE.Mesh(bench.build(), toon({ vertexColors: true }));
    benchMesh.castShadow = true;
    benchMesh.position.set(bag.x - 1.8, 0, bag.z);
    this.group.add(benchMesh);
    const duffel = new MeshBuilder();
    duffel.box(-0.55, 0, -0.3, 0.55, 0.55, 0.3, { color: hex(0x3f6b4a) });
    duffel.box(-0.2, 0.55, -0.05, 0.2, 0.75, 0.05, { color: hex(0x222222) });
    duffel.box(-0.56, 0.2, -0.31, 0.56, 0.28, 0.31, { color: hex(0xd8c8a8), top: false });
    const bagMesh = new THREE.Mesh(duffel.build(), toon({ vertexColors: true }));
    bagMesh.castShadow = true;
    bagMesh.position.copy(bag);
    bagMesh.visible = !s.data.flags.bagTaken;
    this.group.add(bagMesh);

    // Newspaper stand + vendor near the spawn.
    const newsAt = this.freeSpot(s.data.position.x + 6, s.data.position.z - 18);
    const stand = new MeshBuilder();
    stand.box(-1, 0, -0.6, 1, 1.4, 0.6, { color: hex(0x2f6fb5) });
    stand.box(-1.1, 1.4, -0.7, 1.1, 1.55, 0.7, { color: hex(0xf4f1ea) });
    stand.box(-0.8, 0.9, 0.61, 0.8, 1.3, 0.63, { color: hex(0xf6ead7), top: false });
    const standMesh = new THREE.Mesh(stand.build(), toon({ vertexColors: true }));
    standMesh.castShadow = true;
    standMesh.position.set(newsAt.x + 1.6, 0, newsAt.z);
    this.group.add(standMesh);
    this.npc('vendor', newsAt, 0.4);

    // Cash pickups scattered around the start.
    const cashSpots = [
      [s.data.position.x - 4, s.data.position.z + 12],
      [talk.x - 10, talk.z + 6],
      [motel.x + 8, motel.z + 6],
    ];
    cashSpots.forEach(([x, z], i) => {
      const id = `cash${i}`;
      if (s.data.flags[id]) return;
      const at = this.freeSpot(x, z);
      const g = new THREE.Group();
      const note = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.4), toon({ color: 0x6cc76a }));
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.42), toon({ color: 0xf2e6c2 }));
      g.add(note, band);
      g.position.set(at.x, 0.6, at.z);
      g.castShadow = true;
      this.group.add(g);
      this.pickups.push({ mesh: g, base: 0.6, id });
      this.interactables.push({
        id,
        position: at,
        radius: 1.8,
        verb: 'Pick up',
        label: 'Cash',
        enabled: () => !s.data.flags[id],
        onInteract: () => {
          s.data.flags[id] = true;
          g.visible = false;
          const amount = [40, 25, 60][i];
          s.addMoney(amount);
          this.app.notify.toast({ kind: 'money', title: `+${formatMoney(amount)}`, body: 'Found some cash', silent: true });
          this.app.audio.play('money');
        },
      });
    });

    // Interactions.
    this.interactables.push({
      id: 'marisol',
      position: talk,
      radius: 2.6,
      verb: 'Talk',
      label: 'Marisol',
      enabled: () => true,
      onInteract: () => {
        const first = s.objective?.id === 'talk';
        this.faceTowards(marisol, this.pos);
        this.openDialogue(first ? 'marisol' : 'marisolAfter', () => {
          if (s.completeObjective('talk')) this.onObjectiveAdvanced();
        });
      },
    });
    this.interactables.push({
      id: 'newsie',
      position: newsAt,
      radius: 2.4,
      verb: 'Talk',
      label: 'Newspaper Vendor',
      enabled: () => true,
      onInteract: () => this.openDialogue('newsie'),
    });
    this.interactables.push({
      id: 'bag',
      position: bag,
      radius: 2,
      verb: 'Pick up',
      label: 'Duffel Bag',
      hold: 0.8,
      enabled: () => !s.data.flags.bagTaken && s.objective?.id === 'bag',
      onInteract: () => {
        s.data.flags.bagTaken = true;
        bagMesh.visible = false;
        s.addItem('duffel');
        s.addItem('photo');
        this.app.notify.toast({ kind: 'item', title: ITEMS.duffel.name, body: 'Added to inventory' });
        this.app.bus.emit('item:pickup', 'duffel');
        if (s.completeObjective('bag')) this.onObjectiveAdvanced();
      },
    });
  }

  private faceTowards(m: CharacterModel, p: THREE.Vector3): void {
    const n = this.npcs.find((x) => x.model === m);
    if (!n) return;
    n.face = Math.atan2(p.x - n.home.x, p.z - n.home.z);
  }

  openDialogue(id: string | DialogueDef, done?: (emits: string[]) => void): void {
    const def = typeof id === 'string' ? DIALOGUES[id] : id;
    if (!def) return;
    this.dialogueOpen = true;
    this.session.data.stats.conversations++;
    this.app.bus.emit('dialogue:start', def.id);
    this.app.screens.push(
      new DialogueScreen(def, this.session.data.appearance, (emits) => {
        this.dialogueOpen = false;
        for (const e of emits) this.app.bus.emit(e, def.id);
        done?.(emits);
      }),
    );
  }

  private onObjectiveAdvanced(): void {
    const s = this.session;
    const obj = s.objective;
    if (obj) {
      this.app.notify.toast({ kind: 'mission', title: 'New objective', body: obj.text });
    }
  }

  private completeMission(): void {
    const s = this.session;
    const m = MISSIONS.find((x) => x.id === 'prologue')!;
    s.addMoney(m.reward);
    s.addItem('motelKey');
    this.app.notify.banner('mission-passed', m.title, '', `+${formatMoney(m.reward)}`);
    setTimeout(() => {
      s.pushMessage('Unknown', `Glad you made it, ${s.data.appearance.firstName}. Room 12 is yours. Get some sleep. We start tomorrow.`);
      this.app.notify.toast({ kind: 'message', title: 'New message', body: 'Unknown: "Glad you made it…"' });
    }, 5200);
    setTimeout(() => this.app.notify.toast({ kind: 'info', title: 'End of the Phase 1 prologue', body: 'Free roam unlocked. More story arrives in Phase 5.', duration: 7 }), 9000);
    this.app.saveGame('auto', false);
  }

  /** Called when gameplay first becomes visible. */
  onEnterPlay(fresh: boolean): void {
    const s = this.session;
    const m = s.mission;
    if (fresh && m) {
      setTimeout(() => this.app.notify.banner('mission-start', m.title, m.chapter), 600);
    } else {
      this.app.notify.toast({ kind: 'info', title: 'Welcome back', body: s.missionTitle, icon: 'home' });
    }
    this.district = '';
    // Back from a night in the cells: the bag is gone, the trunks are not.
    const carry = this.app.arrestCarry;
    if (carry) {
      this.app.arrestCarry = null;
      s.data.inventory = confiscate(s.data.inventory);
      s.data.equipped = 'fists';
      this.combat.equip('fists', true);
      s.events.emit('inventory', { stacks: s.data.inventory });
      const kept = Object.keys(carry.trunks).length > 0;
      setTimeout(() => this.app.notify.toast({ kind: 'warning', title: 'Belongings confiscated', body: kept ? 'The police kept your bag. What was in your cars\' trunks is safe.' : 'The police kept everything you were carrying.', icon: 'lock' }), 1200);
    }
  }

  /** The trunk screen for one of your cars. */
  private openTrunk(v: Vehicle, done: () => void): void {
    const s = this.session;
    const slots = trunkSlots(v.spec);
    this.dialogueOpen = true;
    this.liftWant = true;
    this.app.screens.push(
      new TrunkScreen({
        car: vehicleName(v.spec),
        slots,
        bagSlots: BAG_SLOTS,
        bag: () => s.data.inventory,
        trunk: () => v.trunk,
        move: (dir, id, qty) => {
          const n = dir === 'in' ? (canStore(id) ? transfer(s.data.inventory, v.trunk, id, qty, slots) : 0) : transfer(v.trunk, s.data.inventory, id, qty, BAG_SLOTS);
          if (!n) return 0;
          v.trunkRev++;
          if (!s.data.inventory.some((x) => x.id === s.data.equipped)) this.combat.equip('fists', true);
          s.events.emit('inventory', { stacks: s.data.inventory });
          return n;
        },
        onClose: () => {
          this.dialogueOpen = false;
          this.liftWant = false;
          done();
        },
      }),
    );
  }

  // ----------------------------------------------------------------- input

  /**
   * Gameplay presses, routed here by GameScreen only when no screen consumed
   * them — so the key that closes a dialogue can never re-trigger an interaction.
   */
  onPress(game: string[]): void {
    const c = this.app.settings.controls;
    const turnable = !this.drive.driving && !this.air.flying;
    if (game.includes('cameraLeft') && turnable) {
      this.yawTarget += Math.PI / 2;
      this.app.bus.emit('tut:camera', null);
      this.app.audio.play('whoosh', { volume: 0.4 });
    }
    if (game.includes('cameraRight') && turnable) {
      this.yawTarget -= Math.PI / 2;
      this.app.bus.emit('tut:camera', null);
      this.app.audio.play('whoosh', { volume: 0.4 });
    }
    const zin = game.includes(c.invertZoom ? 'zoomOut' : 'zoomIn');
    const zout = game.includes(c.invertZoom ? 'zoomIn' : 'zoomOut');
    if (zin || zout) {
      const n = clamp(this.zoomIndex + (zin ? -1 : 1), 0, ZOOMS.length - 1);
      if (n !== this.zoomIndex) {
        this.zoomIndex = n;
        this.app.bus.emit('tut:camera', null);
        this.app.audio.play('tab', { pitch: zin ? 1.2 : 0.8, volume: 0.5 });
      }
    }
    if (this.downTimer > 0 || this.bustT > 0) return;
    // Lock minigame: tap to pick, anything that moves you away gives up.
    if (this.lock.active) {
      if (game.includes('interact') || game.includes('attack')) this.lock.tap();
      return;
    }
    if (game.includes('reload') && !this.drive.inVehicle) this.combat.reload();
    if (this.air.onPress(game) || this.air.flying) return;
    if (this.bus.onPress(game) || this.taxi.onPress(game)) return;
    if (this.drive.onPress(game)) return;
    if (this.drive.inVehicle) return;
    if (game.includes('sprint') && c.toggleSprint) this.sprintToggle = !this.sprintToggle;
    if (game.includes('interact') && this.focused && !this.focused.hold) {
      this.focused.onInteract();
    }
  }

  // ----------------------------------------------------------------- update

  update(dt: number, paused: boolean): void {
    const app = this.app;
    const s = this.session;
    const rig = app.rig;
    if (paused) {
      this.prompt.hide();
      return;
    }
    s.data.playTime += dt;
    s.data.clock += dt;
    this.app.world.minutes = s.data.clock;
    this.hurtCooldown -= dt;
    if (this.downTimer > 0) {
      this.downTimer -= dt;
      if (this.downTimer <= 0) this.respawn();
    }

    // Weather drifts from one state to a neighbouring one (fog mostly at dawn).
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      const next = nextWeather(app.env.weather, (s.data.clock / 60) % 24, Math.random);
      this.weatherTimer = next === 'storm' ? 90 + Math.random() * 120 : 180 + Math.random() * 220;
      app.env.setWeather(next);
      s.data.weather = next;
    }

    this.updateCrime(dt);

    // Movement (camera-relative, isometric).
    const blocked = this.dialogueOpen || app.screens.top?.pausesGame === true || this.drive.inVehicle || this.air.flying || this.downTimer > 0 || this.bustT > 0 || this.lock.active || this.wheel.open;
    // Right stick: a flick turns the camera a quarter turn, like the bumpers.
    const rx = app.input.padAxes.rx;
    if (!blocked && !this.drive.driving && !this.air.flying && app.input.device === 'gamepad') {
      if (Math.abs(rx) > 0.75 && !this.camFlick) {
        this.camFlick = true;
        this.yawTarget += rx < 0 ? Math.PI / 2 : -Math.PI / 2;
        app.bus.emit('tut:camera', null);
        app.audio.play('whoosh', { volume: 0.4 });
      } else if (Math.abs(rx) < 0.3) this.camFlick = false;
    }
    const mv = blocked ? { x: 0, y: 0 } : app.input.moveVector();
    const moving = Math.hypot(mv.x, mv.y) > 0.01;
    const c = app.settings.controls;
    const wantSprint = (c.toggleSprint ? this.sprintToggle : app.input.isDown('sprint')) && moving;
    const staminaMax = s.data.appearance.origin === 'drifter' ? 125 : 100;
    this.staminaLock = Math.max(0, this.staminaLock - dt);
    this.sprinting = wantSprint && s.data.stamina > 0 && this.staminaLock <= 0;
    if (this.sprinting) {
      s.data.stamina = Math.max(0, s.data.stamina - dt * 18);
      if (s.data.stamina <= 0) {
        this.staminaLock = 1.5;
        if (c.toggleSprint) this.sprintToggle = false;
      }
      this.sprintTime += dt;
      s.data.stats.sprintTime += dt;
      if (this.sprintTime > 1.5) app.bus.emit('tut:sprinted', null);
    } else {
      this.regenTimer = moving ? this.regenTimer : this.regenTimer + dt;
      s.data.stamina = Math.min(staminaMax, s.data.stamina + dt * (moving ? 8 : 22));
    }
    // Field medics heal over time.
    if (s.data.appearance.origin === 'medic' && s.data.health < 100) s.setHealth(s.data.health + dt * 1.5);

    const walk = app.input.isDown('walk');
    const target = moving ? (this.sprinting ? 8.2 : walk ? 2.2 : 4.6) : 0;
    this.speed += (target - this.speed) * damp(10, dt);
    if (moving) {
      const dir = rig.screenToWorldDir(mv.x, mv.y);
      const want = this.combat.aimYaw ?? Math.atan2(dir.x, dir.y);
      this.heading = angleLerp(this.heading, want, damp(14, dt));
      const prevX = this.pos.x;
      const prevZ = this.pos.z;
      const mag = Math.min(1, Math.hypot(mv.x, mv.y));
      const nx = this.pos.x + dir.x * this.speed * mag * dt;
      const nz = this.pos.z + dir.y * this.speed * mag * dt;
      const r = app.cityQuery.resolve(nx, nz, 0.45, prevX, prevZ);
      this.pos.x = r.x;
      this.pos.z = r.z;
      const d = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ);
      this.moved += d;
      s.data.stats.distance += d;
      if (this.moved > 6) app.bus.emit('tut:moved', null);
      this.stepTimer -= dt * (this.speed / 4.6);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.36;
        app.audio.play('step', { pitch: 0.8 + Math.random() * 0.4, volume: this.sprinting ? 1 : 0.6 });
      }
    }
    if (!moving && this.combat.aimYaw !== null) this.heading = angleLerp(this.heading, this.combat.aimYaw, damp(20, dt));
    this.drive.update(dt);
    this.air.update(dt, app.rig.target, this.dialogueOpen || app.screens.top?.pausesGame === true || this.downTimer > 0 || this.bustT > 0);
    this.flightHud.update(this.air.phase === 'flying' ? this.air.mine : null, this.air.altitude);
    this.bus.update(dt, app.rig.target, s.data.clock % 1440);
    this.taxi.update(dt, app.rig.target);
    this.garage.update(dt, app.rig.target);
    this.drive.footCollide(dt);
    if (!this.air.flying && !this.drive.inVehicle) this.air.pushOut(this.pos);
    this.combat.update(dt);
    this.destruction.update(dt);
    this.interiors.update(dt, app.world.minutes);
    this.burglary.update(dt);
    this.robbery.update(dt);
    // Follow the walking surface (piers and docks stand above the ground).
    const car = this.drive.car;
    const plane = this.air.phase === 'flying' ? this.air.mine : null;
    const gy = plane ? plane.st.y : car && this.drive.inVehicle ? car.body.y : app.cityQuery.groundY(this.pos.x, this.pos.z);
    this.groundY += (gy - this.groundY) * damp(12, dt);
    const bike = this.drive.bike;
    if (bike?.view && this.drive.mountK > 0) this.placeRider(bike, dt);
    else {
      this.player.root.position.set(this.pos.x, this.groundY, this.pos.z);
      this.player.root.rotation.set(0, this.heading, 0);
      if (this.player.pose === 'ride') this.player.pose = 'none';
      this.player.update(dt, this.drive.phase === 'enter' || this.drive.walking ? 1 : this.speed / 4.6);
    }

    // NPCs idle and turn towards the player when close.
    for (const n of this.npcs) {
      const near = n.home.distanceTo(this.pos) < 6;
      const want = near ? Math.atan2(this.pos.x - n.home.x, this.pos.z - n.home.z) : n.face;
      n.model.root.rotation.y = angleLerp(n.model.root.rotation.y, want, damp(4, dt));
      n.model.update(dt, 0);
    }
    for (const p of this.pickups) {
      p.mesh.rotation.y += dt * 2;
      p.mesh.position.y = p.base + Math.sin(performance.now() / 300) * 0.15;
    }

    // Keep the player visible: dithered see-through circle in front of them.
    this.cutPoint.copy(this.pos).setY(this.groundY + 1.1);
    // Open a see-through hole only while a building actually hides the player.
    this.occlusionTimer -= dt;
    if (this.occlusionTimer <= 0) {
      this.occlusionTimer = 0.1;
      this.occluded = this.isPlayerHidden();
    }
    this.cutAmount = clamp(this.cutAmount + (this.occluded ? dt * 5 : -dt * 3), 0, 1);
    const open = 1 - (1 - this.cutAmount) ** 3;
    setCutaway(app.rig.camera, this.cutPoint, rig.viewHeight * (this.interiors.current ? 0.16 : 0.24) * open);
    this.fill.position.set(this.pos.x, 5, this.pos.z);
    this.fill.intensity = 14 + app.env.state.night * 26;

    // Camera follow: in a car it looks ahead along the velocity and pulls back with speed.
    const smooth = 3 + (1 - c.cameraSmoothing) * 12;
    let zoom = ZOOMS[this.zoomIndex];
    if (car && this.drive.driving) {
      const b = car.body;
      const sp = car.speed;
      this.camLead.x += (b.vx * 0.55 - this.camLead.x) * damp(1.6, dt);
      this.camLead.y += (b.vz * 0.55 - this.camLead.y) * damp(1.6, dt);
      const lim = 6 + zoom * 0.18;
      const ll = Math.hypot(this.camLead.x, this.camLead.y);
      if (ll > lim) this.camLead.multiplyScalar(lim / ll);
      zoom *= 1 + Math.min(0.55, sp / 55);
    } else if (plane) {
      // Flying: look well ahead and pull back with speed and height.
      const st = plane.st;
      const hs = st.speed * Math.cos(st.pitch);
      const lead = plane.spec.vtol ? 0.8 : 1.1;
      this.camLead.x += (Math.sin(st.yaw) * hs * lead - this.camLead.x) * damp(1.2, dt);
      this.camLead.y += (Math.cos(st.yaw) * hs * lead - this.camLead.y) * damp(1.2, dt);
      const lim = 10 + zoom * 0.45;
      const ll = Math.hypot(this.camLead.x, this.camLead.y);
      if (ll > lim) this.camLead.multiplyScalar(lim / ll);
      zoom *= 1 + Math.min(0.55, st.speed / 100) + Math.min(0.5, this.air.altitude / 280) + Math.min(0.6, plane.spec.length / 45);
    } else this.camLead.multiplyScalar(1 - damp(3, dt));
    // A screen docked at the bottom (the trunk): nudge the view so the car stays in sight above it.
    this.lift += ((this.liftWant ? 1 : 0) - this.lift) * damp(5, dt);
    const lf = this.lift * rig.viewHeight * 0.27;
    const ld = rig.screenToWorldDir(0, -1);
    const fx = this.pos.x + this.camLead.x + ld.x * lf;
    const fz = this.pos.z + this.camLead.y + ld.y * lf;
    const k = damp(this.drive.driving || plane ? Math.max(smooth, 6) : smooth, dt);
    rig.target.x += (fx - rig.target.x) * k;
    rig.target.z += (fz - rig.target.z) * k;
    rig.target.y = 1 + this.groundY;
    if ((car && this.drive.driving) || plane) {
      // Behind the car: the view turns to face where the car is going, lagging
      // behind and rate-limited so fast spins and slides don't whip it round.
      if (plane) {
        if (Math.abs(plane.st.speed) > 3) this.carYaw = angleLerp(this.carYaw, plane.st.yaw + Math.PI, damp(1.1, dt));
      } else if (car && car.forward > 2.5) this.carYaw = angleLerp(this.carYaw, car.body.yaw + Math.PI, damp(1.4, dt));
      let d = this.carYaw - rig.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const max = 1.1 * dt;
      rig.yaw += clamp(d * damp(2.2, dt), -max, max);
      this.yawTarget = rig.yaw;
      this.following = true;
    } else {
      if (this.following) {
        // Back on foot: settle on the nearest of the four isometric angles.
        this.following = false;
        this.settle = 1.5;
        this.yawTarget = Math.PI / 4 + Math.round((rig.yaw - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2);
      }
      this.carYaw = rig.yaw;
      this.settle -= dt;
      rig.yaw = angleLerp(rig.yaw, this.yawTarget, damp(this.settle > 0 ? 3 : 10, dt));
    }
    rig.viewHeight += (zoom - rig.viewHeight) * damp(this.drive.driving || plane ? 2.5 : 8, dt);
    // Impact shake (integer pixels).
    if (this.shakeAmt > 0.01 && !app.reduceMotion) {
      const a = Math.round(this.shakeAmt * 4);
      rig.shake.set(Math.round((Math.random() * 2 - 1) * a), Math.round((Math.random() * 2 - 1) * a));
    } else rig.shake.set(0, 0);
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.2);

    // District changes.
    const dist = app.cityQuery.district(this.pos.x, this.pos.z);
    if (dist.id !== this.district) {
      this.district = dist.id;
      app.notify.location(dist.name, dist.tagline, dist.color);
    }

    // Markers.
    const obj = s.objective;
    this.objectiveMarker.visible = !!obj?.target;
    if (obj?.target) this.objectiveMarker.position.set(obj.target.x, 0, obj.target.z);
    const wp = s.data.waypoint;
    this.waypointMarker.visible = !!wp;
    this.cueCool -= dt;
    this.gps.update(dt, this.pos, this.heading, wp, this.drive.driving ? 'drive' : 'walk');
    if (wp) {
      this.waypointMarker.position.set(wp.x, 0, wp.z);
      if (Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < (this.drive.driving ? 14 : 3)) {
        s.setWaypoint(null);
        app.notify.toast({ kind: 'info', title: 'Waypoint reached', icon: 'pin' });
      }
    }
    for (const m of [this.objectiveMarker, this.waypointMarker]) {
      // Fade the beam out up close so it never hides the NPC or prop it marks.
      const beam = m.getObjectByName('beam') as THREE.Mesh | undefined;
      if (beam) {
        const near = clamp((Math.hypot(m.position.x - this.pos.x, m.position.z - this.pos.z) - 2) / 8, 0, 1);
        (beam.material as THREE.MeshBasicMaterial).opacity = 0.32 * near;
        beam.visible = near > 0.01;
      }
      const chev = m.getObjectByName('chev');
      if (chev) {
        chev.rotation.y += dt * 2.5;
        chev.position.y = 3.2 + Math.sin(performance.now() / 260) * 0.25;
      }
    }

    // Reaching the motel completes the prologue.
    if (obj?.id === 'motel' && obj.target && Math.hypot(obj.target.x - this.pos.x, obj.target.z - this.pos.z) < 3.2) {
      if (s.completeObjective('motel') === 'completed') this.completeMission();
    }

    this.updateInteraction(dt);
  }

  // ------------------------------------------------------------ crime

  /** On foot, free to swing or shoot. */
  private canAct(): boolean {
    return !this.drive.inVehicle && !this.air?.flying && !this.dialogueOpen && this.downTimer <= 0 && this.bustT <= 0 && !this.lock.active && !this.wheel.open && this.app.screens.top?.pausesGame !== true;
  }

  /** A crime by the player: witnesses may report it. */
  crime(kind: CrimeKind, x: number, z: number, victim?: Actor, bonus = 0): void {
    this.calmT = 0;
    // Inside a bank the cameras see everything.
    const certain = this.interiors?.watchedByCameras() || undefined;
    this.wanted.report(kind, x, z, { victim, bonus, certain });
  }

  private startLock(v: Vehicle, done: () => void): void {
    this.pickLock({
      tier: vehicleTier(v.spec),
      name: vehicleName(v.spec),
      valid: () => Math.hypot(v.body.x - this.pos.x, v.body.z - this.pos.z) < 4 && v.occupant === null,
      tick: () => this.crime('theftAttempt', v.body.x, v.body.z, undefined, vehicleTier(v.spec) >= 3 ? 1 : 0),
      done,
      failed: () => {},
      at: { x: v.body.x, z: v.body.z },
    });
  }

  /** Starts the lock minigame (car doors, front doors, safes). */
  pickLock(r: LockRequest & { at?: { x: number; z: number } }): void {
    this.lockReq = r;
    this.lockReport = 0;
    this.player.pose = 'brace';
    if (r.at) this.heading = Math.atan2(r.at.x - this.pos.x, r.at.z - this.pos.z);
    this.lock.start(
      r.tier,
      r.name,
      () => {
        this.lockReq = null;
        this.player.pose = 'none';
        r.done();
      },
      () => {
        this.lockReq = null;
        this.player.pose = 'none';
        r.failed();
      },
      { passes: r.passes, title: r.title },
    );
  }

  /** Wanted level, police, the lock minigame and the weapon wheel. */
  private updateCrime(dt: number): void {
    const app = this.app;
    const car = this.drive.inVehicle ? this.drive.car : null;
    // People around react to the player.
    app.world.population.player = { pos: this.pos, inCar: !!car || this.air.flying, armed: this.combat.showingGun, out: this.downTimer > 0 || this.bustT > 0, car };
    // Picking a lock: anyone watching sees a car being broken into.
    if (this.lock.active) {
      this.lock.update(dt);
      const r = this.lockReq;
      const mv = app.input.moveVector();
      if (!r || Math.hypot(mv.x, mv.y) > 0.5 || !r.valid()) this.lock.cancel();
      else {
        this.lockReport -= dt;
        if (this.lockReport <= 0) {
          this.lockReport = 1.5;
          r.tick?.();
        }
      }
    }
    // Weapon wheel: hold to open (time slows), release to equip.
    const wantWheel = app.input.isDown('weaponWheel') && this.canActOrWheel();
    if (wantWheel && !this.wheel.open) {
      const c = this.combat;
      this.wheel.show(c.owned(), c.weapon.id, (w) => {
        if (w.kind === 'melee') return '∞';
        const a = c.ammoOf(w);
        return w.kind === 'gun' ? `${a.clip} / ${a.spare}` : `×${a.clip}`;
      });
      app.timeScale = 0.25;
      app.audio.play('whoosh', { volume: 0.4 });
    } else if (this.wheel.open && !wantWheel) {
      const w = this.wheel.close();
      app.timeScale = 1;
      if (w && w.id !== this.combat.weapon.id) this.combat.equip(w.id);
    }
    if (this.wheel.open) {
      const m = app.input.mouse;
      const mv = app.input.moveVector();
      if (Math.hypot(mv.x, mv.y) > 0.3) this.wheel.point(mv.x, -mv.y);
      else this.wheel.point((m.x - app.renderer.cssWidth / 2) / 120, (m.y - app.renderer.cssHeight / 2) / 120);
    }
    // Police and the escape clock.
    this.police.update(dt);
    const calm = !this.air.airborne && (!car || (car.speed < 15 && this.calmT > 2));
    this.calmT = car && car.speed > 15 ? 0 : this.calmT + dt;
    this.wanted.update(dt, this.pos.x, this.pos.z, this.isHidden(), calm);
    // Busted: hands cuffed, then the last save is loaded.
    if (this.bustT > 0) {
      this.bustT -= dt;
      if (this.bustT <= 0) this.afterBust();
    }
  }

  private canActOrWheel(): boolean {
    return !this.drive.inVehicle && !this.air.flying && !this.dialogueOpen && this.downTimer <= 0 && this.bustT <= 0 && !this.lock.active && this.app.screens.top?.pausesGame !== true;
  }

  /** Caught by the police. */
  private busted(): void {
    if (this.bustT > 0 || this.downTimer > 0) return;
    const app = this.app;
    this.bustT = 4;
    if (this.drive.inVehicle) this.drive.forceOut();
    this.air.forceOut();
    this.player.root.visible = true;
    this.player.pose = 'cuffed';
    this.lock.cancel();
    this.burglary.abort();
    this.robbery.abort();
    app.audio.play('cuffs');
    setTimeout(() => app.audio.play('busted'), 300);
    app.notify.banner('down', 'Busted', 'Arrested');
  }

  private afterBust(): void {
    const app = this.app;
    this.player.pose = 'none';
    this.wanted.clear();
    this.police.reset();
    this.interiors.reset();
    this.burglary.abort();
    this.robbery.abort();
    const latest = app.saves.latest();
    if (latest) {
      // Everything since the last save is lost (stolen cars and cash included),
      // and the bag is emptied, but what sits in your cars' trunks stays there.
      app.arrestCarry = { trunks: this.drive.trunkSnapshot() };
      this.bustT = 0.01;
      setTimeout(() => app.loadGame(latest.slot), 0);
      return;
    }
    // No save to go back to: released from the station, lighter in the wallet.
    const s = this.session;
    let best = app.city.spawn;
    let bd = Infinity;
    for (const st of app.city.structures) {
      if (st.kind !== 'police') continue;
      const d = Math.hypot(st.x - this.pos.x, st.z - this.pos.z);
      if (d < bd) {
        bd = d;
        best = { x: st.x + Math.sin(st.rot) * (st.d / 2 + 4), z: st.z + Math.cos(st.rot) * (st.d / 2 + 4) };
      }
    }
    const at = this.freeSpot(best.x, best.z);
    this.pos.set(at.x, 0, at.z);
    app.rig.target.set(at.x, 1, at.z);
    const fine = Math.floor(s.data.money * 0.3);
    s.addMoney(-fine);
    app.notify.toast({ kind: 'info', title: 'Released on bail', body: fine > 0 ? `Fine: ${formatMoney(fine)}` : 'They let you go with a warning.', icon: 'lock' });
  }

  private updateInteraction(dt: number): void {
    const app = this.app;
    let best: Interactable | null = null;
    let bestD = Infinity;
    if (!this.dialogueOpen && !this.drive.inVehicle && !this.air.flying && this.downTimer <= 0 && this.bustT <= 0 && !this.lock.active) {
      for (const it of [...this.interactables, ...this.drive.interactables(), ...this.bus.interactables(), ...this.taxi.interactables(), ...this.air.interactables(), ...this.garage.interactables(), ...this.shopInteractables(), ...this.burglary.interactables()]) {
        if (!it.enabled()) continue;
        const d = Math.hypot(it.position.x - this.pos.x, it.position.z - this.pos.z);
        if (d < it.radius && d < bestD) {
          best = it;
          bestD = d;
        }
      }
    }
    if (best !== this.focused) {
      this.focused = best;
      this.holdTime = 0;
      if (best) app.audio.play('hover', { pitch: 0.7 });
    }
    if (!best) {
      this.prompt.hide();
      return;
    }
    if (best.hold && app.input.isDown('interact')) {
      this.holdTime += dt;
      if (this.holdTime >= best.hold) {
        this.holdTime = 0;
        best.onInteract();
        this.focused = null;
      }
    }
    const p = app.rig.worldToScreen(new THREE.Vector3(best.position.x, 2.6, best.position.z), app.renderer.cssWidth, app.renderer.cssHeight);
    this.prompt.show(best.verb, best.label, p.x, p.y, best.hold ? this.holdTime / best.hold : -1);
  }

  /** Player world position (for HUD and map). */
  /** Casts rays from the player's feet and head towards the camera. */
  private isPlayerHidden(): boolean {
    const d = this.app.rig.camera.getWorldDirection(this.toCamera).negate();
    const q = this.app.cityQuery;
    // Start a little out from the player so the building they hug doesn't count as "in front" from inside.
    // Only when the whole body is behind something: the see-through circle should be rare.
    const y0 = this.groundY;
    for (const y of [0.5, 1.8]) {
      if (!q.rayHitsBuilding(this.pos.x + d.x * 0.6, y0 + y + d.y * 0.6, this.pos.z + d.z * 0.6, d.x, d.y, d.z)) return false;
    }
    return true;
  }

  get position(): THREE.Vector3 {
    return this.pos;
  }
  get facing(): number {
    return this.heading;
  }
  get cameraYaw(): number {
    return this.app.rig.yaw;
  }
  get isSprinting(): boolean {
    return this.sprinting;
  }

  writeToSession(): void {
    const d = this.session.data;
    d.position = { x: this.pos.x, z: this.pos.z };
    d.heading = this.heading;
    d.cameraYaw = this.yawTarget;
    d.weather = this.app.env.weather;
    d.vehicles = this.drive.save();
    d.dead = [...this.app.world.population.deadUntil.entries()];
  }

  private seatAt = new THREE.Vector3();
  private seatQ = new THREE.Quaternion();
  private standQ = new THREE.Quaternion();

  /** On a bike: from standing beside it, a hop and a leg over onto the saddle (and back). */
  private placeRider(v: Vehicle, dt: number): void {
    const m = this.player;
    const view = v.view!;
    const k = this.drive.mountK;
    const e = k * k * (3 - 2 * k);
    view.chassis.updateMatrixWorld(true);
    const seat = riderSeat(v.spec);
    this.seatAt.set(0, seat.y - m.hipHeight + 0.04, seat.z).applyMatrix4(view.chassis.matrixWorld);
    view.chassis.getWorldQuaternion(this.seatQ);
    this.standQ.setFromAxisAngle(Y_UP, this.heading);
    const st = this.drive.phase === 'exit' ? this.drive.dismountAt : this.pos;
    const sx = st.x;
    const sz = st.z;
    const sy = this.app.cityQuery.groundY(sx, sz);
    m.root.position.set(sx + (this.seatAt.x - sx) * e, sy + (this.seatAt.y - sy) * e + Math.sin(Math.PI * k) * 0.3, sz + (this.seatAt.z - sz) * e);
    m.root.quaternion.copy(this.standQ).slerp(this.seatQ, e);
    m.root.visible = true;
    m.pose = k > 0.55 ? 'ride' : 'none';
    m.rideLean = v.spec.extras.includes('fairing') ? Math.min(1, 0.4 + v.speed / 40) : v.spec.extras.includes('cruiser') ? -0.3 : 0.2;
    m.update(dt, 0);
  }

  /** Inside a shop you walked into unseen. */
  private isHidden(): boolean {
    return !this.drive.inVehicle && ((!!this.interiors.current && this.interiors.hidden) || (this.burglary.inHome && !this.wanted.recentlySeen));
  }

  private shopTalk: Interactable | null = null;

  /** The clerk of the shop you're standing in, when they're there to serve. */
  private shopInteractables(): Interactable[] {
    const shop = this.interiors.current;
    if (!shop) return [];
    const clerk = this.interiors.clerkOf(shop);
    if (!clerk) return [];
    const it = (this.shopTalk ??= {
      id: 'shop',
      position: new THREE.Vector3(),
      radius: 2.6,
      verb: 'Buy',
      label: 'Clerk',
      enabled: () => true,
      onInteract: () => {},
    });
    if (this.robbery.active) return [];
    it.position.copy(clerk.pos);
    const cat = shop.prof.category;
    const who = cat === 'bank' ? 'teller' : 'clerk';
    it.label = `${shop.prof.name} ${who}`;
    if (this.combat.showingGun) {
      // Gun out: the counter turns into a hold-up.
      it.verb = 'Rob';
      it.hold = 0.6;
      it.radius = cat === 'bank' ? 4.2 : 3.2;
      it.onInteract = () => this.robbery.start(shop, clerk);
    } else {
      it.verb = shop.prof.stock.length ? 'Buy' : cat === 'cars' ? 'Browse' : 'Talk';
      it.hold = undefined;
      it.radius = 2.6;
      it.onInteract = () => this.shop(shop, clerk);
    }
    return [it];
  }

  /** Buying at the counter: the clerk says hello, then the shop screen. */
  private shop(shop: Shop, clerk: Actor): void {
    const s = this.session;
    const prof = shop.prof;
    const hour = (this.app.world.minutes % 1440) / 60;
    const hello = hour < 12 ? 'Morning!' : hour < 18 ? 'Afternoon.' : 'Evening.';
    const cat = prof.category;
    const greeting =
      cat === 'guns'
        ? `${hello} Everything on the wall is legal, the paperwork is quick.`
        : cat === 'cars'
          ? `${hello} Every one of these runs. Mostly. Have a look around.`
          : cat === 'bar'
            ? `${hello} What are we drinking?`
            : cat === 'food' || cat === 'cafe'
              ? `${hello} For here or to go?`
              : `${hello} What can I get you?`;
    const entries: ShopEntry[] = cat === 'cars' ? this.carEntries() : prof.stock.map((st, i) => this.stockEntry(st, i));
    if (!entries.length) {
      this.openDialogue(shopDialogue(prof.name, [], s.data.money, greeting));
      return;
    }
    const name = `${prof.name.charAt(0)}${prof.name.slice(1).toLowerCase()}`;
    const kind: Record<string, string> = { guns: 'Gun store', pawn: 'Pawn shop', fireworks: 'Fireworks', mart: 'Convenience store', pharmacy: 'Pharmacy', hardware: 'Hardware', food: 'Restaurant', cafe: 'Café', bar: 'Bar', cars: 'Used car lot' };
    const screen: ShopScreen = new ShopScreen({
      title: prof.name,
      kind: kind[cat] ?? 'Shop',
      icon: cat === 'guns' ? 'gun' : cat === 'cars' ? 'car' : cat === 'fireworks' ? 'bomb' : cat === 'pharmacy' ? 'bandage' : 'bag',
      speaker: clerk.model.appearance ? `${name} ${cat === 'cars' ? 'dealer' : 'clerk'}` : 'Clerk',
      greeting,
      entries,
      money: () => s.data.money,
      buy: (e) => {
        const err = cat === 'cars' ? this.buyCar(shop, e) : this.buyStock(prof.stock[Number(e.key)]);
        if (!err && cat !== 'cars') {
          const st = prof.stock[Number(e.key)];
          const w = Object.values(WEAPONS).find((x) => x.item === st.item);
          if (w && (w.kind === 'melee' || w.kind === 'gun')) screen.markOwned(e);
        }
        return err;
      },
      onClose: () => {
        this.dialogueOpen = false;
      },
    });
    this.dialogueOpen = true;
    s.data.stats.conversations++;
    this.app.screens.push(screen);
  }

  /** One shelf item as a shop entry. */
  private stockEntry(st: StockItem, i: number): ShopEntry {
    const s = this.session;
    const w = Object.values(WEAPONS).find((x) => x.item === st.item);
    const it = ITEMS[st.item];
    if (w) {
      const single = w.kind === 'melee' || w.kind === 'gun';
      const ammo = w.ammo && w.kind === 'gun' ? ITEMS[w.ammo]?.name : null;
      const what = w.kind === 'melee' ? 'Melee' : w.kind === 'gun' ? (w.pellets ? 'Shotgun' : w.auto && !w.twoHanded ? 'Submachine gun' : w.twoHanded ? 'Rifle' : 'Handgun') : w.kind === 'thrown' ? 'Thrown' : 'Placed charge';
      return {
        key: String(i),
        name: st.label,
        sub: ammo ? `${what} · ${ammo}` : what,
        group: w.kind === 'gun' || w.kind === 'melee' ? 'Weapons' : 'Explosives',
        price: st.price,
        icon: it?.icon ?? 'gun',
        blurb: it?.description ?? '',
        stats: weaponStats(w),
        tag: st.qty > 1 ? `×${st.qty}` : w.auto ? 'Auto' : undefined,
        blocked: single && s.hasItem(st.item) ? 'Owned' : undefined,
        preview: () => {
          const m = weaponMesh(w.id);
          return m ? { obj: m } : null;
        },
      };
    }
    const ammo = AMMO[st.item];
    if (ammo) {
      const users = Object.values(WEAPONS).filter((x) => x.ammo === st.item).map((x) => x.name);
      return {
        key: String(i),
        name: ammo.name,
        sub: `Box of ${ammo.box}`,
        group: 'Ammo',
        price: st.price,
        icon: 'ammo',
        blurb: `${it?.description ?? ''} Fits: ${users.join(', ')}.`,
        stats: [
          { label: 'Rounds', value: Math.min(1, ammo.box / 60), text: String(ammo.box) },
          { label: 'Per round', value: Math.min(1, st.price / ammo.box / 10), text: formatMoney(Math.round((st.price / ammo.box) * 10) / 10) },
          { label: 'Carried', value: Math.min(1, s.count(st.item) / (it?.stack ?? 1)), text: `${s.count(st.item)} / ${it?.stack ?? 0}` },
        ],
        tag: `×${ammo.box}`,
      };
    }
    const fx = it?.stat ?? '';
    return {
      key: String(i),
      name: st.label,
      sub: it?.category === 'consumable' ? 'Consumable' : 'Item',
      group: 'Goods',
      price: st.price,
      icon: it?.icon ?? 'bag',
      blurb: it?.description ?? '',
      stats: [
        ...(fx ? [{ label: 'Effect', value: Math.min(1, (Number(/\d+/.exec(fx)?.[0]) || 10) / 40), text: fx }] : []),
        { label: 'Carried', value: Math.min(1, s.count(st.item) / (it?.stack ?? 1)), text: `${s.count(st.item)} / ${it?.stack ?? 0}` },
      ],
    };
  }

  private buyStock(st: StockItem | undefined): string | null {
    const s = this.session;
    if (!st) return 'Sold out.';
    if (s.data.money < st.price) return 'Not enough cash';
    if (!s.addItem(st.item, st.qty)) return "Your pockets are full. Can't carry any more of that.";
    s.addMoney(-st.price);
    const w = Object.values(WEAPONS).find((x) => x.item === st.item);
    if (w?.clip && !(w.id in s.data.clips)) s.data.clips[w.id] = 0;
    return null;
  }

  private carEntries(): ShopEntry[] {
    const rnd = new Rng(this.app.city.seed + Math.floor(this.app.world.minutes / 1440));
    const order = ['Everyday', 'Performance', 'Utility', 'Bikes'];
    const list = dealerStock().map((spec) => {
      const t = vehicleTier(spec);
      const paint = pickPaint(spec, () => rnd.next());
      const group = spec.cls === 'moto' ? 'Bikes' : ['pickup', 'van', 'minivan', 'suv'].includes(spec.cls) ? 'Utility' : t >= 2 ? 'Performance' : 'Everyday';
      return {
        key: `${spec.id}:${paint.primary}:${paint.secondary}`,
        name: vehicleName(spec),
        sub: spec.cls,
        group,
        price: vehiclePrice(spec),
        icon: spec.cls === 'moto' ? 'bike' : 'car',
        blurb: `${spec.perf.drive.toUpperCase()} · ${spec.engine === 'none' ? 'no' : spec.engine} engine · ${spec.cls === 'moto' ? 'two wheels' : `${spec.doors.length} doors`}. Delivered to the lot with a full tank.`,
        stats: vehicleStats(spec),
        tag: `Tier ${t}`,
        preview: (): { obj: THREE.Object3D; dispose: () => void; fit: THREE.Object3D } => {
          const view = new VehicleView(spec, paint);
          view.setPose(0, 0, 0, 0, 0, 0, 0);
          view.update(0, 0);
          return { obj: view.root, dispose: () => view.dispose(), fit: view.body };
        },
      };
    });
    return list.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.price - b.price);
  }

  /** The lot hands over the keys: the car waits on a free space nearby. */
  private buyCar(shop: Shop, e: ShopEntry): string | null {
    const s = this.session;
    const [id, p0, p1] = e.key.split(':');
    const spec = VEHICLE_BY_ID[id];
    if (!spec) return 'That one just sold.';
    if (s.data.money < e.price) return 'Not enough cash';
    const sys = this.app.world.vehicles;
    let spot: { x: number; z: number; yaw: number } | null = null;
    let best = Infinity;
    for (const p of this.app.city.parking) {
      if (p.kind !== 'dealer' && p.kind !== 'lot') continue;
      const d = Math.hypot(p.x - shop.s.x, p.z - shop.s.z);
      if (d > 70 || d >= best) continue;
      if (sys.near(p.x, p.z, 3).some((v) => Math.hypot(v.body.x - p.x, v.body.z - p.z) < 2.6)) continue;
      if (sys.spotHasCar(this.app.city.parking.indexOf(p))) continue;
      best = d;
      spot = p;
    }
    if (!spot) {
      const out = this.interiors.doorOutside(shop);
      const at = this.freeSpot(out.x + Math.sin(shop.s.rot) * 5, out.z + Math.cos(shop.s.rot) * 5);
      spot = { x: at.x, z: at.z, yaw: shop.s.rot + Math.PI / 2 };
    }
    s.addMoney(-e.price);
    this.drive.deliver(spec, { primary: Number(p0), secondary: Number(p1) }, spot.x, spot.z, spot.yaw);
    s.setWaypoint({ x: spot.x, z: spot.z });
    this.app.notify.toast({ kind: 'money', title: `-${formatMoney(e.price)}`, body: `${vehicleName(spec)} · parked on the lot, waypoint set`, icon: 'car' });
    return null;
  }

  /** Talk to the pump attendant and pay for fuel. */
  private refuel(car: Vehicle): void {
    const s = this.session;
    const missing = car.spec.fuel.cap - car.fuel;
    const name = vehicleName(car.spec).split(' ').slice(1).join(' ') || 'ride';
    this.openDialogue(refuelDialogue(name, missing, s.data.money), (emits) => {
      const e = emits.find((x) => x.startsWith('fuel:'));
      if (!e) return;
      const litres = Math.min(missing, Number(e.slice(5)) || 0);
      const cost = Math.min(s.data.money, Math.ceil(litres * FUEL_PRICE));
      if (litres <= 0 || cost <= 0) return;
      s.addMoney(-cost);
      car.fuel = Math.min(car.spec.fuel.cap, car.fuel + litres);
      car.lowFuelWarned = false;
      this.app.audio.play('fuel');
      this.app.notify.toast({ kind: 'money', title: `-${formatMoney(cost)}`, body: `${Math.round(litres)} L of fuel`, icon: 'fuel', silent: true });
    });
  }

  // ------------------------------------------------------------ health

  /** Hurts the player; at zero they black out and wake up at the nearest station. */
  hurt(amount: number, cause: string): void {
    const s = this.session;
    if (amount <= 0 || this.downTimer > 0) return;
    if (amount < 5 && this.hurtCooldown > 0) return;
    this.hurtCooldown = 0.4;
    s.setHealth(s.data.health - amount);
    this.shakeAmt = Math.max(this.shakeAmt, Math.min(1, amount / 30));
    this.app.audio.play('bump', { volume: Math.min(1, 0.3 + amount / 40), pitch: 1.3 });
    this.app.bus.emit('player:hurt', { amount, cause });
    if (s.data.health <= 0) this.blackOut(cause);
  }

  private blackOut(cause: string): void {
    this.downTimer = 4.5;
    const onFoot = this.drive.phase === 'foot' && !this.air.flying;
    this.player.root.visible = onFoot;
    if (onFoot) this.player.pose = 'dead';
    this.lock.cancel();
    this.burglary.abort();
    this.robbery.abort();
    const why = cause === 'shot' ? 'Shot down' : cause === 'fight' ? 'Beaten up' : cause === 'explosion' ? 'Caught in the blast' : cause === 'crash' ? 'Wrapped around the wreck' : cause === 'vehicle' ? 'Hit by a car' : 'Hurt too badly';
    this.app.notify.banner('down', 'Blacked Out', why);
  }

  private respawn(): void {
    const s = this.session;
    if (this.drive.inVehicle) this.drive.forceOut();
    this.air.forceOut();
    // Nearest fire station (paramedics), or the starting point.
    let best = this.app.city.spawn;
    let bd = Infinity;
    for (const st of this.app.city.structures) {
      if (st.kind !== 'fire') continue;
      const d = Math.hypot(st.x - this.pos.x, st.z - this.pos.z);
      if (d < bd) {
        bd = d;
        best = { x: st.x + Math.sin(st.rot) * (st.d / 2 + 4), z: st.z + Math.cos(st.rot) * (st.d / 2 + 4) };
      }
    }
    const at = this.freeSpot(best.x, best.z);
    this.pos.set(at.x, 0, at.z);
    this.app.rig.target.set(at.x, 1, at.z);
    this.player.root.visible = true;
    this.player.pose = 'none';
    this.wanted.clear();
    this.police.reset();
    this.interiors.reset();
    this.burglary.abort();
    this.robbery.abort();
    const fee = Math.min(s.data.money, 100);
    s.addMoney(-fee);
    s.setHealth(100);
    s.data.clock += 6 * 60;
    this.app.world.minutes = s.data.clock;
    this.app.env.hour = (s.data.clock / 60) % 24;
    this.app.notify.toast({ kind: 'info', title: 'Patched up by the paramedics', body: fee > 0 ? `Medical bill: ${formatMoney(fee)}` : 'They let you off the bill.', icon: 'bandage' });
  }

  dispose(): void {
    this.writeToSession();
    this.offs.forEach((f) => f());
    this.app.timeScale = 1;
    this.combat.dispose();
    this.police.dispose();
    this.destruction.dispose();
    this.interiors.dispose();
    this.burglary.dispose();
    this.lock.destroy();
    this.wheel.destroy();
    const pop = this.app.world.population;
    pop.hooks = {};
    pop.onSound = null;
    pop.player = null;
    this.bus.dispose();
    this.taxi.dispose();
    this.air.dispose();
    this.flightHud.destroy();
    this.garage.dispose();
    this.drive.dispose();
    this.app.rig.shake.set(0, 0);
    this.prompt.destroy();
    this.player.dispose();
    for (const n of this.npcs) n.model.dispose();
    this.app.scene.remove(this.group);
    this.app.env.timeScale = 0.01;
    this.app.env.weatherBlendSpeed = 0.25;
    disableCutaway();
  }
}
