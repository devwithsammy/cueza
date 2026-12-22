import type { ReactNode } from 'react';

/**
 * The avatars a player can choose, drawn on a 64×64 square that is cropped to a
 * circle. Keep the ids in step with backend/src/modules/users/avatars.ts.
 */
export const AVATARS: Record<string, { label: string; art: ReactNode }> = {
  'eight-ball': {
    label: 'Eight ball',
    art: (
      <>
        <path fill="#b8934a" d="M0 0h64v64H0z" />
        <circle cx="32" cy="32" r="25" fill="#141414" />
        <circle cx="32" cy="32" r="12" fill="#f6f2e8" />
        <g fill="none" stroke="#141414" strokeWidth="2.6">
          <circle cx="32" cy="28.2" r="3.2" />
          <circle cx="32" cy="35.6" r="4.1" />
        </g>
        <ellipse
          cx="21"
          cy="17"
          rx="6"
          ry="3.4"
          fill="#fff"
          opacity=".3"
          transform="rotate(-38 21 17)"
        />
      </>
    ),
  },
  'nine-ball': {
    label: 'Nine ball',
    art: (
      <>
        <path fill="#252a31" d="M0 0h64v64H0z" />
        <circle cx="32" cy="32" r="25" fill="#f6f2e8" />
        <path
          fill="#f2c230"
          d="M10.1 20h43.8a25 25 0 0 1 0 24H10.1a25 25 0 0 1 0-24z"
        />
        <circle cx="32" cy="32" r="10" fill="#f6f2e8" />
        <g fill="none" stroke="#141414" strokeWidth="2.6" strokeLinecap="round">
          <circle cx="32" cy="29" r="3.7" />
          <path d="M35.7 29c0 4-1 7-4.4 8.6" />
        </g>
        <ellipse
          cx="21"
          cy="15.5"
          rx="6"
          ry="3"
          fill="#fff"
          transform="rotate(-38 21 15.5)"
        />
      </>
    ),
  },
  'cue-ball': {
    label: 'Cue ball',
    art: (
      <>
        <path fill="#1f8a63" d="M0 0h64v64H0z" />
        <ellipse cx="36" cy="38" rx="21" ry="19" fill="#0b3a2a" opacity=".6" />
        <circle cx="32" cy="32" r="20" fill="#f6f2e8" />
        <path
          fill="#d9d0bd"
          d="M50.5 24.5A20 20 0 1 1 15 42.5a22 22 0 0 0 35.5-18z"
        />
        <circle cx="37" cy="29" r="2.6" fill="#d23a2e" />
        <circle cx="25" cy="23" r="4" fill="#fff" />
      </>
    ),
  },
  rack: {
    label: 'Rack',
    art: (
      <>
        <path fill="#146046" d="M0 0h64v64H0z" />
        <path
          fill="none"
          stroke="#cfaa62"
          strokeWidth="4"
          strokeLinejoin="round"
          d="M32 8 55 48H9z"
        />
        <circle cx="32" cy="22" r="5.5" fill="#f2c230" />
        <circle cx="26" cy="32" r="5.5" fill="#d23a2e" />
        <circle cx="38" cy="32" r="5.5" fill="#2457b8" />
        <circle cx="20" cy="42" r="5.5" fill="#ef7a26" />
        <circle cx="32" cy="42" r="5.5" fill="#141414" />
        <circle cx="44" cy="42" r="5.5" fill="#7f4bb8" />
      </>
    ),
  },
  chalk: {
    label: 'Chalk',
    art: (
      <>
        <path fill="#ecdcb6" d="M0 0h64v64H0z" />
        <path fill="#5b9bd8" d="m32 13 20 10-20 10-20-10z" />
        <path fill="#2b67a5" d="M12 23l20 10v21L12 44z" />
        <path fill="#1c4a7c" d="M52 23 32 33v21l20-10z" />
        <ellipse cx="32" cy="23" rx="8.5" ry="4.2" fill="#2b67a5" />
        <g fill="#5b9bd8">
          <circle cx="9" cy="51" r="1.8" />
          <circle cx="15" cy="55" r="1.3" />
          <circle cx="53" cy="52" r="1.6" />
        </g>
      </>
    ),
  },
  'crossed-cues': {
    label: 'Crossed cues',
    art: (
      <>
        <path fill="#7a2a24" d="M0 0h64v64H0z" />
        <g strokeLinecap="round">
          <path
            stroke="#e9dcc0"
            strokeWidth="3.6"
            d="M14 12 40 42M50 12 24 42"
          />
          <path
            stroke="#1a0f09"
            strokeWidth="5.4"
            d="m40 42 9 10.4M24 42l-9 10.4"
          />
          <path
            stroke="#7fb4e6"
            strokeWidth="3.6"
            d="m13 10.9 1 1.1M51 10.9 50 12"
          />
        </g>
        <circle cx="32" cy="15" r="6" fill="#f6f2e8" />
      </>
    ),
  },
  sakura: {
    label: 'Cherry blossom',
    art: (
      <>
        <path fill="#3a2338" d="M0 0h64v64H0z" />
        <g fill="#f4b6c8">
          {[0, 72, 144, 216, 288].map((a) => (
            <path
              key={a}
              transform={`rotate(${a} 32 32)`}
              d="M32 32C21 25 22 12 28 9l4 4 4-4c6 3 7 16-4 23z"
            />
          ))}
        </g>
        <g stroke="#c9517a" strokeWidth="1.6" strokeLinecap="round">
          {[0, 72, 144, 216, 288].map((a) => (
            <path key={a} transform={`rotate(${a} 32 32)`} d="M32 32v-9" />
          ))}
        </g>
        <circle cx="32" cy="32" r="3.6" fill="#f2c230" />
      </>
    ),
  },
  torii: {
    label: 'Torii gate',
    art: (
      <>
        <path fill="#f0b46a" d="M0 0h64v64H0z" />
        <circle cx="32" cy="34" r="15" fill="#fbe6bd" />
        <path fill="#3b2b3f" d="M0 52h64v12H0z" />
        <g fill="#c8372d">
          <path d="M9 15c14 4 32 4 46 0l-2 8H11z" />
          <path d="M15 29h34v4.5H15z" />
          <path d="M19 22h5.5L23 53h-6zM39.5 22H45l2 31h-6z" />
          <path d="M30 22h4v8h-4z" />
        </g>
      </>
    ),
  },
  'great-wave': {
    label: 'Wave',
    art: (
      <>
        <path fill="#ecdcb6" d="M0 0h64v64H0z" />
        <circle cx="46" cy="17" r="7" fill="#d9583f" />
        <path
          fill="#2457b8"
          d="M0 64V40C6 22 22 14 36 22c7 4 8 12 3 16-1-6-8-8-12-3-5 7 3 15 14 14 9-1 16-5 23-11v26z"
        />
        <path
          fill="none"
          stroke="#f6f2e8"
          strokeWidth="3"
          strokeLinecap="round"
          d="M2 41c6-17 20-24 33-17 5 3 7 7 5 11M4 56c14 6 38 6 58-9"
        />
      </>
    ),
  },
  lantern: {
    label: 'Lantern',
    art: (
      <>
        <path fill="#1b2140" d="M0 0h64v64H0z" />
        <circle cx="32" cy="32" r="24" fill="#f0a04a" opacity=".22" />
        <path stroke="#cfaa62" strokeWidth="2" d="M32 0v13M32 50v9" />
        <ellipse cx="32" cy="32" rx="16" ry="18" fill="#e5533d" />
        <ellipse cx="32" cy="32" rx="7" ry="18" fill="#f58a5b" />
        <g fill="none" stroke="#a52f22" strokeWidth="1.5">
          <path d="M19 22c8 3 18 3 26 0M16 32c10 3 22 3 32 0M19 42c8 3 18 3 26 0" />
        </g>
        <path fill="#141414" d="M24 12h16v4H24zM24 48h16v4H24z" />
      </>
    ),
  },
  fox: {
    label: 'Fox',
    art: (
      <>
        <path fill="#0f4a36" d="M0 0h64v64H0z" />
        <path fill="#e8792f" d="M12 9 27 20h10L52 9l2 25-22 22L10 34z" />
        <path fill="#3a1c10" d="m15.5 15 8 6-7.5 6zM48.5 15l-8 6 7.5 6z" />
        <path
          fill="#f6f2e8"
          d="M10 34c8-2 17 3 22 14 5-11 14-16 22-14L32 56z"
        />
        <g fill="none" stroke="#141414" strokeWidth="2.6" strokeLinecap="round">
          <path d="M18 32c2-2.5 5-2.5 7 0M39 32c2-2.5 5-2.5 7 0" />
        </g>
        <circle cx="32" cy="52.5" r="3.2" fill="#141414" />
      </>
    ),
  },
  cat: {
    label: 'Lucky cat',
    art: (
      <>
        <path fill="#c8372d" d="M0 0h64v64H0z" />
        <path
          fill="#f6f2e8"
          d="M12 10 26 18h12l14-8 1 24c0 12-9 19-21 19s-21-7-21-19z"
        />
        <path fill="#f0a3a0" d="m16 16 6 4-6 6zM48 16l-6 4 6 6z" />
        <g fill="none" stroke="#141414" strokeWidth="2.4" strokeLinecap="round">
          <path d="M19 33c2-3 6-3 8 0M37 33c2-3 6-3 8 0M27 42c1 3 4 3 5 0 1 3 4 3 5 0" />
        </g>
        <path fill="#d23a2e" d="M29.5 38h5L32 41z" />
        <path fill="#b8934a" d="M16 51c10 5 22 5 32 0v5c-10 5-22 5-32 0z" />
        <circle cx="32" cy="57" r="4.5" fill="#f2c230" />
      </>
    ),
  },
};
