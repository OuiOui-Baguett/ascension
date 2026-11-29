// ============================================================
// Commandes. Ordinateur : touches et boutons de souris réglables (menu Réglages),
// enregistrés dans le navigateur. Téléphone : pouce gauche = joystick, glisser à
// droite = regarder, boutons à droite.
// ============================================================
export type Action = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'dash' | 'bolt' | 'spell' | 'swap' | 'slot1' | 'slot2' | 'view';
export const ACTIONS: [Action, string][] = [
  ['forward', 'Avancer'], ['back', 'Reculer'], ['left', 'Aller à gauche'], ['right', 'Aller à droite'], ['jump', 'Sauter (2 fois en l\'air)'], ['dash', 'Esquive'],
  ['bolt', 'Sort de base'], ['spell', 'Grand sort'], ['swap', 'Changer d\'élément'], ['slot1', 'Élément 1'], ['slot2', 'Élément 2'], ['view', 'Vue à la 3e / 1re personne'],
];
/** Codes physiques : « KeyW » est la touche Z sur un clavier AZERTY, W sur un QWERTY. */
export const DEFAULT_BINDS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], jump: ['Space'], dash: ['ShiftLeft'],
  bolt: ['Mouse0'], spell: ['Mouse2', 'KeyE'], swap: ['Wheel', 'KeyF'], slot1: ['Digit1'], slot2: ['Digit2'], view: ['KeyV'],
};
const NAMES: Record<string, string> = {
  Space: 'Espace', ShiftLeft: 'Maj gauche', ShiftRight: 'Maj droite', ControlLeft: 'Ctrl gauche', ControlRight: 'Ctrl droite', AltLeft: 'Alt', AltRight: 'Alt Gr',
  Tab: 'Tab', CapsLock: 'Verr. Maj', Enter: 'Entrée', Backspace: 'Retour', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Mouse0: 'Clic gauche', Mouse1: 'Clic molette', Mouse2: 'Clic droit', Mouse3: 'Souris 4', Mouse4: 'Souris 5', Wheel: 'Molette',
};
let layout: Map<string, string> | null = null;
(navigator as any).keyboard?.getLayoutMap?.().then((m: Map<string, string>) => { layout = m; }).catch(() => {});
// sans accès à la disposition du clavier, on suppose l'AZERTY pour un navigateur en français
const AZERTY: Record<string, string> = { KeyQ: 'A', KeyW: 'Z', KeyA: 'Q', KeyZ: 'W', KeyM: ',', Semicolon: 'M' };
const FR = (navigator.language || '').toLowerCase().startsWith('fr');
/** Nom lisible d'une touche, selon la disposition du clavier quand le navigateur la donne. */
export function keyLabel(code: string) {
  if (NAMES[code]) return NAMES[code];
  const l = layout?.get(code); if (l && l.trim()) return l.toUpperCase();
  if (!layout && FR && AZERTY[code]) return AZERTY[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Pavé ' + code.slice(6);
  return code;
}

export class Input {
  mx = 0; my = 0;               // joystick (-1..1), my > 0 = avancer
  lookX = 0; lookY = 0;         // déplacement de la vue accumulé depuis la dernière lecture (pixels)
  private pressed = new Set<string>();
  /** actions tenues enfoncées (sort de base en continu) */
  held = new Set<string>();
  private keyHeld = new Set<string>();
  private lookT = 0; private wheelT = 0;
  private joyId = -1; private joyO = { x: 0, y: 0 }; private lookId = -1; private lookP = { x: 0, y: 0 };
  enabled = false;
  touch = matchMedia('(pointer: coarse)').matches;
  binds: Record<Action, string[]> = structuredClone(DEFAULT_BINDS);
  private byCode = new Map<string, Action[]>();
  /** pendant le réglage d'une touche : la prochaine touche ou le prochain clic est envoyé ici */
  capture: ((code: string) => void) | null = null;
  constructor(private canvas: HTMLCanvasElement, private joy: HTMLElement, private knob: HTMLElement) {
    try { const b = JSON.parse(localStorage.getItem('nfg.binds') ?? 'null'); if (b) for (const [a] of ACTIONS) if (Array.isArray(b[a])) this.binds[a] = b[a].filter((c: unknown) => typeof c === 'string').slice(0, 2); } catch { /* */ }
    this.rebuild();
    const down = (code: string, e: Event, repeat = false) => {
      if (this.capture) { e.preventDefault(); const f = this.capture; this.capture = null; f(code); return true; }
      const acts = this.byCode.get(code); if (!acts) return false;
      for (const a of acts) { if (!repeat) this.pressed.add(a); this.held.add(a); this.keyHeld.add(a); }
      return true;
    };
    const up = (code: string) => { for (const a of this.byCode.get(code) ?? []) { this.held.delete(a); this.keyHeld.delete(a); } };
    addEventListener('keydown', e => {
      if ((e.target as HTMLElement).tagName === 'INPUT' && !this.capture) return;
      if (this.capture && e.code === 'Escape') { this.capture = null; return; }
      if (down(e.code, e, e.repeat) && this.enabled) e.preventDefault();
    });
    addEventListener('keyup', e => up(e.code));
    addEventListener('blur', () => { this.keyHeld.clear(); this.held.clear(); });
    addEventListener('contextmenu', e => { if (this.capture || this.enabled) e.preventDefault(); });
    addEventListener('mousedown', e => {
      if (this.capture) { down('Mouse' + e.button, e); return; }
      if (e.target !== canvas || this.touch || !this.enabled) return;
      if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
      down('Mouse' + e.button, e);
    });
    addEventListener('mouseup', e => up('Mouse' + e.button));
    addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) < 2 || e.timeStamp - this.wheelT < 160) return;
      if (this.capture) { this.wheelT = e.timeStamp; down('Wheel', e); return; }
      if (!this.enabled || document.pointerLockElement !== canvas) return;
      this.wheelT = e.timeStamp; for (const a of this.byCode.get('Wheel') ?? []) this.pressed.add(a);
    }, { passive: true });
    addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) { this.lookX += e.movementX; this.lookY += e.movementY; } });
    // tactile
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || !this.enabled) return;
      if (e.clientX < innerWidth * .45 && this.joyId < 0) {
        this.joyId = e.pointerId; this.joyO = { x: e.clientX, y: e.clientY };
        joy.style.left = e.clientX + 'px'; joy.style.top = e.clientY + 'px'; joy.classList.add('on');
      } else if (this.lookId < 0) { this.lookId = e.pointerId; this.lookP = { x: e.clientX, y: e.clientY }; this.lookT = e.timeStamp; }
    });
    addEventListener('pointermove', e => {
      if (e.pointerId === this.joyId) {
        let dx = e.clientX - this.joyO.x, dy = e.clientY - this.joyO.y; const l = Math.hypot(dx, dy), R = 55;
        if (l > R) { dx *= R / l; dy *= R / l; }
        this.mx = dx / R; this.my = -dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
      } else if (e.pointerId === this.lookId) {
        // accélération : un glissé rapide tourne plus (demi-tour facile), un glissé lent reste précis
        const dx = e.clientX - this.lookP.x, dy = e.clientY - this.lookP.y, ms = Math.max(4, e.timeStamp - this.lookT);
        const v = Math.hypot(dx, dy) / ms, gain = 1.5 * (1 + Math.min(1, v / 2.2) * .9);
        this.lookX += dx * gain; this.lookY += dy * gain * .85; this.lookP = { x: e.clientX, y: e.clientY }; this.lookT = e.timeStamp;
      }
    });
    const tup = (e: PointerEvent) => {
      if (e.pointerId === this.joyId) { this.joyId = -1; this.mx = this.my = 0; knob.style.transform = ''; joy.classList.remove('on'); }
      if (e.pointerId === this.lookId) this.lookId = -1;
      for (const [a, id] of this.btnPtr) if (id === e.pointerId) { this.held.delete(a); this.btnPtr.delete(a); }
    };
    addEventListener('pointerup', tup); addEventListener('pointercancel', tup);
  }
  /** Change une touche (slot 0 ou 1) ; une touche ne sert qu'à une action à la fois. */
  setBind(a: Action, slot: number, code: string | null) {
    if (code) for (const [b] of ACTIONS) this.binds[b] = this.binds[b].filter(c => c !== code);
    const l = [...this.binds[a]]; if (code) l[slot] = code; else l.splice(slot, 1);
    this.binds[a] = l.filter(Boolean).slice(0, 2);
    this.save();
  }
  resetBinds() { this.binds = structuredClone(DEFAULT_BINDS); this.save(); }
  private save() { this.rebuild(); try { localStorage.setItem('nfg.binds', JSON.stringify(this.binds)); } catch { /* */ } }
  private rebuild() { this.byCode.clear(); for (const [a] of ACTIONS) for (const c of this.binds[a]) { if (!this.byCode.has(c)) this.byCode.set(c, []); this.byCode.get(c)!.push(a); } this.keyHeld.clear(); }
  /** Libellé court des touches d'une action (« Z / ↑ »). */
  label(a: Action) { return this.binds[a].map(keyLabel).join(' / ') || '—'; }
  /** Bouton à l'écran : l'appui déclenche l'action, et le doigt peut ensuite glisser pour viser. */
  bindButton(el: HTMLElement, action: string) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      if (!this.enabled) return;
      this.pressed.add(action); this.held.add(action); this.btnPtr.set(action, e.pointerId); el.classList.add('down');
      if (this.lookId < 0 && action !== 'jump') { this.lookId = e.pointerId; this.lookP = { x: e.clientX, y: e.clientY }; this.lookT = e.timeStamp; }
    });
    const off = (e: PointerEvent) => { if (this.btnPtr.get(action) === e.pointerId) { this.held.delete(action); this.btnPtr.delete(action); } el.classList.remove('down'); };
    el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
    addEventListener('pointerup', e => { if (this.btnPtr.get(action) === e.pointerId) el.classList.remove('down'); });
  }
  private btnPtr = new Map<string, number>();
  /** Lit une action appuyée depuis la dernière fois. */
  take(a: string) { const h = this.pressed.has(a); this.pressed.delete(a); return h; }
  clear() { this.pressed.clear(); this.held.clear(); this.keyHeld.clear(); this.mx = this.my = 0; this.lookX = this.lookY = 0; }
  /** Direction de marche voulue (clavier + joystick). */
  move() {
    let x = this.mx, y = this.my;
    const k = this.keyHeld;
    if (k.has('forward')) y += 1;
    if (k.has('back')) y -= 1;
    if (k.has('left')) x -= 1;
    if (k.has('right')) x += 1;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
}
