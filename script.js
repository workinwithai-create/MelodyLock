// MelodyLock — Elevated with full OfflineAudioContext WAV + MIDI export
// Samples pinned to Meta Open Sound @514c926efecdb3c7812bf00eedf8e5c8d61dd681 (CC0 piano)
const SAMPLE_SHA = '514c926efecdb3c7812bf00eedf8e5c8d61dd681';
const BASE = `https://raw.githubusercontent.com/facebookincubator/Meta-open-sound/${SAMPLE_SHA}/systems/instruments/meta-piano/ogg/`;
const SAMPLES = {
  C3: 'INSPiano_Vel03_C3_01.ogg',
  E3: 'INSPiano_Vel03_E3_01.ogg',
  G3: 'INSPiano_Vel03_G3_01.ogg',
  C4: 'INSPiano_Vel03_C4_01.ogg',
  E4: 'INSPiano_Vel03_E4_01.ogg',
  G4: 'INSPiano_Vel03_G4_01.ogg',
  A3: 'INSPiano_Vel03_A3_01.ogg',
  B3: 'INSPiano_Vel03_B3_01.ogg'
};
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const SAMPLE_RATE = 48000;
let ctx, master, compressor, timerId, nextStepTime = 0, step = 0, activeSources = [];
let buffers = {};
let rawBuffers = {};
let state = { bpm: 92, key: 'C', chords: 'Am F C G', recipe: 'arpeggio', bars: 4, playing: false };
const noteMap = { C:0, 'C#':1, D:2, 'D#':3, E:4, F:5, 'F#':6, G:7, 'G#':8, A:9, 'A#':10, B:11 };

function parseChord(ch) {
  const rootName = ch.replace(/m|maj|dim|aug|\d/g,'').slice(0,2);
  const isMinor = ch.includes('m') && !ch.includes('maj');
  const root = noteMap[rootName] || 0;
  const third = isMinor ? 3 : 4;
  return [root + 48, root + 48 + third, root + 48 + 7];
}

function loadSamples() {
  const keys = Object.keys(SAMPLES);
  let loaded = 0;
  return Promise.all(keys.map(k => fetch(BASE + SAMPLES[k])
    .then(r => { if (!r.ok) throw new Error(k); return r.arrayBuffer(); })
    .then(ab => { rawBuffers[k] = ab; return ctx ? ctx.decodeAudioData(ab.slice(0)) : new AudioContext().decodeAudioData(ab.slice(0)); })
    .then(buf => { buffers[k] = buf; loaded++; document.getElementById('progress').textContent = `Loading samples... ${loaded}/${keys.length}`; })
    .catch(e => { document.getElementById('progress').textContent = `Missing: ${k}`; throw e; })
  ));
}

function getSampleForNote(midi) {
  const map = { 48: 'C3', 52: 'E3', 55: 'G3', 57: 'A3', 59: 'B3', 60: 'C4', 64: 'E4', 67: 'G4' };
  let best = 'C4', bestDiff = 99;
  for (const [m, name] of Object.entries(map)) {
    const d = Math.abs(midi - parseInt(m));
    if (d < bestDiff && d <= 4) { bestDiff = d; best = name; }
  }
  return { name: best, shift: midi - parseInt(Object.keys(map).find(m => map[m]===best) || 60) };
}

function playNote(midi, time, duration, velocity = 0.7, audioCtx = ctx, dest = master) {
  if (!audioCtx || !buffers) return;
  const { name, shift } = getSampleForNote(midi);
  const buf = buffers[name];
  if (!buf) return;
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, shift / 12);
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(velocity, time + 0.01);
  gain.gain.setValueAtTime(velocity, time + Math.max(0, duration - 0.02));
  gain.gain.linearRampToValueAtTime(0, time + duration);
  src.connect(gain);
  gain.connect(dest);
  src.start(time);
  src.stop(time + duration + 0.05);
  activeSources.push(src);
}

function scheduler() {
  while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(step, nextStepTime);
    const stepDur = 60 / state.bpm / 4;
    nextStepTime += stepDur;
    step = (step + 1) % (state.bars * 16);
  }
}

