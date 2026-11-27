// ============================================================
// Ombrage « dessin animé » pour tous les matériaux standards : lumière du
// soleil en deux tons doux (éclairé / ombre), léger liseré de lumière sur
// les bords, reflets atténués. Inspiré des jeux d'action en style animé.
// ============================================================
import * as THREE from 'three';

let done = false;
export function installToon() {
  if (done) return; done = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  // diffus du soleil : marche douce plutôt que dégradé continu
  // (seulement sur le diffus : appliqué au reflet spéculaire, ça fait exploser les valeurs en lumière rasante)
  const from = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
  if (!C.lights_physical_pars_fragment.includes(from)) { console.warn('ombrage animé non appliqué'); return; }
  C.lights_physical_pars_fragment = C.lights_physical_pars_fragment.replace(from,
    'reflectedLight.directDiffuse += mix( .18, 1., smoothstep( .02, .2, dotNL ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );');
  // liseré lumineux sur la silhouette
  C.lights_fragment_end = C.lights_fragment_end + `
    {
      float rimF = pow( 1. - saturate( dot( geometryNormal, geometryViewDir ) ), 3.5 );
      reflectedLight.directDiffuse += material.diffuseColor * rimF * .35;
    }`;
}
