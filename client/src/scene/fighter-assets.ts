import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FighterId } from '../../../shared/roster.ts';

export const MORPHS = ['mouthOpen', 'blink', 'pain', 'snarl', 'smile', 'swellL', 'swellR'] as const;
export type MorphName = (typeof MORPHS)[number];

/** Corner colours the gloves are multiplied with. */
export const GLOVE_TINT = { red: 0xb3121d, blue: 0x1a49c4 } as const;

/** Drives the face. Every mesh that carries a morph (head, eyes, teeth, hair, beard) moves together. */
export class FighterMorphs {
  private targets = new Map<MorphName, { influences: number[]; index: number }[]>();

  constructor(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.morphTargetDictionary || !m.morphTargetInfluences) return;
      for (const name of MORPHS) {
        const index = m.morphTargetDictionary[name];
        if (index === undefined) continue;
        const list = this.targets.get(name) ?? [];
        list.push({ influences: m.morphTargetInfluences, index });
        this.targets.set(name, list);
      }
    });
  }

  set(name: MorphName, value: number): void {
    for (const t of this.targets.get(name) ?? []) t.influences[t.index] = value;
  }

  get(name: MorphName): number {
    const t = this.targets.get(name)?.[0];
    return t ? t.influences[t.index] : 0;
  }
}

export interface FighterModel {
  /** Feet at the origin, facing +z. Safe to pose and dispose of; geometry and textures stay cached. */
  scene: THREE.Group;
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  morphs: FighterMorphs;
  /** Tints the leather of both gloves; laces, trim and tape keep their own colour. */
  setGloveColor(color: THREE.ColorRepresentation): void;
}

export interface ArmsModel {
  scene: THREE.Group;
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  setGloveColor(color: THREE.ColorRepresentation): void;
  setSkinColor(color: THREE.ColorRepresentation): void;
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Light bleeds red past the edge of the shadow on skin. Costs one mix per light. */
const SKIN_LIGHTS = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
  /* glsl */ `
	vec3 skinWrap = vec3( 0.24, 0.07, 0.03 );
	vec3 skinIrradiance = saturate( ( vec3( dot( geometryNormal, directLight.direction ) ) + skinWrap ) / ( 1.0 + skinWrap ) );
	skinIrradiance *= skinIrradiance * ( 1.0 + skinWrap );
	skinIrradiance = mix( irradiance, skinIrradiance * directLight.color, 0.75 );
	reflectedLight.directDiffuse += skinIrradiance * diffuseBRDF * ( 1.0 - F );`,
);

/** The alpha channel of the skin map marks where a swollen eye bruises. */
function patchSkin(m: THREE.MeshStandardMaterial, bruise: THREE.IUniform<THREE.Vector2>): void {
  m.onBeforeCompile = (s: Shader) => {
    s.uniforms.bruise = bruise;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = position.x;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSide;\nuniform vec2 bruise;')
      .replace('#include <lights_physical_pars_fragment>', SKIN_LIGHTS)
      // Lights without shadows would shine through the skull into the mouth, the nostrils and the ears.
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
	#ifdef USE_AOMAP
		float cavity = smoothstep( 0.37, 0.56, texture2D( aoMap, vAoMapUv ).r );
		reflectedLight.directDiffuse *= cavity;
		reflectedLight.directSpecular *= cavity;
	#endif`)
      .replace('#include <map_fragment>', /* glsl */ `
	vec4 skinTexel = texture2D( map, vMapUv );
	float bruised = ( 1.0 - skinTexel.a ) * 1.35 * ( vSide > 0.0 ? bruise.x : bruise.y );
	diffuseColor.rgb *= skinTexel.rgb * mix( vec3( 1.0 ), vec3( 0.62, 0.27, 0.36 ), saturate( bruised ) );`);
  };
  m.customProgramCacheKey = () => 'fighter-skin';
}

