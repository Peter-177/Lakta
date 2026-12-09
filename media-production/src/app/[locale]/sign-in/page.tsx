// AI-authored (Claude Code), feature 010.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { GoogleButton } from '@/components/auth/google-button';
import { signInWithGoogle } from '@/lib/auth/actions';
import { requestOrigin, safeReturnPath } from '@/lib/auth/return-path';
import { currentUser } from '@/lib/auth/session';

export default async function SignInPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ redirect_url?: string; error?: string }>;
}) {
  const { locale } = await params;
  const { redirect_url: wanted, error } = await searchParams;
  const isAr = locale !== 'en';

  if (await currentUser()) {
    redirect(safeReturnPath(wanted, requestOrigin(await headers()), `/${locale}`));
  }

  return (
    <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-2xl border border-border-default bg-bg-elevated shadow-card p-6">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="text-2xl font-bold text-text-primary">
            {isAr ? 'تسجيل الدخول' : 'Sign in'}
          </h1>
          <p className="text-sm text-text-secondary">
            {isAr
              ? 'ادخل بحساب Google. لو دي أول مرة، حسابك بيتعمل تلقائياً.'
              : 'Sign in with your Google account. The first time, your account is made for you.'}
          </p>
        </div>

        {error && (
          <p role="alert" className="text-center text-sm text-error">
            {isAr
              ? 'تسجيل الدخول بحساب Google ما اكتملش. جرّب تاني.'
              : 'Signing in with Google did not finish. Please try again.'}
          </p>
        )}

        <form action={signInWithGoogle}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="redirect_url" value={wanted ?? ''} />
          <GoogleButton label="Continue with Google" busy={isAr ? 'جارٍ التحويل…' : 'Opening Google…'} />
        </form>
      </div>
    </main>
  );
}
