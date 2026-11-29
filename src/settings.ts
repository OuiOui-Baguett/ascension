// ============================================================
// Réglages : sensibilité de la souris, axe vertical, champ de vision, et
// toutes les touches (2 par action), enregistrés dans le navigateur.
// ============================================================
import { ACTIONS, keyLabel, type Action, type Input } from './input';

export const prefs = { sens: 1, invY: false, fov: 80, fps: false };
try {
  const p = JSON.parse(localStorage.getItem('nfg.prefs') ?? 'null');
  if (p) Object.assign(prefs, { sens: +p.sens || 1, invY: !!p.invY, fov: Math.max(65, Math.min(105, +p.fov || 80)), fps: !!p.fps });
  else { const old = localStorage.getItem('nfg.sens'); if (old !== null) prefs.sens = [.7, 1, 1.35, 1.75][+old] ?? 1; }
} catch { /* */ }
export const savePrefs = () => { try { localStorage.setItem('nfg.prefs', JSON.stringify(prefs)); } catch { /* */ } };

const $ = (s: string) => document.querySelector(s) as HTMLElement;
let input: Input;
let onClose = () => {};
export function initSettings(inp: Input, refresh: () => void) {
  input = inp;
  const box = $('#settings');
  box.innerHTML = `<div class="panel set-panel" role="dialog" aria-label="Réglages">
    <div class="col">
      <h2>Réglages</h2>
      <label class="slider"><span>Sensibilité de la souris <b id="v-sens"></b></span><input id="r-sens" type="range" min="0.25" max="3" step="0.05"></label>
      <label class="slider"><span>Champ de vision <b id="v-fov"></b></span><input id="r-fov" type="range" min="65" max="105" step="1"></label>
      <label class="check"><input id="c-inv" type="checkbox"><span>Inverser l'axe vertical</span></label>
      <p class="note">Clique sur une touche puis appuie sur la nouvelle (clavier, bouton de souris ou molette). <kbd>Échap</kbd> annule, <kbd>Retour</kbd> efface.</p>
      <div class="row"><button id="s-reset" class="chip">Touches par défaut</button><button id="s-close" class="cta small">Fermer</button></div>
    </div>
    <div class="col"><table class="binds"><tbody></tbody></table></div>
  </div>`;
  const rs = $('#r-sens') as HTMLInputElement, rf = $('#r-fov') as HTMLInputElement, ci = $('#c-inv') as HTMLInputElement;
  const show = () => { rs.value = String(prefs.sens); rf.value = String(prefs.fov); ci.checked = prefs.invY; $('#v-sens').textContent = `× ${prefs.sens.toFixed(2)}`; $('#v-fov').textContent = `${prefs.fov}°`; };
  rs.oninput = () => { prefs.sens = +rs.value; savePrefs(); show(); };
  rf.oninput = () => { prefs.fov = +rf.value; savePrefs(); show(); };
  ci.onchange = () => { prefs.invY = ci.checked; savePrefs(); };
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
