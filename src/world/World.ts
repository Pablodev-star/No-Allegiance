import * as THREE from 'three';
import type { CityData, CityQuery } from './CityData';
import type { AudioEngine } from '@/core/Audio';
import type { EnvState } from '@/render/CityScene';
import { RoadNet } from './roads/RoadNet';
import { VehicleSystem } from './vehicles/VehicleSystem';

/**
 * The living part of the city: road network, vehicles (parked, AI traffic,
 * the player's) and later residents. Runs in menus too, so the cinematic
 * camera shows real traffic.
 */
export class World {
  readonly group = new THREE.Group();
  readonly roads: RoadNet;
  readonly vehicles: VehicleSystem;
  /** World clock in minutes since day 0 (never wraps). */
  minutes = 0;

  constructor(
    readonly city: CityData,
    readonly query: CityQuery,
    readonly audio: AudioEngine,
  ) {
    this.roads = new RoadNet(city);
    this.vehicles = new VehicleSystem(city, query, this.roads, audio);
    this.group.add(this.vehicles.group);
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
  }
}
