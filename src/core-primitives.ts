import { createHash } from 'node:crypto';
import { refusalText, type RefusalDetail } from './refusals.ts';

export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
/** Refuse with a code and what the caller needs next: exact wording, or
 * detail fields joined to the code's shared explanation (refusals.ts). */
export function fail(code: string, detail?: string | RefusalDetail): never { throw new MemoirError(code, refusalText(code, detail)); }
export class MemoirError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
