// ============================================================
// Réglages : sensibilité de la souris, axe vertical, champ de vision, et
// toutes les touches (2 par action), enregistrés dans le navigateur.
// ============================================================
import { ACTIONS, keyLabel, type Action, type Input } from './input';

export const prefs = { sens: 1, invY: false, fov: 80, fps: false, auto: true, pad: 1 };
try {
  const p = JSON.parse(localStorage.getItem('nfg.prefs') ?? 'null');
  if (p) Object.assign(prefs, { sens: +p.sens || 1, invY: !!p.invY, fov: Math.max(65, Math.min(105, +p.fov || 80)), fps: !!p.fps, auto: p.auto !== false, pad: Math.max(.8, Math.min(1.35, +p.pad || 1)) });
  else { const old = localStorage.getItem('nfg.sens'); if (old !== null) prefs.sens = [.7, 1, 1.35, 1.75][+old] ?? 1; }
} catch { /* */ }
export const savePrefs = () => { try { localStorage.setItem('nfg.prefs', JSON.stringify(prefs)); } catch { /* */ } };

const $ = (s: string) => document.querySelector(s) as HTMLElement;
let input: Input;
let onClose = () => {};
export function initSettings(inp: Input, refresh: () => void) {
  input = inp;
  const box = $('#settings'), touch = matchMedia('(pointer: coarse)').matches;
  box.innerHTML = `<div class="panel set-panel" role="dialog" aria-label="Réglages">
    <div class="col">
      <h2>Réglages</h2>
      <label class="slider"><span>${touch ? 'Sensibilité du doigt' : 'Sensibilité de la souris'} <b id="v-sens"></b></span><input id="r-sens" type="range" min="0.25" max="3" step="0.05"></label>
      <label class="slider"><span>Champ de vision <b id="v-fov"></b></span><input id="r-fov" type="range" min="65" max="105" step="1"></label>
      <label class="check"><input id="c-inv" type="checkbox"><span>Inverser l'axe vertical</span></label>
      <label class="slider"><span>Graphismes <b id="v-gfx"></b></span><span class="seg" id="s-gfx"><button data-q="low">Fluide</button><button data-q="medium">Équilibré</button><button data-q="high">Beau</button></span></label>
      <label class="check t-only"><input id="c-auto" type="checkbox"><span>Tir automatique quand un adversaire est dans le viseur</span></label>
      <label class="slider t-only"><span>Taille des boutons <b id="v-pad"></b></span><input id="r-pad" type="range" min="0.8" max="1.35" step="0.05"></label>
      <p class="note k-only">Clique sur une touche puis appuie sur la nouvelle (clavier, bouton de souris ou molette). <kbd>Échap</kbd> annule, <kbd>Retour</kbd> efface.</p>
      <div class="row"><button id="s-reset" class="chip">Touches par défaut</button><button id="s-close" class="cta small">Fermer</button></div>
    </div>
    <div class="col k-only"><table class="binds"><tbody></tbody></table></div>
  </div>`;
  const rs = $('#r-sens') as HTMLInputElement, rf = $('#r-fov') as HTMLInputElement, ci = $('#c-inv') as HTMLInputElement;
  const show = () => { rs.value = String(prefs.sens); rf.value = String(prefs.fov); ci.checked = prefs.invY; $('#v-sens').textContent = `× ${prefs.sens.toFixed(2)}`; $('#v-fov').textContent = `${prefs.fov}°`; };
  rs.oninput = () => { prefs.sens = +rs.value; savePrefs(); show(); };
  rf.oninput = () => { prefs.fov = +rf.value; savePrefs(); show(); };
  ci.onchange = () => { prefs.invY = ci.checked; savePrefs(); };
  // qualité graphique : enregistrée puis appliquée au rechargement (textures, ombres et résolution se décident au démarrage)
  let curQ = 'auto'; try { curQ = localStorage.getItem('nfg.gfx') ?? 'auto'; } catch { /* */ }
  const live = (document.documentElement.dataset.gfx ?? '');
  for (const b of box.querySelectorAll<HTMLButtonElement>('#s-gfx button')) {
    b.classList.toggle('on', b.dataset.q === (curQ === 'auto' ? live : curQ));
    b.onclick = () => { try { localStorage.setItem('nfg.gfx', b.dataset.q!); } catch { /* */ } location.reload(); };
  }
  $('#v-gfx').textContent = curQ === 'auto' ? '(auto)' : '';
  const ca = $('#c-auto') as HTMLInputElement, rp = $('#r-pad') as HTMLInputElement;
  const showT = () => { ca.checked = prefs.auto; rp.value = String(prefs.pad); $('#v-pad').textContent = `× ${prefs.pad.toFixed(2)}`; document.documentElement.style.setProperty('--pad', String(prefs.pad)); };
  ca.onchange = () => { prefs.auto = ca.checked; savePrefs(); };
  rp.oninput = () => { prefs.pad = +rp.value; savePrefs(); showT(); };
  showT();
  $('#s-reset').onclick = () => { input.resetBinds(); renderBinds(); refresh(); };
  $('#s-close').onclick = () => closeSettings();
  box.addEventListener('pointerdown', e => { if (e.target === box && !input.capture) closeSettings(); });
  addEventListener('keydown', e => { if (e.code === 'Escape' && !box.classList.contains('hidden') && !input.capture) closeSettings(); });
  function renderBinds() {
    box.querySelector('.binds tbody')!.innerHTML = ACTIONS.map(([a, name]) => `<tr><th>${name}</th>${[0, 1].map(s => `<td><button data-a="${a}" data-s="${s}">${input.binds[a][s] ? keyLabel(input.binds[a][s]) : '<i>—</i>'}</button></td>`).join('')}</tr>`).join('');
    box.querySelectorAll<HTMLButtonElement>('.binds button').forEach(b => b.onclick = () => {
      box.querySelectorAll('.binds button.wait').forEach(x => x.classList.remove('wait'));
      b.classList.add('wait'); b.textContent = 'Appuie…';
      const a = b.dataset.a as Action, s = +b.dataset.s!;
      setTimeout(() => { input.capture = code => { input.setBind(a, s, code === 'Backspace' ? null : code); renderBinds(); refresh(); }; }, 0);
    });
  }
  (box as any)._render = () => { show(); renderBinds(); };
}
export function openSettings(after: () => void = () => {}) {
  onClose = after; const box = $('#settings');
  (box as any)._render(); box.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
export function closeSettings() { input.capture = null; $('#settings').classList.add('hidden'); onClose(); }
export const settingsOpen = () => !$('#settings').classList.contains('hidden');
