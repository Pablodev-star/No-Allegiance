import * as THREE from 'three';
import { gradientMap } from './Textures';

/** Shared toon ramp: 4 hard light bands give the hand-shaded pixel-art look. */
export const TOON_RAMP = gradientMap([0.44, 0.64, 0.85, 1]);

export function toon(params: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ gradientMap: TOON_RAMP, ...params });
}
