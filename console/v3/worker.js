/* Live DJ v3 analysis worker: song analysis off the main thread (never on the audio thread). */
importScripts('core.js');
self.onmessage = e => {
  const { id, mono, sr } = e.data;
  try { const r = LDJ.analyse(mono, sr); self.postMessage({ id, r }, [r.overview.buffer, r.overviewLow.buffer, r.zoom.buffer]); }
  catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
