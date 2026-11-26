import { SignUp } from '@clerk/nextjs';
import { Suspense } from 'react';

export const instant = false;

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg-base p-4">
      <Suspense>
        <SignUp />
      </Suspense>
    </main>
  );
}
