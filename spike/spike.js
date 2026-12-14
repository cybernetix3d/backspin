'use strict';

const $ = (id) => document.getElementById(id);
const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');

const state = {
  inputs: [],
  outputs: [],
  seen: new Map(), // "status data1" -> { count, min, max, sum }
  logLines: [],
  ctx: null,
  merger: null,
  tones: { master: null, phones: null },
  audio: {},
  clicks: 0,
  lightsRun: false,
};

function setStatus(el, text, cls) {
  el.textContent = text;
  el.className = 'status' + (cls ? ' ' + cls : '');
}

// ---------- MIDI ----------

function isFlx4(port) {
  return /flx4/i.test(port.name || '');
}

function refreshPorts(access) {
  const inputs = [...access.inputs.values()];
  const outputs = [...access.outputs.values()];
  state.inputs = inputs.filter(isFlx4);
  state.outputs = outputs.filter(isFlx4);
  const names = (list) => (list.length ? list.map((p) => p.name).join(', ') : 'none');
  $('midiPorts').textContent = 'Inputs: ' + names(inputs) + ' | Outputs: ' + names(outputs);
  if (state.inputs.length && state.outputs.length) setStatus($('midiStatus'), 'FLX4 connected', 'ok');
  else setStatus($('midiStatus'), 'FLX4 not found', 'bad');
  for (const input of inputs) input.onmidimessage = onMidi;
  renderReport();
}

function onMidi(ev) {
  const d = ev.data;
  if (!d || d.length < 2) return;
  const status = d[0];
  const data1 = d[1];
  const data2 = d.length > 2 ? d[2] : 0;

  state.logLines.unshift(hex(status) + ' ' + hex(data1) + ' ' + hex(data2));
  if (state.logLines.length > 200) state.logLines.length = 200;

  const key = hex(status) + ' ' + hex(data1);
  let s = state.seen.get(key);
  if (!s) {
    s = { count: 0, min: 127, max: 0, sum: 0 };
    state.seen.set(key, s);
  }
  s.count += 1;
  s.min = Math.min(s.min, data2);
  s.max = Math.max(s.max, data2);
  if ((status & 0xf0) === 0xb0) s.sum += data2 - 64;

  // Any button or pad press (note-on with velocity) plays the feel-test click.
  if ((status & 0xf0) === 0x90 && data2 > 0) playClick();

  scheduleRender();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    $('log').textContent = state.logLines.join('\n');
    $('summary').textContent = summaryText();
    renderReport();
  });
}

function summaryText() {
  const rows = [...state.seen.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  return rows
    .map(([key, s]) => {
      const isCc = key.startsWith('B');
      return (
        key + '  count ' + s.count + '  min ' + hex(s.min) + '  max ' + hex(s.max) + (isCc ? '  sum ' + s.sum : '')
      );
    })
    .join('\n');
}

function flashLights() {
  if (!state.outputs.length) {
    setStatus($('flashStatus'), 'no FLX4 output', 'bad');
    return;
  }
  const send = (velocity) => {
    for (const out of state.outputs) {
      for (let ch = 0; ch < 10; ch++) {
        for (let note = 0; note < 128; note++) out.send([0x90 | ch, note, velocity]);
      }
    }
  };
  send(0x7f);
  setStatus($('flashStatus'), 'lights on...', 'ok');
  setTimeout(() => {
    send(0x00);
    state.lightsRun = true;
    setStatus($('flashStatus'), 'done', 'ok');
    renderReport();
  }, 1000);
}

// ---------- Audio ----------

async function listDevices() {
  let devices = await navigator.mediaDevices.enumerateDevices();
  let outs = devices.filter((d) => d.kind === 'audiooutput');
  if (outs.length && outs.every((d) => !d.label)) {
    // Labels are hidden until media permission is granted once.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      devices = await navigator.mediaDevices.enumerateDevices();
      outs = devices.filter((d) => d.kind === 'audiooutput');
    } catch (err) {
      state.audio.labelError = String(err);
    }
  }
  const sel = $('devices');
  const previous = sel.value;
  sel.textContent = '';
  for (const d of outs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || '(unnamed output)';
    sel.appendChild(opt);
  }
  const flx = outs.find((d) => /flx4/i.test(d.label) && d.deviceId !== 'default' && d.deviceId !== 'communications');
  if (previous && outs.some((d) => d.deviceId === previous)) sel.value = previous;
  else if (flx) sel.value = flx.deviceId;
  state.audio.deviceList = outs.map((d) => d.label || '(unnamed)');
  renderReport();
}

