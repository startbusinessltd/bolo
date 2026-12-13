// TEST ONLY. Loaded by adapter.js only when BOLO_TEST_VISION=stub and NODE_ENV is not "production". It stands in for a vision model so the
// whole pipeline (checks, usage, answer, screens) can be tested. It answers with fixed objects ONLY for the fixed test image below (a tiny
// JPEG header that carries a marker text); any other photo gets an empty list, so it never "sees" anything by itself.
// A photo that carries the failure marker makes it fail, to test the refund.
export const TEST_MARKER = 'BOLO-TEST-IMAGE-v1';
export const FAIL_MARKER = 'BOLO-TEST-FAIL-v1';

/** The fixed test image: SOI, a comment with the marker, a frame header (64 x 48), end of image. Not a decodable picture; the server only reads its headers. */
export function testImage(marker = TEST_MARKER, { width = 64, height = 48 } = {}) {
  const text = Buffer.from(marker, 'ascii');
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), text]); com.writeUInt16BE(text.length + 2, 2);
  const sof = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]); sof.writeUInt16BE(height, 5); sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), com, sof, Buffer.from([0xff, 0xd9])]);
}

const OBJECTS = [
  { name: 'cup', meanings: { hi: 'कप' }, box: [520, 120, 880, 420], confidence: 0.93, parts: ['handle', 'rim'], example: 'I drink tea from this cup.' },
  { name: 'book', meanings: { hi: 'किताब' }, box: [300, 520, 760, 900], confidence: 0.88 },
  { name: 'pen', meanings: { hi: 'कलम' }, box: [100, 80, 260, 480], confidence: 0.74 },
];

export default {
  name: 'stub',
  async analyze(buffer) {
    if (buffer.includes(Buffer.from(FAIL_MARKER, 'ascii'))) return { ok: false, objects: [], detail: 'stub_fail' };
    if (buffer.includes(Buffer.from(TEST_MARKER, 'ascii'))) return { ok: true, safety: 'ok', objects: OBJECTS.map((o) => ({ ...o })), scene: 'a table with a few things on it' };
    return { ok: true, safety: 'ok', objects: [] };
  },
  async ask(buffer, { object }) {
    if (buffer.includes(Buffer.from(FAIL_MARKER, 'ascii'))) return { ok: false };
    return { ok: true, reply: `This is a ${object}. You can use it every day.`, explainLine: 'यह रोज़ काम आता है।', say: `This is my ${object}.`, suggestions: ['What is it used for?'] };
  },
};
