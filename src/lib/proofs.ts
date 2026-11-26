import { supabase } from '@/lib/supabase';

/**
 * Match/dispute evidence lives in the PRIVATE `match-proofs` bucket. We store an opaque
 * reference (`proof:<path>`), never a public URL, and mint a short-lived signed URL when
 * someone with access (uploader, opponent, host, staff) views it. Access itself is
 * enforced by Storage policies, not by hiding the link.
 */
const BUCKET = 'match-proofs';
export const PROOF_PREFIX = 'proof:';

export async function uploadProof(path: string, file: File): Promise<string> {
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw new Error(`Evidence upload failed: ${error.message}`);
  return PROOF_PREFIX + path;
}

/** Turns a stored reference into a viewable URL. Legacy absolute URLs pass through unchanged. */
export async function resolveProofUrl(ref: string | null | undefined, expiresInSeconds = 300): Promise<string | null> {
  if (!ref) return null;
  if (!ref.startsWith(PROOF_PREFIX)) return /^https?:\/\//.test(ref) ? ref : null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(ref.slice(PROOF_PREFIX.length), expiresInSeconds);
  return error ? null : data.signedUrl;
}

/** File extension safe for use in an object key. */
export function safeExt(name: string, fallback = 'jpg'): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : fallback;
}

/** Real SHA-256 (hex) of a file, computed in the browser, for evidence integrity records. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
