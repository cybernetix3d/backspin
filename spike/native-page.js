'use strict';
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const autotest = params.get('autotest') === '1';
let taps = 0;

function setStatus(el, text, cls) {
  el.textContent = text;
  el.className = 'status' + (cls ? ' ' + cls : '');
}

const worker = new Worker('native-worker.js');
worker.onmessage = (ev) => {
  const m = ev.data;
  if (m.type === 'opened') {
    $('latency').textContent = m.info.latencyMs.toFixed(1) + ' ms';
    setStatus($('mode'), m.info.exclusive ? 'direct mode' : 'shared mode (slower)', m.info.exclusive ? 'ok' : 'bad');
    $('detail').textContent = JSON.stringify(m.info, null, 1);
    console.log('NATIVE opened ' + JSON.stringify(m.info));
  } else if (m.type === 'stats') {
    setStatus($('drops'), 'dropouts: ' + m.underruns, m.underruns ? 'bad' : 'ok');
    if (autotest && m.seconds >= 6) {
      console.log('NATIVE stats ' + JSON.stringify(m));
      console.log('NATIVE done');
    }
  } else if (m.type === 'error') {
    setStatus($('mode'), m.message, 'bad');
    console.log('NATIVE error ' + m.message);
    if (autotest) console.log('NATIVE done');
  }
};
worker.onerror = (e) => {
  console.log('NATIVE error worker: ' + e.message);
  if (autotest) console.log('NATIVE done');
};
worker.postMessage({ type: 'init', addon: params.get('addon') });

$('toneMaster').onclick = () => {
  const on = $('toneMaster').classList.toggle('on');
  worker.postMessage({ type: 'tone', which: 'master', on });
};
$('tonePhones').onclick = () => {
  const on = $('tonePhones').classList.toggle('on');
  worker.postMessage({ type: 'tone', which: 'phones', on });
};

navigator.requestMIDIAccess({ sysex: false }).then(
  (access) => {
    const attach = () => {
      let found = false;
      for (const input of access.inputs.values()) {
        if (/flx4/i.test(input.name || '')) found = true;
        input.onmidimessage = (ev) => {
          const d = ev.data;
          if (d && d.length > 2 && (d[0] & 0xf0) === 0x90 && d[2] > 0) {
            worker.postMessage({ type: 'click' });
            taps += 1;
            $('taps').textContent = 'taps: ' + taps;
          }
        };
      }
      setStatus($('midi'), found ? 'controller connected' : 'controller not found', found ? 'ok' : 'bad');
    };
    attach();
    access.onstatechange = attach;
  },
  (err) => setStatus($('midi'), 'MIDI unavailable: ' + err, 'bad'),
);
