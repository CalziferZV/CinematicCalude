import type { SVGProps } from 'react';

/** Iconos del juego: trazos simples en currentColor (24x24). */
export type GameIcon =
  | 'gift' | 'fist' | 'link' | 'shield' | 'star' | 'crown' | 'baton' | 'pyramid' | 'scatter' | 'heart'
  | 'people' | 'hourglass' | 'skull' | 'swords' | 'palette' | 'tree'
  | 'spring' | 'summer' | 'autumn' | 'winter'
  | 'play' | 'pause' | 'flask' | 'trophy' | 'globe' | 'book' | 'layers' | 'terrain' | 'flag' | 'burst'
  | 'close' | 'target' | 'help' | 'dice' | 'chat' | 'chevron' | 'send' | 'stop';

const PATHS: Record<GameIcon, string> = {
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0',
  fist: 'M7 11V8a2 2 0 0 1 4 0v3M11 10V7a2 2 0 0 1 4 0v4M15 10a2 2 0 0 1 4 0v4c0 4-3 7-7 7s-6-3-6-6v-3a2 2 0 0 1 4 0',
  link: 'M10 14a4 4 0 0 1 0-6l3-3a4 4 0 0 1 6 6l-1.5 1.5M14 10a4 4 0 0 1 0 6l-3 3a4 4 0 0 1-6-6l1.5-1.5',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  crown: 'M3 18h18M4 17L3 7l5 4 4-6 4 6 5-4-1 10z',
  baton: 'M5 19l9-9M14 10l3-3a2 2 0 0 1 3 3l-3 3M14 10l3 3M4 20l2-1',
  pyramid: 'M12 3l9 17H3zM7.5 12h9M5 16h14',
  scatter: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5 5l3 3M19 5l-3 3M5 19l3-3M19 19l-3-3',
  heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 11a2.5 2.5 0 1 0 0-5M18 14c2 .6 3 2.6 3 6',
  hourglass: 'M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9',
  skull: 'M12 3c-4.4 0-8 3.1-8 7.5 0 2.5 1.2 4 3 5V19h10v-3.5c1.8-1 3-2.5 3-5C20 6.1 16.4 3 12 3zM9 11h.01M15 11h.01M10 19v2M14 19v2',
  swords: 'M4 4l9 9M20 4l-9 9M6 15l3 3M18 15l-3 3M4 20l3-3M20 20l-3-3',
  palette: 'M12 3a9 9 0 0 0 0 18c1.5 0 2-1 2-2s-1-2 0-3 4 0 5-2a9 9 0 0 0-7-11zM7.5 11h.01M10 7h.01M15 7.5h.01',
  tree: 'M12 22v-6M12 16c-4 0-7-2.5-7-6 0-2.5 2-4 3.5-4.5C9 3.5 10.4 2 12 2s3 1.5 3.5 3.5C17 6 19 7.5 19 10c0 3.5-3 6-7 6z',
  spring: 'M12 21v-9M12 12c0-4 3-6 7-6 0 4-3 6-7 6zM12 15c0-3-2.5-5-6-5 0 3 2.5 5 6 5z',
  summer: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  autumn: 'M5 19c0-8 5-14 14-14 0 9-6 14-14 14zM5 19l7-7',
  winter: 'M12 2v20M4 7l16 10M20 7L4 17M9 3l3 2 3-2M9 21l3-2 3 2',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4c0 3 1.5 4.5 4 5M16 6h4c0 3-1.5 4.5-4 5M12 13v4M8 21h8M9 17h6',
  globe: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c2.5 2.5 3.5 6 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-6-3.5-9s1-6.5 3.5-9z',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  terrain: 'M3 19l6-9 4 5 3-4 5 8z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  burst: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6',
  close: 'M6 6l12 12M18 6L6 18',
  target: 'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 2v3M12 19v3M2 12h3M19 12h3',
  help: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01',
  dice: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01',
  chat: 'M4 5h16v11H9l-5 4z',
  chevron: 'M9 6l6 6-6 6',
  send: 'M4 12l16-8-6 16-3-6z',
  stop: 'M6 6h12v12H6z',
};

export function Icon({ name, size = 18, ...rest }: { name: GameIcon; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Retrato del Cronista: un búho, como el de Minerva, que alza el vuelo al caer la tarde. */
export function OwlPortrait({ size = 56, talking = false }: { size?: number; talking?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <radialGradient id="owl-bg" cx="50%" cy="40%" r="70%">
          <stop offset="0%" stopColor="#2b3a66" />
          <stop offset="100%" stopColor="#0d1326" />
        </radialGradient>
        <linearGradient id="owl-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c08a4d" />
          <stop offset="100%" stopColor="#7a4f2a" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="31" fill="url(#owl-bg)" stroke="#f4c35a" strokeWidth="2" />
      <circle cx="49" cy="15" r="3.5" fill="#f4e7c2" opacity="0.9" />
      <path d="M17 52c0-14 6-25 15-25s15 11 15 25z" fill="url(#owl-body)" />
      <path d="M17 26l4-9 6 6M47 26l-4-9-6 6" fill="#7a4f2a" />
      <ellipse cx="32" cy="30" rx="14" ry="11" fill="#d9a865" />
      <circle cx="26" cy="29" r="6" fill="#f8efd8" />
      <circle cx="38" cy="29" r="6" fill="#f8efd8" />
      <circle cx="26" cy="29" r={talking ? 3.4 : 3} fill="#1a1208" />
      <circle cx="38" cy="29" r={talking ? 3.4 : 3} fill="#1a1208" />
      <circle cx="27.2" cy="27.8" r="1" fill="#fff" />
      <circle cx="39.2" cy="27.8" r="1" fill="#fff" />
      <path d="M30 33l2 4 2-4z" fill="#f4c35a" />
      <path d="M24 44c3 2 13 2 16 0M23 48c4 2 14 2 18 0" stroke="#5c3a1c" strokeWidth="1.4" fill="none" opacity="0.6" />
    </svg>
  );
}
