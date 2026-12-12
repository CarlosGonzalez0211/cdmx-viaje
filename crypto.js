// Opens data.enc.json with the group code. Nothing readable is stored on the server.

// Keep in sync with normalizeCode() in tools/encrypt.mjs.
export const normalizeCode = (s) => String(s).toLowerCase().replace(/[\s-]+/g, '');

const bytes = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));

export async function decryptTrip(payload, code) {
  const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(normalizeCode(code)), 'PBKDF2', false, ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(payload.salt), iterations: payload.iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(payload.iv) }, key, bytes(payload.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
