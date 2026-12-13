import { type Venue, validateVenue } from './venue';

// The whole map travels inside the link's #fragment, which browsers never send
// to a server. JSON -> deflate -> base64url.

function toB64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function encodeVenue(v: Venue): Promise<string> {
  const { sample: _s, ...rest } = v;
  const json = new TextEncoder().encode(JSON.stringify(rest));
  return toB64url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeVenue(code: string): Promise<Venue> {
  let text: string;
  try {
    text = new TextDecoder().decode(await pipe(fromB64url(code), new DecompressionStream('deflate-raw')));
  } catch {
    throw new Error('the link looks cut off or changed');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('the link does not contain a map');
  }
  return validateVenue(data);
}

export function mapCodeFromHash(hash: string): string | null {
  const m = /[#&]map=([A-Za-z0-9_-]+)/.exec(hash);
  return m ? m[1] : null;
}
