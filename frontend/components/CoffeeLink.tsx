import { COFFEE_URL } from '@/lib/config';

/** "Buy me a coffee" link. Renders nothing unless NEXT_PUBLIC_BUY_ME_A_COFFEE_URL is set. */
export function CoffeeLink({
  className = '',
  role,
  onClick,
}: {
  className?: string;
  role?: string;
  onClick?(): void;
}) {
  if (!COFFEE_URL) return null;
  return (
    <a
      href={COFFEE_URL}
      target="_blank"
      rel="noopener noreferrer"
      role={role}
      onClick={onClick}
      className={`items-center gap-2 ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z" />
        <path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2.5M13 3v2.5" />
      </svg>
      Buy me a coffee
    </a>
  );
}