/** The alpha channel of the glove map says how much of the corner colour a texel takes. */
function patchGlove(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (s: Shader) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
	vec4 gloveTexel = texture2D( map, vMapUv );
	diffuseColor.rgb = gloveTexel.rgb * mix( vec3( 1.0 ), diffuse, saturate( gloveTexel.a * 1.25 - 0.25 ) );`);
  };
  m.customProgramCacheKey = () => 'fighter-glove';
}

/** Strands are flat cards with normals that point away from the head; both sides must shade with those, not flipped ones. */
function patchHair(m: THREE.MeshStandardMaterial): void {
  m.side = THREE.DoubleSide;
  m.alphaToCoverage = true;
  m.onBeforeCompile = (s: Shader) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      // Smaller mip levels average strands with gaps and fall under the cutoff, so hair would thin out with distance.
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
	vec2 hairTexel = vMapUv * vec2( textureSize( map, 0 ) );
	vec2 hairDx = dFdx( hairTexel ), hairDy = dFdy( hairTexel );
	diffuseColor.a *= 1.0 + 0.45 * max( 0.0, 0.5 * log2( max( dot( hairDx, hairDx ), dot( hairDy, hairDy ) ) ) );`);
  };
  m.customProgramCacheKey = () => 'fighter-hair';
}

function sharpen(m: THREE.MeshStandardMaterial): void {
  for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
}

/** Own materials for one instance: tint and bruises differ between two fighters built from the same file. */
function dress(root: THREE.Object3D): Map<string, THREE.MeshStandardMaterial> {
  const made = new Map<string, THREE.MeshStandardMaterial>();
  const bruise = { value: new THREE.Vector2() };
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Animated far from the rest pose, so the bind pose bounds say nothing.
    mesh.frustumCulled = false;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let m = made.get(src.name);
    if (!m) {
      m = src.clone();
      sharpen(m);
      if (m.name === 'skin') patchSkin(m, bruise);
      else if (m.name === 'glove') patchGlove(m);
      else if (m.name === 'hair') patchHair(m);
      made.set(src.name, m);
    }
    mesh.material = m;
    const d = mesh.morphTargetDictionary;
    if (m.name === 'skin' && d && d.swellL !== undefined) {
      mesh.onBeforeRender = () => bruise.value.set(mesh.morphTargetInfluences![d.swellL], mesh.morphTargetInfluences![d.swellR]);
    }
  });
  return made;
}

const loader = new GLTFLoader();
const files = new Map<string, Promise<THREE.Group>>();

function file(name: string): Promise<THREE.Group> {
  let p = files.get(name);
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}fighters/${name}.glb`).then((g) => g.scene);
    // A failed download must not stay cached.
    p.catch(() => files.delete(name));
    files.set(name, p);
  }
  return p;
}

function instance(src: THREE.Group) {
  const scene = cloneSkinned(src) as THREE.Group;
  const materials = dress(scene);
  const bones: Record<string, THREE.Bone> = {};
  let skeleton: THREE.Skeleton | undefined;
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skeleton ??= (o as THREE.SkinnedMesh).skeleton;
  });
  if (!skeleton) throw new Error('fighter file without a skeleton');
  const s = skeleton;
  // One bone texture for the whole fighter: the parts share a skeleton.
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton = s;
  });
  const color = (name: string) => (c: THREE.ColorRepresentation) => {
    materials.get(name)?.color.set(c);
  };
  return { scene, skeleton: s, bones, setGloveColor: color('glove'), setSkinColor: color('skin') };
}

/** Starts the download without waiting for it. */
export function preloadFighter(id: FighterId): void {
  void file(id).catch(() => undefined);
}

export async function loadFighter(id: FighterId): Promise<FighterModel> {
  const { scene, skeleton, bones, setGloveColor } = instance(await file(id));
  return { scene, skeleton, bones, setGloveColor, morphs: new FighterMorphs(scene) };
}

/** Both forearms and gloves, as their owner sees them. */
export async function loadArms(): Promise<ArmsModel> {
  return instance(await file('arms'));
}
