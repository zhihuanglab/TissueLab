'use client';

import { useEffect, useState } from 'react';
import { getAuth, onAuthStateChanged } from 'firebase/auth';

import { app } from '../../config/firebase.config';

/**
 * Whether there is a Firebase session, which the community service requires
 * for every call (its public lists included). The desktop app runs as the local
 * user until someone signs in, so without one the community lists cannot load.
 * `null` until Firebase has restored any saved session.
 */
export function useHostedSession(): boolean | null {
  const [signedIn, setSignedIn] = useState<boolean | null>(() =>
    getAuth(app).currentUser ? true : null,
  );
  useEffect(() => onAuthStateChanged(getAuth(app), (user) => setSignedIn(!!user)), []);
  return signedIn;
}
