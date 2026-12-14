import * as THREE from 'three';

/**
 * See-through "cutaway" around the player: fragments of anything taller than
 * the kerb that sit between the camera and the player, inside a circle around
 * them, are discarded with an ordered-dither edge. Keeps the player visible in
 * dense blocks without changing the city's silhouette elsewhere.
 */
export const CUTAWAY = {
  uCutCenter: { value: new THREE.Vector2() },
  uCutDepth: { value: 0 },
  uCutRadius: { value: 0 },
  uCutMinY: { value: 0.45 },
  /** Room cut: centre x/z and cos/sin of the building's yaw. */
  uRoomA: { value: new THREE.Vector4() },
  /** Room cut: half width, half depth, wall cut height, roof line (0 = off). */
  uRoomB: { value: new THREE.Vector4() },
  /** Room cut: how far past the walls it reaches (eaves), and extra reach out front (porticos). */
  uRoomC: { value: new THREE.Vector4(0.14, 0, 0, 0) },
};

const VERT_PARS = /* glsl */ `
varying vec3 vCutView;
varying vec3 vCutWorld;
`;

const VERT_MAIN = /* glsl */ `
{
  vec4 cutW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cutW = instanceMatrix * cutW;
  #endif
  cutW = modelMatrix * cutW;
  vCutWorld = cutW.xyz;
  vCutView = (viewMatrix * cutW).xyz;
}
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vCutView;
varying vec3 vCutWorld;
uniform vec4 uRoomA;
uniform vec4 uRoomB;
uniform vec4 uRoomC;
uniform vec2 uCutCenter;
uniform float uCutDepth;
uniform float uCutRadius;
uniform float uCutMinY;
float cutBayer(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  const float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  return m[i.x + i.y * 4] / 16.0;
}
`;

const FRAG_MAIN = /* glsl */ `
if (uRoomB.x > 0.0 && vCutWorld.y > uRoomB.z) {
  vec2 rd = vCutWorld.xz - uRoomA.xy;
  float rlx = rd.x * uRoomA.z - rd.y * uRoomA.w;
  float rlz = rd.x * uRoomA.w + rd.y * uRoomA.z;
  float ex = abs(rlx) - uRoomB.x;
  float ezw = abs(rlz) - uRoomB.y;
  float ez = rlz > 0.0 ? ezw - uRoomC.y : ezw;
  // The shell (walls, roof, what sits on it) goes; what stands inside stays.
  if (ex < uRoomC.x && ez < uRoomC.x && (ex > -0.4 || ezw > -0.4 || vCutWorld.y > uRoomB.w)) discard;
}
if (uCutRadius > 0.0 && vCutWorld.y > uCutMinY && vCutView.z > uCutDepth) {
  float cutD = length(vCutView.xy - uCutCenter) / uCutRadius;
  if (cutD < 0.72 + cutBayer(gl_FragCoord.xy) * 0.28) discard;
}
`;

const patched = new WeakSet<THREE.Material>();

export function applyCutaway(mat: THREE.Material): void {
  if (patched.has(mat) || (mat as THREE.ShaderMaterial).isShaderMaterial) return;
  patched.add(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, CUTAWAY);
    shader.vertexShader = shader.vertexShader.replace('void main() {', `${VERT_PARS}\nvoid main() {`).replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${FRAG_PARS}\nvoid main() {\n${FRAG_MAIN}`);
  };
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${key ? key() : ''}|cutaway`;
}

/** Patches every mesh material under `root`. */
export function applyCutawayTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (mat.transparent || !mat.colorWrite) continue;
      applyCutaway(mat);
    }
  });
}

const tmp = new THREE.Vector3();

/** Centres the cutaway on a world point (call each frame in gameplay). */
export function setCutaway(camera: THREE.Camera, at: THREE.Vector3, radius: number): void {
  tmp.copy(at).applyMatrix4(camera.matrixWorldInverse);
  CUTAWAY.uCutCenter.value.set(tmp.x, tmp.y);
  CUTAWAY.uCutDepth.value = tmp.z + 1.2;
  CUTAWAY.uCutRadius.value = radius;
}

export function disableCutaway(): void {
  CUTAWAY.uCutRadius.value = 0;
}

/** Opens up one building (box in world space) so its interior shows. */
export function setRoomCut(x: number, z: number, rot: number, hw: number, hd: number, cutY: number, roofY: number, pad = 0.14, front = 0): void {
  CUTAWAY.uRoomA.value.set(x, z, Math.cos(rot), Math.sin(rot));
  CUTAWAY.uRoomB.value.set(hw, hd, cutY, roofY);
  CUTAWAY.uRoomC.value.set(pad, front, 0, 0);
}

export function clearRoomCut(): void {
  CUTAWAY.uRoomB.value.set(0, 0, 0, 0);
}
