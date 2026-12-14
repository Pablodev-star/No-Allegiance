import * as THREE from 'three';
import type { Place } from '@/data/places';
import type { CityData, CityQuery } from './CityData';
import type { AudioEngine } from '@/core/Audio';
import type { EnvState } from '@/render/CityScene';
import { RoadNet } from './roads/RoadNet';
import { VehicleSystem } from './vehicles/VehicleSystem';
import { TrafficSignals } from '@/render/TrafficSignals';
import { Population } from './people/Population';
import { TransitNet } from './transit/TransitNet';

/**
 * The living part of the city: road network, vehicles (parked, AI traffic,
 * the player's) and later residents. Runs in menus too, so the cinematic
 * camera shows real traffic.
 */
export class World {
  readonly group = new THREE.Group();
  readonly roads: RoadNet;
  readonly vehicles: VehicleSystem;
  readonly signals: TrafficSignals;
  readonly population: Population;
  /** Bus stops and lines. */
  readonly transit: TransitNet;
  /** The player's position while on foot (null when driving or in menus). */
  playerOnFoot: () => THREE.Vector3 | null = () => null;
  /** Extra places for the map search (bus stops and the like), added by whoever owns them. */
  extraPlaces: () => Place[] = () => [];
  /** World clock in minutes since day 0 (never wraps). */
  minutes = 0;

  constructor(
    readonly city: CityData,
    readonly query: CityQuery,
    readonly audio: AudioEngine,
  ) {
    this.roads = new RoadNet(city);
    this.vehicles = new VehicleSystem(city, query, this.roads, audio);
    this.signals = new TrafficSignals(this.roads);
    this.population = new Population(city, query, this.roads, this.vehicles);
    this.transit = new TransitNet(city, this.roads, (x, z) => query.district(x, z).name);
    this.extraPlaces = () => this.transit.stops.map((s) => ({ id: `bus${s.id}`, name: `Bus stop · ${s.name}`, cat: 'busStop' as const, x: s.x, z: s.z }));
    this.group.add(this.vehicles.group, this.signals.group, this.population.group);
    this.vehicles.walkers = (x, z, r) => {
      const out = this.population.walkers(x, z, r);
      const p = this.playerOnFoot();
      if (p && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) out.push(p);
      return out;
    };
  }

  /** Day of the week, 0 = Monday. */
  get weekday(): number {
    return Math.floor(this.minutes / 1440) % 7;
  }

  update(dt: number, focus: THREE.Vector3, listener: THREE.Vector3, env: EnvState, gloom: number, menu: boolean): void {
    const v = this.vehicles;
    v.now = this.minutes;
    v.night = env.night;
    v.wet = env.wet;
    v.gloom = gloom;
    v.update(dt, focus, listener, menu);
    this.signals.update(v.time);
    if (dt > 0) this.population.update(dt, this.minutes, focus, v.time, this.playerOnFoot());
  }
}
