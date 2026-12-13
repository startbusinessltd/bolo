// Checks of a photo before anything else happens to it (contract 8.7). Pure functions: they never write, log or keep the bytes.
//   type  -> 415 BAD_TYPE   (only image/jpeg; a JSON body with base64 is not accepted)
//   size  -> 413 TOO_LARGE  (more than MAX_BYTES)
//   bytes -> 400 BAD_IMAGE  (empty, not a JPEG (FF D8 FF), no readable size, or a size that is not allowed)
export const MAX_BYTES = 1024 * 1024;       // 1 MB after the phone has resized the photo
export const MAX_EDGE = 1280;               // the phone resizes to this
export const MAX_EDGE_SERVER = 2560;        // the server accepts up to twice that (an older phone build); anything bigger is refused
export const DRAIN_BYTES = 8 * 1024 * 1024; // an over-size upload is read and thrown away up to here, then the connection is cut

/** The media type of a Content-Type header, lower case, without parameters ('' when there is none). */
export const mediaType = (header) => String(header || '').split(';')[0].trim().toLowerCase();
export const typeOk = (header) => mediaType(header) === 'image/jpeg';

/** { width, height } read from the JPEG start-of-frame marker, or null when the segments cannot be read. Reads headers only. */
export function jpegSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    let m = buf[i + 1];
    while (m === 0xff && i + 2 < buf.length) { i++; m = buf[i + 1]; }     // fill bytes
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }   // markers without a length
    if (m === 0xd9 || m === 0xda) return null;                              // end of image / start of scan before any frame header
    if (i + 4 > buf.length) return null;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    const sof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (sof) {
      if (i + 9 > buf.length) return null;
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

/** The checks on the bytes. Returns { ok: true, width, height } or { ok: false, status, error }. */
export function checkBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return { ok: false, status: 400, error: 'BAD_IMAGE' };
  if (buf.length > MAX_BYTES) return { ok: false, status: 413, error: 'TOO_LARGE' };
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return { ok: false, status: 400, error: 'BAD_IMAGE' };
  const d = jpegSize(buf);
  if (!d || d.width < 1 || d.height < 1 || Math.max(d.width, d.height) > MAX_EDGE_SERVER) return { ok: false, status: 400, error: 'BAD_IMAGE' };
  return { ok: true, width: d.width, height: d.height };
}

/**
 * Reads the request body into memory with a hard cap. Resolves { buf } (<= MAX_BYTES), { tooLarge: true } or { error: true }.
 * Over the cap the bytes are dropped at once (nothing more is kept) and only counted, so the answer can still reach the client.
 */
export function readBody(req, max = MAX_BYTES) {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > DRAIN_BYTES) { resolve({ tooLarge: true, cut: true }); return; }
    let size = 0; let over = false; let chunks = []; let done = false;
    const end = (v) => { if (done) return; done = true; chunks = []; resolve(v); };
    req.on('data', (c) => {
      size += c.length;
      if (size > DRAIN_BYTES) { end({ tooLarge: true, cut: true }); return; }
      if (size > max) { over = true; chunks = []; return; }
      if (!over) chunks.push(c);
    });
    req.on('end', () => end(over ? { tooLarge: true } : { buf: Buffer.concat(chunks, size) }));
    req.on('error', () => end({ error: true }));
    req.on('aborted', () => end({ error: true }));
  });
}
