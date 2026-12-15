import type { P2 } from './geom';
import type { CoastKind, DistrictId, RoadType } from './layout';

export type GroundKind = 'grass' | 'lawn' | 'park' | 'sand' | 'dirt' | 'field' | 'concrete' | 'asphalt' | 'plaza' | 'gravel' | 'court' | 'track' | 'water';

export interface CoastRing {
  pts: P2[];
  kind: CoastKind[];
  depth: number[]; // beach depth (inland) per vertex, 0 if none
}

export interface RoadSeg {
  id: number;
  name: string;
  type: RoadType;
  pts: P2[]; // smoothed centre line
  half: number;
  sidewalk: number; // 0 = none
  a: string | null; // junction node at the start (trimmed by its disc)
  b: string | null;
  bridge: boolean[]; // per point: over water
}

export interface Junction {
  id: string;
  x: number;
  z: number;
  r: number; // asphalt disc radius
  walk: number; // sidewalk ring width
  island: number; // roundabout centre island radius (0 = none)
}

export interface Pad {
  kind: GroundKind;
  poly: P2[];
  layer: number; // draw order, higher on top
  uvRot?: number; // texture rotation (crop rows)
  tint?: number; // multiplies the surface texture
}

/** Painted rectangle on the ground (parking stalls, runway markings, crosswalks...). */
export interface Mark {
  x: number;
  z: number;
  rot: number;
  w: number; // along local x
  d: number; // along local z
  color: number;
}

export type StructureKind =
  | 'house'
  | 'bungalow'
  | 'shop'
  | 'strip'
  | 'store'
  | 'diner'
  | 'bar'
  | 'restaurant'
  | 'motel'
  | 'hotel'
  | 'townhouse'
  | 'civic'
  | 'church'
  | 'school'
  | 'fire'
  | 'police'
  | 'mall'
  | 'warehouse'
  | 'barn'
  | 'silo'
  | 'farmhouse'
  | 'shed'
  | 'mansion'
  | 'hangar'
  | 'tower'
  | 'terminal'
  | 'lighthouse'
  | 'cottage'
  | 'market'
  | 'shack'
  | 'trailer'
  | 'lifeguard'
  | 'kiosk'
  | 'restroom'
  | 'canopy'
  | 'carwash'
  | 'garage'
  | 'workshop'
  | 'billboard'
  | 'windmill'
  | 'watertower'
  | 'ferris'
  | 'gazebo'
  | 'bandstand'
  | 'fountain'
  | 'tank'
  | 'sign';

export type RoofKind = 'gable' | 'hip' | 'flat' | 'gambrel' | 'shed' | 'none';

export interface SignSpec {
  text: string;
  bg: number;
  fg: number;
  /** 'fascia' above the door, 'roof' standing on the roof, 'pole' free-standing pylon. */
  at?: 'fascia' | 'roof' | 'pole';
}

export interface Structure {
  kind: StructureKind;
  x: number;
  z: number;
  rot: number; // yaw; local +z is the front (street side)
  w: number; // local x extent
  d: number; // local z extent
  h: number; // eave / wall height
  floors: number;
  roof: RoofKind;
  wall: number; // hex colours
  roofColor: number;
  trim: number;
  accent: number;
  sign?: SignSpec;
  district: DistrictId;
  seed: number;
  solid: boolean; // blocks movement
  /** Reserved for the interiors phase: every enterable building keeps real dimensions. */
  enterable: boolean;
  variant: number;
  /** Base height above the ground, for buildings standing on a deck. */
  y?: number;
  /** A garage that belongs to a home: the structure index of that home (the garage is hollow, with roller doors). */
  home?: number;
  /** Car bays (roller doors) of a home garage. */
  bays?: number;
}