function scheduleStep(s, time, audioCtx = ctx, dest = master) {
  const chordIdx = Math.floor(s / 16) % 4;
  const chords = state.chords.split(/\s+/);
  const notes = parseChord(chords[chordIdx] || 'C');
  if (s % 16 === 0) {
    notes.forEach(n => playNote(n, time, 60 / state.bpm * 4 * 0.9, 0.5, audioCtx, dest));
  }
  if (state.recipe === 'arpeggio' && s % 4 === 0) {
    const m = notes[s % 3] + 12;
    playNote(m, time, 0.2, 0.8, audioCtx, dest);
  } else if (state.recipe === 'step' && s % 2 === 0) {
    const m = notes[0] + (s % 8);
    playNote(m, time, 0.15, 0.7, audioCtx, dest);
  } else if (state.recipe === 'hook' && [0,4,8,12].includes(s % 16)) {
    const m = notes[1] + 12;
    playNote(m, time, 0.3, 0.9, audioCtx, dest);
  }
}

function start() {
  if (!ctx) {
    ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    master = ctx.createGain();
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -1;
    master.connect(compressor);
    compressor.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  state.playing = true;
  nextStepTime = ctx.currentTime + 0.1;
  step = 0;
  timerId = setInterval(scheduler, LOOKAHEAD_MS);
  document.getElementById('status').textContent = 'Playing';
}

function stop() {
  state.playing = false;
  if (timerId) clearInterval(timerId);
  activeSources.forEach(s => { try { s.stop(); } catch(e){} });
  activeSources = [];
  document.getElementById('status').textContent = 'Stopped';
}

async function exportWav(withTail = false) {
  document.getElementById('status').textContent = 'Rendering WAV…';
  const bars = state.bars;
  const bpm = state.bpm;
  const totalSamples = Math.round(bars * 4 * 60 / bpm * SAMPLE_RATE);
  const offline = new OfflineAudioContext(2, totalSamples + SAMPLE_RATE * 2, SAMPLE_RATE);
  const oComp = offline.createDynamicsCompressor();
  oComp.threshold.value = -1;
  const oMaster = offline.createGain();
  oMaster.connect(oComp);
  oComp.connect(offline.destination);

  // Decode into offline
  const offBufs = {};
  for (const [k, ab] of Object.entries(rawBuffers)) {
    offBufs[k] = await offline.decodeAudioData(ab.slice(0));
  }
  const origBuffers = buffers;
  buffers = offBufs;

  let t = 0;
  for (let s = 0; s < bars * 16; s++) {
    scheduleStep(s, t, offline, oMaster);
    t += 60 / bpm / 4;
  }
  const rendered = await offline.startRendering();
  buffers = origBuffers;

  if (!withTail) {
    for (let c = 0; c < 2; c++) {
      const ch = rendered.getChannelData(c);
      const tail = ch.subarray(totalSamples);
      for (let i = 0; i < Math.min(tail.length, totalSamples); i++) ch[i] += tail[i] * 0.5;
    }
  }
  let peak = 0;
  const len = withTail ? rendered.length : totalSamples;
  for (let c = 0; c < 2; c++) {
    const data = rendered.getChannelData(c);
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(data[i]));
  }
  const scale = peak > 0.891 ? 0.891 / peak : 1;
  for (let c = 0; c < 2; c++) {
    const data = rendered.getChannelData(c);
    for (let i = 0; i < len; i++) data[i] *= scale;
  }
  const wav = audioBufferToWav(rendered, len);
  const blob = new Blob([wav], { type: 'audio/wav' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `MelodyLock-hook-${bpm}bpm-${state.key}${withTail ? '-withtail' : ''}.wav`;
  a.click();
  document.getElementById('status').textContent = `Exported ${len} samples. First transient at 0. Peak ≤ −1 dBFS.`;
}

function audioBufferToWav(buffer, length) {
  const numChannels = 2;
  const bytesPerSample = 3;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const view = new DataView(new ArrayBuffer(44 + dataSize));
  const writeString = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 24, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = Math.max(-1, Math.min(1, buffer.getChannelData(c)[i]));
      const int = Math.floor(s * 0x7FFFFF);
      view.setUint8(offset, int & 0xFF);
      view.setUint8(offset + 1, (int >> 8) & 0xFF);
      view.setUint8(offset + 2, (int >> 16) & 0xFF);
      offset += 3;
    }
  }
  return view.buffer;
}

