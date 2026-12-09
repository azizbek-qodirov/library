import type { Message } from '../../../shared/i18n';
import { API_BASE_URL } from './types';
import { responseError } from '../../../shared/api-errors';

let authorization: string | undefined;
let devSetupLinks = false;
export const readerDevSetupLinksEnabled = () => devSetupLinks;

export class StaffSignInError extends Error {
  readonly key: Message;

  constructor(key: Message) {
    super(key);
    this.key = key;
  }
}

export async function signIn(username: string, password: string) {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  const credentials = `Basic ${btoa(String.fromCharCode(...bytes))}`;
  const response = await fetch(`${API_BASE_URL}/staff/session`, {
    headers: { Authorization: credentials },
  });
  if (response.status === 503) throw new StaffSignInError('Staff access has not been configured.');
  if (!response.ok) throw new StaffSignInError('Sign-in failed. Check your username and password.');
  authorization = credentials;
  devSetupLinks = response.headers.get('X-Reader-Dev-Setup-Links') === 'true';
}

export function signOut() {
  authorization = undefined;
  devSetupLinks = false;
}

export function staffFetch(url: string, options?: RequestInit) {
  const headers = new Headers(options?.headers);
  if (authorization) headers.set('Authorization', authorization);
  return fetch(url, { ...options, headers, redirect: 'error' });
}

export async function readAPI<T = void>(path: string, options?: RequestInit): Promise<T> {
  const response = await staffFetch(`${API_BASE_URL}${path}`, options);
  if (!response.ok) {
    throw await responseError(response);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}
