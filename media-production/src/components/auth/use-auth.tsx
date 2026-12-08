'use client';
// AI-authored (Claude Code), feature 010.
import { createContext, useContext, type ReactNode } from 'react';

const SignedIn = createContext(false);

/** The server already knows who is signed in; the root layout passes it down. */
export function SignedInProvider({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  return <SignedIn.Provider value={signedIn}>{children}</SignedIn.Provider>;
}

export function useAuth() {
  return { isLoaded: true, isSignedIn: useContext(SignedIn) };
}
