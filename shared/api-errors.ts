import type { Message } from './i18n';
import { messages } from './messages';

export class APIError extends Error {
  readonly key: Message;
  constructor(key: Message) { super(key); this.key = key; }
}

// Only known messages may reach the UI. Unknown server details, HTML, SQL and
// network errors fall back to a translated action-specific message.
export function errorMessage(error: unknown, fallback: Message): Message {
  if (error instanceof APIError) return error.key;
  let payload: unknown = error instanceof Error ? error.message : error;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { /* A plain API message. */ }
  }
  const body = typeof payload === 'object' && payload !== null
    ? payload as Record<string, unknown> : { details: payload };
  if (body.code === 'borrower_limit_reached') return 'This borrower already has an outstanding book. Return it before borrowing another.';
  for (const value of [body.details, body.error]) {
    if (typeof value !== 'string') continue;
    if (Object.prototype.hasOwnProperty.call(messages, value)) return value as Message;
    const text = value.toLowerCase();
    if (text.includes('already has an outstanding book')) return 'This borrower already has an outstanding book. Return it before borrowing another.';
    if (text.includes('email') && (text.includes('already') || text.includes('duplicate'))) return 'This email is already assigned to another borrower.';
    if (text.includes('unavailable for checkout')) return 'This copy is unavailable for checkout.';
    if (text.includes('reference-only')) return 'Reference-only books cannot be borrowed.';
    if (text.includes('checkout date cannot')) return 'Checkout date cannot be in the future.';
    if (text.includes('birth date must')) return 'Birth date cannot be in the future.';
    if (text.includes('due date must')) return 'Due date must be on or after the checkout date.';
    if (text.includes('extension date must')) return 'Extension date must be on or after the due date.';
    if (text.includes('return date must')) return 'Return date must be between the checkout date and today.';
    if (text.includes('total copies cannot exceed')) return 'Total copies must be a whole number between 0 and 10000.';
    if (text.includes('image dimensions') || text.includes('image data is invalid')) return 'The cover image is damaged or too large. Choose another image.';
    if (text.includes('exceeds 5 mb')) return 'File size must be less than 5MB';
    if (text.includes('cannot delete') || text.includes('only returned loans can be deleted')) return 'This record is in use and cannot be deleted.';
    if (text.includes('stock below') || text.includes('outstanding loans')) return 'Copy count cannot be lower than the number of outstanding loans.';
    if (text.includes('invalid loan status transition')) return 'This loan status change is not allowed.';
    if (text.includes('request id was used')) return 'This checkout was already submitted with different details. Start a new checkout.';
  }
  return fallback;
}

export async function responseError(response: Response): Promise<APIError> {
  const fallback: Message = response.status === 401 ? 'Your staff session has expired. Sign in again.'
    : response.status === 403 ? 'You do not have permission to perform this action.'
    : response.status === 404 ? 'This record was not found. Refresh the list and try again.'
    : response.status === 409 ? 'This action conflicts with existing records. Check the details and try again.'
    : response.status === 400 ? 'Check the entered information and try again.'
    : response.status === 429 ? 'Please check your email or wait one minute before trying again.'
    : 'The service is unavailable. Please try again.';
  return new APIError(errorMessage(await response.json().catch(() => null), fallback));
}
