'use strict';
// Engine-thread stand-in: renders audio in small blocks and feeds the native output.
/* global require */
const BLOCK = 128;
const CH = 4;
const RING_FRAMES = 288;

let native = null;
let info = null;
const buf = new Float32Array(BLOCK * CH);
const state = { master: false, phones: false, clickLeft: 0, phaseM: 0, phaseP: 0, clickPhase: 0 };
let started = 0;
let lastStats = 0;

function render() {
  const sr = info.sampleRate;
  const stepM = (2 * Math.PI * 440) / sr;
  const stepP = (2 * Math.PI * 880) / sr;
  const stepC = (2 * Math.PI * 1500) / sr;
  const clickLen = Math.floor(sr * 0.03);
  for (let i = 0; i < BLOCK; i++) {
    let m = 0;
    let p = 0;
    if (state.master) {
      m += Math.sin(state.phaseM) * 0.15;
      state.phaseM += stepM;
    }
    if (state.phones) {
      p += Math.sin(state.phaseP) * 0.15;
      state.phaseP += stepP;
    }
    if (state.clickLeft > 0) {
      const env = state.clickLeft / clickLen;
      const c = Math.sin(state.clickPhase) * 0.4 * env * env;
      state.clickPhase += stepC;
      state.clickLeft -= 1;
      m += c;
      p += c;
    }
    const o = i * CH;
    buf[o] = m;
    buf[o + 1] = m;
    buf[o + 2] = p;
    buf[o + 3] = p;
  }
}

// Yield to the worker's message queue between blocks so commands get through.
const chan = new MessageChannel();
chan.port1.onmessage = tick;
function next() {
  chan.port2.postMessage(0);
}

function tick() {
  const free = native.waitForSpace(BLOCK, 20);
  if (free === -2) {
    postMessage({ type: 'error', message: 'audio device lost' });
    return;
  }
  if (free >= BLOCK) {
    render();
    native.write(buf);
  }
  const now = Date.now();
  if (now - lastStats > 1000) {
    lastStats = now;
    const s = native.stats();
    postMessage({ type: 'stats', underruns: s.underruns, fillFrames: s.fillFrames, seconds: (now - started) / 1000 });
  }
  next();
}

onmessage = (ev) => {
  const m = ev.data;
  if (m.type === 'init') {
    try {
      native = require(m.addon);
      info = native.openOutput({ nameContains: 'FLX4', sampleRate: 48000, ringFrames: RING_FRAMES });
      info.boosted = native.boostThread();
      started = Date.now();
      postMessage({ type: 'opened', info });
      next();
    } catch (err) {
      postMessage({ type: 'error', message: String(err && err.message ? err.message : err) });
    }
  } else if (m.type === 'tone') {
    state[m.which] = m.on;
  } else if (m.type === 'click') {
    state.clickLeft = Math.floor(info.sampleRate * 0.03);
    state.clickPhase = 0;
  }
};
