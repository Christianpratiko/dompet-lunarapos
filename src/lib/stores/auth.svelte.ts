import type { User } from '../types';
import { trackRequest } from './network.svelte';

export const auth = $state<{ user: User | null; ready: boolean }>({ user: null, ready: false });

/** Reads the current session from the API (cookie-based). */
export async function refresh(): Promise<User | null> {
  try {
    const res = await fetch('/api/auth/me');
    const data = res.ok ? await res.json() : { user: null };
    auth.user = data.user ?? null;
  } catch {
    auth.user = null;
  } finally {
    auth.ready = true;
  }
  return auth.user;
}

/** Local-only sign-in used while Google OAuth is not configured. */
export async function signInDummy(name: string): Promise<User> {
  const res = await fetch('/api/auth/dummy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name })
  });
  if (!res.ok) throw new Error(`Login dummy gagal (${res.status})`);
  const { user } = await res.json();
  auth.user = user;
  auth.ready = true;
  return user;
}

export async function signOut(): Promise<void> {
  try {
    await trackRequest(() => fetch('/api/auth/logout', { method: 'POST' }));
  } finally {
    auth.user = null;
  }
}
