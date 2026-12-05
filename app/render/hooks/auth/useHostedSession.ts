'use client';

import { useEffect, useState } from 'react';
import { getAuth, onAuthStateChanged, type Auth } from 'firebase/auth';

import { app } from '../../config/firebase.config';

/**
 * Whether there is a Firebase session, which the community service requires
 * for every call (its public lists included). The desktop app runs as the local
 * user until someone signs in, so without one the community lists cannot load.
 * `null` until Firebase has restored any saved session.
 *
 * Firebase is only touched in the effect: pages are prerendered at build time,
 * where getAuth throws when the build has no Firebase settings. Without them
 * nobody can sign in, so the answer is `false`.
 */
export function useHostedSession(): boolean | null {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let auth: Auth;
    try {
      auth = getAuth(app);
    } catch {
      setSignedIn(false);
      return;
    }
    if (auth.currentUser) setSignedIn(true);
    return onAuthStateChanged(auth, (user) => setSignedIn(!!user));
  }, []);
  return signedIn;
}
