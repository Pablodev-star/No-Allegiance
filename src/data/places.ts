import type { CityData } from '@/world/CityData';
import type { Structure, StructureKind } from '@/world/map/types';
import { shopCategory, type ShopCategory } from '@/world/interiors/shops';

/**
 * Everything you can look up on the map: shops by what they sell, banks, the
 * airfield, bus stops, workshops… Pure data built from the city, so the map
 * screen and the tests read the same list.
 */
export type PlaceCat =
  | 'food'
  | 'grocery'
  | 'store'
  | 'pharmacy'
  | 'guns'
  | 'dealer'
  | 'bank'
  | 'bar'
  | 'gas'
  | 'garage'
  | 'busStop'
  | 'airport'
  | 'police'
  | 'fire'
  | 'civic'
  | 'hotel'
  | 'sight';

export interface PlaceCatDef {
  id: PlaceCat;
  label: string;
  /** Short map colour. */
  color: string;
}

export const PLACE_CATS: PlaceCatDef[] = [
  { id: 'grocery', label: 'Food stores', color: '#7bd88f' },
  { id: 'store', label: 'General stores', color: '#ffd24a' },
  { id: 'food', label: 'Restaurants & cafes', color: '#ff9a4a' },
  { id: 'bar', label: 'Bars', color: '#c58bff' },
  { id: 'pharmacy', label: 'Pharmacies', color: '#6fe0d0' },
  { id: 'guns', label: 'Gun stores', color: '#ff6a6a' },
  { id: 'dealer', label: 'Car dealers', color: '#5fb4ff' },
  { id: 'garage', label: 'Workshops', color: '#b0b8c4' },
  { id: 'gas', label: 'Gas stations', color: '#ffb347' },
  { id: 'bank', label: 'Banks', color: '#8fe08f' },
  { id: 'busStop', label: 'Bus stops', color: '#4fc3ff' },
  { id: 'airport', label: 'Airfield', color: '#d6dde6' },
  { id: 'police', label: 'Police', color: '#6f8cff' },
  { id: 'fire', label: 'Fire station', color: '#ff7a5a' },
  { id: 'hotel', label: 'Hotels', color: '#ffc4e4' },
  { id: 'civic', label: 'Town & schools', color: '#e6d6a8' },
  { id: 'sight', label: 'Sights', color: '#ff3e6c' },
];
export const PLACE_CAT: Record<PlaceCat, PlaceCatDef> = Object.fromEntries(PLACE_CATS.map((c) => [c.id, c])) as Record<PlaceCat, PlaceCatDef>;

export interface Place {
  id: string;
  name: string;
  cat: PlaceCat;
  x: number;
  z: number;
}

const SHOP_CAT: Partial<Record<ShopCategory, PlaceCat>> = {
  mart: 'grocery',
  food: 'food',
  cafe: 'food',
  bar: 'bar',
  pharmacy: 'pharmacy',
  guns: 'guns',
  pawn: 'store',
  fireworks: 'store',
  hardware: 'store',
  retail: 'store',
  jewelry: 'store',
  office: 'store',
  bank: 'bank',
  cars: 'dealer',
};

/** "GUNS & AMMO" → "Guns & Ammo". */
export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s&'-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

const KIND_NAME: Partial<Record<StructureKind, string>> = {
  house: 'House',
  bungalow: 'Bungalow',
  cottage: 'Cottage',
  farmhouse: 'Farmhouse',
  mansion: 'Mansion',
  trailer: 'Trailer',
  shop: 'Shop',
  strip: 'Shops',
  store: 'Mart',
  diner: 'Diner',
  bar: 'Bar',
  restaurant: 'Restaurant',
  motel: 'Motel',
  hotel: 'Hotel',
  townhouse: 'Townhouse',
  civic: 'Town hall',
  church: 'Church',
  school: 'School',
  fire: 'Fire station',
  police: 'Police station',
  mall: 'Mall',
  warehouse: 'Warehouse',
  barn: 'Barn',
  silo: 'Silo',
  shed: 'Shed',
  hangar: 'Hangar',
  tower: 'Control tower',
  terminal: 'Terminal',
  lighthouse: 'Lighthouse',
  market: 'Market',
  shack: 'Shack',
  restroom: 'Restroom',
  carwash: 'Car wash',
  garage: 'Workshop',
  workshop: 'Workshop',
  windmill: 'Windmill',
  watertower: 'Water tower',
  ferris: 'Ferris wheel',
  gazebo: 'Gazebo',
  bandstand: 'Bandstand',
  tank: 'Fuel tank',
};

