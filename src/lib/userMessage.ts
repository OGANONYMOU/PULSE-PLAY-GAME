// Users see our own wording or the server's plain sentences, never internals.
// ponytail: pattern filter, not an allowlist. Add a pattern if something technical slips through.
const RAW = /edge function|non-2xx|status code|violates|constraint|relation|column|schema|permission denied|row-level|security policy|jwt|token|pgrst|postgres|database|sql|syntax|duplicate key|null value|invalid input|uuid|fetch|network|econn|timed? ?out|unexpected|cannot read|is not a function|is not defined|undefined|\[object|Error:|[a-z]+_[a-z]+|[{}<>]|::/i;

export const GENERIC_ERROR = 'Something went wrong. Please try again.';

export function userMessage(message: unknown, fallback = GENERIC_ERROR): string {
  const text = message instanceof Error ? message.message : message;
  return typeof text === 'string' && text.trim() && text.length <= 300 && !RAW.test(text)
    ? text
    : fallback;
}
