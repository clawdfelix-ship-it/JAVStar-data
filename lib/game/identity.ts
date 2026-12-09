import { randomBytes } from 'node:crypto';

export type ContactType = 'tg' | 'ig' | 'email';

export function cleanHandle(s: unknown): string {
  return String(s ?? '').trim().replace(/^@/, '');
}

export function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function isValidTg(s: string): boolean {
  return /^[a-zA-Z0-9_]{4,32}$/.test(s);
}

export function isValidIg(s: string): boolean {
  return /^[a-zA-Z0-9._]{1,30}$/.test(s);
}

export interface NormalizedContact {
  identityKey: string;
  email: string;
  tg: string;
  ig: string;
}

export function normalizeContact(input: { contact_type: string; contact: string }): NormalizedContact | null {
  const c = cleanHandle(input.contact);
  if (input.contact_type === 'email') {
    if (!isValidEmail(c)) return null;
    return { identityKey: 'e:' + c.toLowerCase(), email: c.toLowerCase(), tg: '', ig: '' };
  }
  if (input.contact_type === 'tg') {
    if (!isValidTg(c)) return null;
    return { identityKey: 't:' + c.toLowerCase(), email: '', tg: c, ig: '' };
  }
  if (input.contact_type === 'ig') {
    if (!isValidIg(c)) return null;
    return { identityKey: 'i:' + c.toLowerCase(), email: '', tg: '', ig: c };
  }
  return null;
}

export function pickIdentity(email: string, tg: string, ig: string): string | null {
  if (email) return 'e:' + email.toLowerCase();
  if (tg) return 't:' + tg.toLowerCase();
  if (ig) return 'i:' + ig.toLowerCase();
  return null;
}

export function newGameToken(): string {
  return randomBytes(24).toString('hex');
}
