import Link from 'next/link';

export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-2.5"
      aria-label="Tamatsuki home"
    >
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <circle cx="16" cy="16" r="14" fill="#141414" />
        <circle cx="16" cy="16" r="6.5" fill="#f6f2e8" />
        <text
          x="16"
          y="19.6"
          textAnchor="middle"
          fontSize="9"
          fontWeight="700"
          fill="#141414"
          fontFamily="system-ui"
        >
          8
        </text>
        <circle cx="11" cy="9.5" r="3.2" fill="#fff" opacity="0.18" />
      </svg>
      <span className="font-display text-xl font-semibold tracking-tight text-ink-100 group-hover:text-brass-200">
        Tamatsuki
      </span>
    </Link>
  );
}
