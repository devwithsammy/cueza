import { Logo } from '@/components/Logo';
import { ButtonLink } from '@/components/ui/Button';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
      <Logo />
      <h1 className="mt-10 font-display text-5xl font-semibold">Scratch.</h1>
      <p className="mt-3 text-ink-400">That page went in the wrong pocket.</p>
      <ButtonLink href="/" variant="primary" className="mt-8">
        Back to the table
      </ButtonLink>
    </div>
  );
}
