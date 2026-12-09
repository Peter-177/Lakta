import type { ReactNode } from 'react';

/** The title block of a signed-in or admin page: display-face title, a violet rule, a short intro. */
export function PageHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  /** An action beside the title, for example "New booking". */
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-black text-text-primary sm:text-3xl">{title}</h1>
        {children}
      </div>
      <span aria-hidden="true" className="h-1 w-16 rounded-full bg-brand-gradient" />
      {description && <p className="mt-1 max-w-prose text-sm text-text-secondary">{description}</p>}
    </header>
  );
}
