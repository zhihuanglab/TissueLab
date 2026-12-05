import { initializeApp, getApps } from 'firebase/app';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

/**
 * Whether this build carries the Firebase web client (app/render/.env.local).
 * Without it the app runs signed out against the local service: no sign-in,
 * profile or community, which is what an offline machine gets too.
 */
export const isFirebaseConfigured = !!firebaseConfig.apiKey;

// Firebase Auth refuses to start without an API key, and every getAuth() call
// would throw (a blank window). With a placeholder it starts with no user;
// nothing signs in when isFirebaseConfigured is false, so the key is never sent.
const appConfig = isFirebaseConfigured ? firebaseConfig : { ...firebaseConfig, apiKey: 'firebase-not-configured' };

// Initializing Firebase - Avoid Duplicate Initializations
const app = getApps().length === 0 ? initializeApp(appConfig) : getApps()[0];

export { app };