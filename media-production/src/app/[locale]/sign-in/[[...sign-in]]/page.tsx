import { SignIn } from '@clerk/nextjs';
import { Suspense } from 'react';

export const instant = false;

export default function SignInPage() {
  return (
    <main className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center p-4">
      <Suspense>
        <SignIn />
      </Suspense>
    </main>
  );
}
