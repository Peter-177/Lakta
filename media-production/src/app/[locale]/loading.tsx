import { useLocale } from 'next-intl';

/**
 * Shown the moment a link is clicked, while the page is still being rendered on the server.
 * Without it a click on a dynamic page changes nothing until the whole answer arrives.
 */
export default function Loading() {
  const isAr = useLocale() === 'ar';

  return (
    <main role="status" className="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <span className="sr-only">{isAr ? 'جاري التحميل…' : 'Loading…'}</span>
      <div aria-hidden="true" className="flex animate-pulse flex-col gap-8 motion-reduce:animate-none">
        <div className="flex flex-col gap-3">
          <div className="h-10 w-2/3 max-w-sm rounded-xl bg-border-default" />
          <div className="h-5 w-full max-w-lg rounded-lg bg-border-subtle" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-border-subtle" />
          ))}
        </div>
      </div>
    </main>
  );
}