export type PropKind =
  | 'tree'
  | 'treeTall'
  | 'pine'
  | 'treeFlower'
  | 'treeFruit'
  | 'palm'
  | 'palmShort'
  | 'bush'
  | 'bushFlower'
  | 'hedge'
  | 'rock'
  | 'grassTuft'
  | 'flowers'
  | 'streetlight'
  | 'lampPost'
  | 'pole'
  | 'mailbox'
  | 'bin'
  | 'dumpster'
  | 'bench'
  | 'hydrant'
  | 'busStop'
  | 'umbrella'
  | 'towel'
  | 'lifeguardChair'
  | 'picnic'
  | 'cafeTable'
  | 'crate'
  | 'barrel'
  | 'pallet'
  | 'buoy'
  | 'hay'
  | 'cow'
  | 'tractor'
  | 'windsock'
  | 'runwayLight'
  | 'pump'
  | 'boatTrailer'
  | 'cone'
  | 'swing'
  | 'hoop'
  | 'goal'
  | 'volley'
  | 'surfRack'
  | 'stopSign'
  | 'phone'
  | 'vending'
  | 'flagpole'
  | 'acUnit'
  | 'grill'
  | 'lounger'
  | 'cart'
  | 'trough'
  | 'scarecrow'
  | 'tire'
  | 'statue'
  | 'bollard';

export interface Prop {
  k: PropKind;
  x: number;
  z: number;
  r: number;
  s: number;
  c?: number; // tint
  y?: number;
}

export interface Fence {
  pts: P2[];
  kind: 'picket' | 'wood' | 'chain' | 'wall' | 'hedge' | 'rail' | 'farm' | 'stone';
  closed?: boolean;
  h?: number;
  color?: number;
}

export interface Deck {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  y: number; // deck surface height
  kind: 'wood' | 'concrete' | 'rock';
  rails?: boolean;
}

export type BoatKind = 'skiff' | 'trawler' | 'sail' | 'yacht' | 'cruiser' | 'tug' | 'ferry';

export interface StaticBoat {
  kind: BoatKind;
  x: number;
  z: number;
  rot: number;
  color: number;
  len: number;
}

export interface Pool {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
}

export type ParkKind = 'lot' | 'home' | 'work' | 'fuel' | 'police' | 'dealer' | 'garage';

/** A parking space; `home` is the structure index of the house it belongs to (or −1). */
export interface ParkSpot {
  x: number;
  z: number;
  /** Vehicle yaw (nose along (sin, cos)). */
  yaw: number;
  kind: ParkKind;
  /** Whether a car is parked here when the world is fresh. */
  filled: boolean;
  home: number;
}

export interface Landmarks {
  lighthouse: { x: number; z: number; h: number };
  wheel: { x: number; z: number; r: number; rot: number };
  pier: { x: number; z0: number; z1: number; w: number };
  runway: { x0: number; x1: number; z: number; w: number };
  mall: { x: number; z: number };
  townHall: { x: number; z: number };
  motel: { x: number; z: number };
  harbor: { x: number; z: number };
  marina: { x: number; z: number };
  farm: { x: number; z: number };
  school: { x: number; z: number };
  mansion: { x: number; z: number };
  busStop: { x: number; z: number; rot: number };
  tacoTruck: { x: number; z: number; rot: number };
}

export interface Reserve {
  name: string;
  poly: P2[];
}

export interface CityData {
  seed: number;
  land: Uint8Array; // MASK_RES², 1 = land
  shore: Float32Array; // MASK_RES², signed distance to the other medium (+ on water)
  coasts: CoastRing[];
  roads: RoadSeg[];
  junctions: Junction[];
  pads: Pad[];
  marks: Mark[];
  structures: Structure[];
  props: Prop[];
  parking: ParkSpot[];
  fences: Fence[];
  powerLines: P2[][];
  decks: Deck[];
  boats: StaticBoat[];
  pools: Pool[];
  reserves: Reserve[];
  boatPaths: { cx: number; cz: number; rx: number; rz: number; speed: number }[];
  landmarks: Landmarks;
  spawn: { x: number; z: number };
}
