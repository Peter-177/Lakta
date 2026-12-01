import { SignUp } from '@clerk/nextjs';
import { Suspense } from 'react';

export const instant = false;

export default function SignUpPage() {
  return (
    <main className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center p-4">
      <Suspense>
        <SignUp />
      </Suspense>
    </main>
  );
}
