'use strict';
(async () => {
  try {
    const hintRaw = new URLSearchParams(location.search).get('hint') || 'interactive';
    const hint = isNaN(Number(hintRaw)) ? hintRaw : Number(hintRaw);
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    const flx = devices.find(
      (d) => /flx4/i.test(d.label) && d.deviceId !== 'default' && d.deviceId !== 'communications',
    );
    if (!flx) {
      console.log('PROBE no FLX4 output found among: ' + devices.map((d) => d.label).join(' | '));
      console.log('PROBE done');
      return;
    }
    const ctx = new AudioContext({ sinkId: flx.deviceId, latencyHint: hint });
    const dest = ctx.destination;
    const max = dest.maxChannelCount;
    const channels = Math.min(4, max);
    dest.channelCount = channels;
    dest.channelCountMode = 'explicit';
    dest.channelInterpretation = 'discrete';
    // Silent signal so the stream really runs without making a sound.
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain).connect(dest);
    osc.start();
    await ctx.resume();
    await new Promise((r) => setTimeout(r, 3000));
    const t0 = ctx.currentTime;
    await new Promise((r) => setTimeout(r, 1000));
    const ran = ctx.currentTime - t0;
    console.log(
      'PROBE ' +
        JSON.stringify({
          hint,
          state: ctx.state,
          maxChannelCount: max,
          channels,
          sampleRate: ctx.sampleRate,
          baseMs: +(ctx.baseLatency * 1000).toFixed(2),
          outputMs: +(ctx.outputLatency * 1000).toFixed(2),
          totalMs: +((ctx.baseLatency + ctx.outputLatency) * 1000).toFixed(2),
          clockAdvancedSec: +ran.toFixed(3),
        }),
    );
  } catch (err) {
    console.log('PROBE error ' + err);
  }
  console.log('PROBE done');
})();
