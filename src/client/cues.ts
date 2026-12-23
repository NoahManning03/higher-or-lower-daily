import type { PracticeCue } from '../game/practice.ts';

/** Inline SVG drawings for practice cards. No network request and no image host. */
const PATHS: Record<PracticeCue, string> = {
  bakery: 'M6 18h20v4H6zm2-3c0-5 3-8 8-8s8 3 8 8H8zm8-11c1.5 0 2.5 1 2.5 2.2S17.5 8.5 16 8.5 13.5 7.4 13.5 6.2 14.5 4 16 4z',
  boat: 'M5 20l3-3h16l3 3H5zm4-4 7-10 7 10H9zm7-8.2L12.4 16h7.2L16 7.8z',
  library: 'M7 6h6v20H7zm8 0h4v20h-4zm6 2 4 1.2-4.8 17.2-4-1.2z',
  bus: 'M7 8h18a2 2 0 0 1 2 2v12h-2.2a2.5 2.5 0 0 1-4.6 0H11.8a2.5 2.5 0 0 1-4.6 0H5V12l2-4zm2 3v4h6v-4H9zm8 0v4h6v-4h-6z',
  garden: 'M16 26c0-6 1-9 1-12-3 1-6-1-7-4 3 0 5 1 6 3 0-4 2-7 6-8-1 4-1 7 1 9 2-2 5-2 7-1-2 3-5 4-8 4 0 3 1 6 1 9h-7z',
  mugs: 'M6 10h12v12a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V10zm12 3h3a3 3 0 0 1 0 6h-3v-6zM20 12h6v10a3 3 0 0 1-3 3h-1',
  chess: 'M12 24h8l1-3h-10zm2-3 1-8h2l1 8zm-1-10c0-2 1.2-3.2 3-3.2S19 9 19 11s-1.2 3-3 3-3-1-3-3zM16 5.5 17.2 8h-2.4z',
  repair: 'M10 8h8l1 4h3v3h-3l-1 11h-8L9 15H6v-3h3zm4 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  choir: 'M10 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM13 8h2v10h-2zm9-2h2v10h-2zM15 8l9-2v3l-9 2z',
  ferry: 'M6 18h20l-2 6H8zm3-2 2-6h10l2 6H9zm4-8h6v2h-6z',
  paint: 'M8 22h10v4H8zm11-14 5 5-9 9H10v-5zm2.2.8 1.8 1.8-1.4 1.4-1.8-1.8z',
};

export function practiceCueIcon(cue: PracticeCue): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('cue');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[cue]);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}
