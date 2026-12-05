// Mémoire graphique : sur téléphone (surtout iPhone), une page qui dépasse quelques centaines de Mo
// de textures est tuée par le système et rechargée en boucle. On partage chaque image entre tous les
// modèles qui l'utilisent et on réduit les grandes images sur écran tactile.
import * as THREE from 'three';
import { TOUCH, QUALITY } from './engine';

/** téléphone : 1024 px max (512 en « fluide ») ; les images étant partagées, ça tient en mémoire */
export const TEX_MAX = TOUCH ? (QUALITY === 'low' ? 512 : 1024) : 4096;

/** Réduit une image trop grande (ImageBitmap, <img> ou canvas) ; libère l'ancienne si possible. */
export function shrinkImage<T extends { width: number; height: number }>(img: T, max = TEX_MAX): T | HTMLCanvasElement {
  const w = img?.width, h = img?.height;
  if (!w || !h || Math.max(w, h) <= max) return img;
  const k = max / Math.max(w, h), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d')!.drawImage(img as unknown as CanvasImageSource, 0, 0, c.width, c.height);
  (img as unknown as { close?: () => void }).close?.();
  return c;
}
export function shrinkTexture<T extends THREE.Texture>(t: T, max = TEX_MAX): T {
  const im = t.image as { width: number; height: number } | undefined;
  if (!im) return t;
  const n = shrinkImage(im, max);
  if (n !== im) { t.image = n; t.needsUpdate = true; }
  return t;
}