function exportMidi() {
  const bpm = state.bpm;
  const ticksPerBeat = 480;
  const stepTicks = ticksPerBeat / 4;
  const usPerBeat = Math.round(60000000 / bpm);
  const tracks = [];
  const meta = [0x00, 0xFF, 0x51, 0x03, (usPerBeat >> 16) & 0xFF, (usPerBeat >> 8) & 0xFF, usPerBeat & 0xFF, 0x00, 0xFF, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08, 0x00, 0xFF, 0x2F, 0x00];
  tracks.push(meta);
  const events = [];
  for (let s = 0; s < state.bars * 16; s++) {
    const chordIdx = Math.floor(s / 16) % 4;
    const chords = state.chords.split(/\s+/);
    const notes = parseChord(chords[chordIdx] || 'C');
    const tick = s * stepTicks;
    if (s % 16 === 0) {
      notes.forEach(n => {
        events.push({ tick, type: 'on', note: n, vel: 80 });
        events.push({ tick: tick + Math.round(stepTicks * 14), type: 'off', note: n, vel: 0 });
      });
    }
    if (state.recipe === 'arpeggio' && s % 4 === 0) {
      const m = notes[s % 3] + 12;
      events.push({ tick, type: 'on', note: m, vel: 100 });
      events.push({ tick: tick + Math.round(stepTicks * 0.8), type: 'off', note: m, vel: 0 });
    }
  }
  events.sort((a, b) => a.tick - b.tick || (a.type === 'off' ? 1 : -1));
  const track = [];
  let last = 0;
  events.forEach(ev => {
    const d = Math.max(0, ev.tick - last);
    track.push(...varLen(d));
    track.push(ev.type === 'on' ? 0x90 : 0x80, ev.note & 0x7F, ev.vel & 0x7F);
    last = ev.tick;
  });
  track.push(0x00, 0xFF, 0x2F, 0x00);
  tracks.push(track);
  let file = [0x4D, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x01, 0x00, 0x02, 0x01, 0xE0];
  tracks.forEach(t => {
    file.push(0x4D, 0x54, 0x72, 0x6B, (t.length >> 24) & 0xFF, (t.length >> 16) & 0xFF, (t.length >> 8) & 0xFF, t.length & 0xFF);
    file = file.concat(t);
  });
  const blob = new Blob([new Uint8Array(file)], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `MelodyLock-hook-${bpm}bpm-${state.key}.mid`;
  a.click();
}

function varLen(value) {
  const bytes = [];
  let v = value;
  bytes.unshift(v & 0x7F);
  while (v >>= 7) bytes.unshift((v & 0x7F) | 0x80);
  return bytes;
}

document.getElementById('play').onclick = () => { if (!ctx) loadSamples().then(start).catch(console.error); else start(); };
document.getElementById('stop').onclick = stop;
document.getElementById('bpm').onchange = e => { state.bpm = parseInt(e.target.value); localStorage.setItem('melodylock', JSON.stringify(state)); };
document.getElementById('chords').onchange = e => { state.chords = e.target.value; localStorage.setItem('melodylock', JSON.stringify(state)); };
document.getElementById('recipe').onchange = e => { state.recipe = e.target.value; };
document.getElementById('exportWav').onclick = () => exportWav(false);
document.getElementById('exportMid').onclick = exportMidi;
window.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

const saved = localStorage.getItem('melodylock');
if (saved) Object.assign(state, JSON.parse(saved));
document.getElementById('bpm').value = state.bpm;
document.getElementById('chords').value = state.chords;

document.body.addEventListener('click', () => { if (!ctx) loadSamples().then(() => document.getElementById('progress').textContent = 'Ready'); }, {once:true});
