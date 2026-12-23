import type { PracticeCue } from '../game/practice.ts';

/** Inline SVG drawings for practice cards. No network request and no image host. */
const PATHS: Record<PracticeCue, string> = {
  bakery:
    'M7 22h18v3H7zm2-2c0-5.2 3.1-8.5 7-8.5s7 3.3 7 8.5H9zm7-12.2c.9-1.6 2.8-1.6 3.6 0 .5 1-.1 2.1-1.8 2.1s-2.3-1.1-1.8-2.1z',
  boat: 'M6 21.5 9 18h14l3 3.5H6zM15.2 8.2 10 18h5.2V8.2zm1.6 0V18H23L16.8 8.2z',
  library: 'M6 8.5c3.2-1.4 6.2-1.4 9 0v15c-2.8-1.3-5.8-1.3-9 0v-15zm11 0c2.8-1.4 5.8-1.4 9 0v15c-3.2-1.3-6.2-1.3-9 0v-15z',
  bus: 'M6 11h20v10H6zm2 2.2h6.2V17H8zm8.2 0H24V17h-7.8zM8.5 22.2a1.8 1.8 0 1 0 0 .1zm15 0a1.8 1.8 0 1 0 0 .1zM7 9.2h18V11H7z',
  garden: 'M15.2 24V14.8c-3.4.4-6.2-1.6-7-4.6 3.3.2 5.6 1.6 6.6 3.8.2-3.6 2.4-6.4 6.4-7.4-.6 3.6-.4 6.2 1.4 8.2 1.8-1.4 4.2-1.8 6.4-1.2-1.6 2.8-4.2 4.2-7.4 4.2V24h-6.4z',
  mugs: 'M6.5 11h11v10.2A3.3 3.3 0 0 1 14.2 24.5h-4.4A3.3 3.3 0 0 1 6.5 21.2V11zm11 2.4h2.4a2.6 2.6 0 0 1 0 5.2h-2.4v-5.2zM20 12.2h5.5v8.4A2.8 2.8 0 0 1 22.7 23.4H21',
  chess: 'M11 24h10l1.2-3H9.8zm2.2-3.2 1.1-7.2h3.4l1.1 7.2zM13.2 12a2.8 2.8 0 1 1 5.6 0 2.8 2.8 0 0 1-5.6 0zM16 6.2l1.3 2.4h-2.6z',
  repair: 'M20.8 7.2a5 5 0 0 0-6.6 6.2L7.4 20.2a2 2 0 0 0 2.8 2.8l6.8-6.8a5 5 0 0 0 6.2-6.6l-2.6 2.6-2.4-2.4z',
  choir: 'M12.2 23.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zm10.2-1.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM14.6 8.2h2.2v11.2h-2.2zm10.2-1.8h2.2v11.2h-2.2zM16.8 8.2l10.2-1.8v2.6L16.8 10.8z',
  ferry: 'M5.5 19.2h21L24 24H8zm2.2-1.6 1.8-6.2h12.8l1.8 6.2H7.7zM13 8.2h6v2.4h-6z',
  paint: 'M8 22.5h9.5V26H8zM19.2 7.4l5.2 5.2-9.6 9.6H9.6v-5.2zm3.4 1.2 1.8 1.8-1.6 1.6-1.8-1.8z',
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