/** What to print on top of a building when you zoom in close on the map. */
export function buildingLabel(s: Structure): { text: string; minor: boolean } | null {
  if (['sign', 'billboard', 'fountain', 'canopy', 'lifeguard', 'kiosk', 'silo', 'tank'].includes(s.kind)) return null;
  const cat = shopCategory(s);
  if (cat && s.sign?.text) return { text: titleCase(s.sign.text), minor: false };
  const base = KIND_NAME[s.kind];
  if (!base) return null;
  const home = ['house', 'bungalow', 'cottage', 'farmhouse', 'trailer', 'townhouse', 'shed'].includes(s.kind);
  return { text: s.sign?.text && !home ? `${base} · ${titleCase(s.sign.text)}` : base, minor: home };
}

/** The searchable places of a city. */
export function buildPlaces(city: CityData, extra: Place[] = []): Place[] {
  const out: Place[] = [];
  const seen = new Set<string>();
  const add = (p: Place) => {
    const key = `${p.cat}:${Math.round(p.x / 4)}:${Math.round(p.z / 4)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p);
  };
  city.structures.forEach((s, i) => {
    const id = `s${i}`;
    const cat = shopCategory(s);
    if (cat && SHOP_CAT[cat]) {
      add({ id, name: s.sign?.text ? titleCase(s.sign.text) : titleCase(s.kind), cat: SHOP_CAT[cat]!, x: s.x, z: s.z });
      return;
    }
    switch (s.kind) {
      case 'store':
        add({ id, name: s.sign?.text ? titleCase(s.sign.text) : 'Mart', cat: 'grocery', x: s.x, z: s.z });
        break;
      case 'canopy':
        add({ id, name: s.sign?.text ? `${titleCase(s.sign.text)} gas` : 'Gas station', cat: 'gas', x: s.x, z: s.z });
        break;
      case 'garage':
      case 'workshop':
        add({ id, name: s.sign?.text ? titleCase(s.sign.text) : 'Workshop', cat: 'garage', x: s.x, z: s.z });
        break;
      case 'police':
        add({ id, name: 'Police station', cat: 'police', x: s.x, z: s.z });
        break;
      case 'fire':
        add({ id, name: 'Fire station', cat: 'fire', x: s.x, z: s.z });
        break;
      case 'hotel':
      case 'motel':
        add({ id, name: s.sign?.text ? titleCase(s.sign.text) : titleCase(s.kind), cat: 'hotel', x: s.x, z: s.z });
        break;
      case 'civic':
        add({ id, name: 'Town hall', cat: 'civic', x: s.x, z: s.z });
        break;
      case 'school':
        add({ id, name: 'School', cat: 'civic', x: s.x, z: s.z });
        break;
      case 'church':
        add({ id, name: 'Church', cat: 'civic', x: s.x, z: s.z });
        break;
      case 'mall':
        add({ id, name: 'Bayside Mall', cat: 'store', x: s.x, z: s.z });
        break;
      case 'terminal':
        add({ id, name: 'Airfield terminal', cat: 'airport', x: s.x, z: s.z });
        break;
      case 'hangar':
        add({ id, name: 'Hangar', cat: 'airport', x: s.x, z: s.z });
        break;
      case 'tower':
        add({ id, name: 'Control tower', cat: 'airport', x: s.x, z: s.z });
        break;
      default:
    }
  });
  const L = city.landmarks;
  add({ id: 'l-runway', name: 'Cutter Field runway', cat: 'airport', x: (L.runway.x0 + L.runway.x1) / 2, z: L.runway.z });
  add({ id: 'l-light', name: 'Lighthouse', cat: 'sight', x: L.lighthouse.x, z: L.lighthouse.z });
  add({ id: 'l-wheel', name: 'Ferris wheel', cat: 'sight', x: L.wheel.x, z: L.wheel.z });
  add({ id: 'l-pier', name: 'Sunset Pier', cat: 'sight', x: L.pier.x, z: (L.pier.z0 + L.pier.z1) / 2 });
  add({ id: 'l-marina', name: 'Marina', cat: 'sight', x: L.marina.x, z: L.marina.z });
  add({ id: 'l-harbor', name: 'Old Harbor', cat: 'sight', x: L.harbor.x, z: L.harbor.z });
  for (const p of extra) add(p);
  return out;
}

/** Places of one category (or matching a text), nearest to (x, z) first. */
export function findPlaces(places: Place[], opts: { cat?: PlaceCat | null; text?: string }, x: number, z: number): (Place & { dist: number })[] {
  const q = (opts.text ?? '').trim().toLowerCase();
  return places
    .filter((p) => (!opts.cat || p.cat === opts.cat) && (!q || p.name.toLowerCase().includes(q) || PLACE_CAT[p.cat].label.toLowerCase().includes(q)))
    .map((p) => ({ ...p, dist: Math.hypot(p.x - x, p.z - z) }))
    .sort((a, b) => a.dist - b.dist);
}