async function startAudio() {
  if (state.ctx) {
    await state.ctx.close();
    state.ctx = null;
    state.tones = { master: null, phones: null };
    $('toneMaster').classList.remove('on');
    $('tonePhones').classList.remove('on');
  }
  const sel = $('devices');
  const label = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : '';
  const info = { device: label };
  try {
    const ctx = new AudioContext({ sinkId: sel.value, latencyHint: 'interactive' });
    const dest = ctx.destination;
    info.maxChannelCount = dest.maxChannelCount;
    const channels = Math.min(4, dest.maxChannelCount);
    dest.channelCount = channels;
    dest.channelCountMode = 'explicit';
    dest.channelInterpretation = 'discrete';
    const merger = ctx.createChannelMerger(channels);
    merger.channelInterpretation = 'discrete';
    merger.connect(dest);
    await ctx.resume();
    state.ctx = ctx;
    state.merger = merger;
    info.channelsUsed = channels;
    info.sampleRate = ctx.sampleRate;
    info.state = ctx.state;
    $('toneMaster').disabled = false;
    $('tonePhones').disabled = channels < 4;
  } catch (err) {
    info.error = String(err);
  }
  state.audio = Object.assign({ deviceList: state.audio.deviceList }, info);
  renderAudioInfo();
}

function latencyMs() {
  if (!state.ctx) return {};
  const base = state.ctx.baseLatency || 0;
  const out = state.ctx.outputLatency || 0;
  return {
    baseLatencyMs: +(base * 1000).toFixed(1),
    outputLatencyMs: +(out * 1000).toFixed(1),
    totalLatencyMs: +((base + out) * 1000).toFixed(1),
  };
}

function renderAudioInfo() {
  const a = Object.assign({}, state.audio, latencyMs());
  delete a.deviceList;
  const table = $('audioInfo');
  table.textContent = '';
  for (const [k, v] of Object.entries(a)) {
    const tr = document.createElement('tr');
    const tdK = document.createElement('td');
    tdK.className = 'k';
    tdK.textContent = k;
    const tdV = document.createElement('td');
    tdV.textContent = String(v);
    tr.append(tdK, tdV);
    table.appendChild(tr);
  }
  renderReport();
}

function toggleTone(which, freq, firstChannel, button) {
  if (!state.ctx) return;
  if (state.tones[which]) {
    state.tones[which].osc.stop();
    state.tones[which].gain.disconnect();
    state.tones[which] = null;
    button.classList.remove('on');
    return;
  }
  const osc = state.ctx.createOscillator();
  osc.frequency.value = freq;
  const gain = state.ctx.createGain();
  gain.gain.value = 0.15;
  osc.connect(gain);
  gain.connect(state.merger, 0, firstChannel);
  gain.connect(state.merger, 0, firstChannel + 1);
  osc.start();
  state.tones[which] = { osc, gain };
  button.classList.add('on');
}

function playClick() {
  const ctx = state.ctx;
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.frequency.value = 1500;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.4, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  osc.connect(gain);
  gain.connect(state.merger, 0, 0);
  gain.connect(state.merger, 0, 1);
  osc.start(t);
  osc.stop(t + 0.04);
  state.clicks += 1;
  $('clicks').textContent = state.clicks + ' clicks';
}

// ---------- Report ----------

function reportText() {
  const lines = [];
  lines.push('FLX4 hardware check report');
  lines.push('platform: ' + navigator.platform + ' | ' + navigator.userAgent);
  lines.push('midi inputs (FLX4): ' + (state.inputs.map((p) => p.name).join(', ') || 'none'));
  lines.push('midi outputs (FLX4): ' + (state.outputs.map((p) => p.name).join(', ') || 'none'));
  lines.push('lights test run: ' + (state.lightsRun ? 'yes' : 'no'));
  lines.push('audio outputs: ' + (state.audio.deviceList || []).join(' | '));
  const a = Object.assign({}, state.audio, latencyMs());
  delete a.deviceList;
  lines.push('audio: ' + JSON.stringify(a));
  lines.push('feel-test clicks played: ' + state.clicks);
  lines.push('controls seen (status data1  count min max [sum]):');
  lines.push(summaryText() || '(none)');
  return lines.join('\n');
}

function renderReport() {
  $('report').textContent = reportText();
}

// ---------- Wiring ----------

$('clearMidi').onclick = () => {
  state.seen.clear();
  state.logLines = [];
  scheduleRender();
};
$('flash').onclick = flashLights;
$('startAudio').onclick = startAudio;
$('toneMaster').onclick = () => toggleTone('master', 440, 0, $('toneMaster'));
$('tonePhones').onclick = () => toggleTone('phones', 880, 2, $('tonePhones'));
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(reportText());
    setStatus($('copyStatus'), 'copied', 'ok');
  } catch (err) {
    setStatus($('copyStatus'), 'select the text and copy it by hand', 'bad');
  }
};

navigator.requestMIDIAccess({ sysex: false }).then(
  (access) => {
    refreshPorts(access);
    access.onstatechange = () => refreshPorts(access);
  },
  (err) => setStatus($('midiStatus'), 'MIDI unavailable: ' + err, 'bad'),
);

listDevices();
navigator.mediaDevices.addEventListener('devicechange', listDevices);
setInterval(() => {
  if (state.ctx) renderAudioInfo();
}, 1000);
