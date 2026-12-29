// shrink-worker.js: turns raw sound into MP3 on a background thread, so the screen never freezes.
// shrink.js loads the LAME encoder (vendor/lamejs.js) in front of this code.
self.onmessage = ({ data: { id, ch, kbps, left, right } }) => {
  try {
    const e = new lamejs.Mp3Encoder(ch, 44100, kbps), out = [], N = 1152 * 20;
    for (let i = 0; i < left.length; i += N) { const l = left.subarray(i, i + N), b = ch === 2 ? e.encodeBuffer(l, right.subarray(i, i + N)) : e.encodeBuffer(l); if (b.length) out.push(new Uint8Array(b)); }
    const end = e.flush(); if (end.length) out.push(new Uint8Array(end)); self.postMessage({ id, parts: out });
  } catch (x) { self.postMessage({ id, error: String(x) }); }
};
