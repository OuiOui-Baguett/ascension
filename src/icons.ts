// Petits pictogrammes (inventés) des 7 éléments, en SVG.
import type { ElemId } from '../shared/elements';
const svg = (d: string, fill = false) => `<svg viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${fill ? 0 : 2}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICONS: Record<ElemId, string> = {
  feu: svg('<path d="M12 2.5c.8 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.8 1.6-4.4 2.4-6.6 1 1.8 1.9 2.7 2.9 2.9-.3-2.6-.6-4.8.2-7.3z"/><path d="M12 20.5a2.4 2.4 0 0 1-2.4-2.4c0-1.6 1.3-2.4 1.6-3.8.9 1 1.6 1.5 2.3 1.6.5.6.9 1.3.9 2.2a2.4 2.4 0 0 1-2.4 2.4z" fill="#fff" fill-opacity=".55"/>', true),
  givre: svg('<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M12 5.5l-2.2-2M12 5.5l2.2-2M12 18.5l-2.2 2M12 18.5l2.2 2M6.4 8.8l-3 .6M6.4 8.8l-.9-2.9M17.6 15.2l3-.6M17.6 15.2l.9 2.9M6.4 15.2l-3-.6M6.4 15.2l-.9 2.9M17.6 8.8l3 .6M17.6 8.8l.9-2.9"/>'),
  vent: svg('<path d="M3 8.5h10.5a3 3 0 1 0-3-3M3 12.5h15a3 3 0 1 1-3 3M3 16.5h7.5"/>'),
  croissance: svg('<path d="M12 21.5V11M12 11c0-4.8 3.6-8 8.8-8 0 5-3.8 8-8.8 8zM12 14.5c0-3.8-2.8-6-7.6-6 0 3.9 2.9 6 7.6 6z"/>'),
  explosion: svg('<path d="M12 1.8l2.1 5.6 5.1-3-2.4 5.5 5.6 1.9-5.4 2.2 3.4 5-5.8-1.7-.6 5.9-2-5.5-4.3 4 1-5.9-5.9.3 4.6-3.8-4.6-3.6 5.9.1-1.3-5.8 4.5 3.9z"/>', true),
  singularite: svg('<circle cx="12" cy="12" r="3.6" fill="currentColor"/><path d="M2.5 12c2.6-3.4 16.4-3.4 19 0-2.6 3.4-16.4 3.4-19 0z"/><path d="M12 3.2a8.8 8.8 0 0 1 8.4 6.2M12 20.8a8.8 8.8 0 0 1-8.4-6.2"/>'),
  tornade: svg('<path d="M3 4h18M5.5 8h13M8 12h9M9.5 16h5.5M11 20h3"/>'),
};
