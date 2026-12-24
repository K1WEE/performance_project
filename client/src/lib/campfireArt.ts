/**
 * Built-in pictures for the campfire cue, used until the Operator uploads their own.
 * They are data URLs so they go through the same <img> / canvas code as uploaded images.
 */

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** A split log lying on its side, with the cut end showing its rings */
export const BUILTIN_WOOD_SRC = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 80">
  <defs>
    <linearGradient id="bark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#8a5a2b"/>
      <stop offset="0.45" stop-color="#6b4220"/>
      <stop offset="1" stop-color="#3f2612"/>
    </linearGradient>
    <radialGradient id="cut" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#f3d39a"/>
      <stop offset="0.7" stop-color="#d9a868"/>
      <stop offset="1" stop-color="#9c6a35"/>
    </radialGradient>
  </defs>
  <rect x="22" y="10" width="178" height="60" rx="16" fill="url(#bark)"/>
  <path d="M40 24 C80 20 120 30 170 22 M36 44 C90 40 130 50 186 42 M48 58 C96 55 140 62 178 56" stroke="#2e1b0c" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.55"/>
  <path d="M150 10 l10 -8 l6 9 z" fill="#5b3a1c"/>
  <ellipse cx="200" cy="40" rx="17" ry="30" fill="url(#cut)" stroke="#5b3a1c" stroke-width="3"/>
  <ellipse cx="200" cy="40" rx="10" ry="18" fill="none" stroke="#b07a40" stroke-width="2"/>
  <ellipse cx="200" cy="40" rx="4" ry="7" fill="none" stroke="#b07a40" stroke-width="2"/>
  <ellipse cx="22" cy="40" rx="12" ry="30" fill="#4a2d14"/>
</svg>`);

/** A whole river fish, side view, head to the left (raw: silver-blue) */
export const BUILTIN_FISH_SRC = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 110">
  <defs>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5b7f99"/>
      <stop offset="0.5" stop-color="#a9c4d3"/>
      <stop offset="1" stop-color="#e8eff3"/>
    </linearGradient>
  </defs>
  <path d="M188 55 L236 18 L226 55 L236 92 Z" fill="#6d8fa6"/>
  <path d="M96 16 C110 2 136 4 148 18 Z" fill="#6d8fa6"/>
  <path d="M112 92 C122 104 140 104 146 92 Z" fill="#6d8fa6"/>
  <path d="M8 56 C26 22 72 12 120 14 C160 16 186 34 196 55 C186 76 160 94 120 96 C72 98 26 88 8 56 Z" fill="url(#body)" stroke="#47667c" stroke-width="3"/>
  <path d="M60 30 C66 46 66 66 60 82" stroke="#47667c" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M90 34 q8 6 0 12 M110 34 q8 6 0 12 M130 34 q8 6 0 12 M100 52 q8 6 0 12 M120 52 q8 6 0 12 M140 52 q8 6 0 12 M110 70 q8 6 0 12 M130 70 q8 6 0 12" stroke="#7f9db1" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <circle cx="34" cy="46" r="8" fill="#ffffff" stroke="#2c3e4c" stroke-width="2"/>
  <circle cx="32" cy="46" r="4" fill="#14202a"/>
  <path d="M10 60 q8 4 16 2" stroke="#2c3e4c" stroke-width="2.5" fill="none" stroke-linecap="round"/>
</svg>`);
