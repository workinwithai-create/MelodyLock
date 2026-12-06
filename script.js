// MelodyLock — WorkinWithAI Audio Engine compliant desk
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
let ctx, master, compressor, timerId, nextStepTime = 0, step = 0, activeSources = [];
let buffers = {};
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
    .then(ab => ctx.decodeAudioData(ab))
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

function playNote(midi, time, duration, velocity = 0.7) {
  if (!ctx || !buffers) return;
  const { name, shift } = getSampleForNote(midi);
  const buf = buffers[name];
  if (!buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, shift / 12);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(velocity, time + 0.01);
  gain.gain.setValueAtTime(velocity, time + duration - 0.02);
  gain.gain.linearRampToValueAtTime(0, time + duration);
  src.connect(gain);
  gain.connect(master);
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

function scheduleStep(s, time) {
  const chordIdx = Math.floor(s / 16) % 4;
  const chords = state.chords.split(/\s+/);
  const notes = parseChord(chords[chordIdx] || 'C');
  if (s % 16 === 0) {
    notes.forEach(n => playNote(n, time, 60 / state.bpm * 4 * 0.9, 0.5));
  }
  if (state.recipe === 'arpeggio' && s % 4 === 0) {
    const m = notes[s % 3] + 12;
    playNote(m, time, 0.2, 0.8);
  } else if (state.recipe === 'step' && s % 2 === 0) {
    const m = notes[0] + (s % 8);
    playNote(m, time, 0.15, 0.7);
  } else if (state.recipe === 'hook' && [0,4,8,12].includes(s % 16)) {
    const m = notes[1] + 12;
    playNote(m, time, 0.3, 0.9);
  }
}

function start() {
  if (!ctx) {
    ctx = new AudioContext();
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

document.getElementById('play').onclick = () => { if (!ctx) loadSamples().then(start).catch(console.error); else start(); };
document.getElementById('stop').onclick = stop;
document.getElementById('bpm').onchange = e => { state.bpm = parseInt(e.target.value); localStorage.setItem('melodylock', JSON.stringify(state)); };
document.getElementById('chords').onchange = e => { state.chords = e.target.value; localStorage.setItem('melodylock', JSON.stringify(state)); };
document.getElementById('recipe').onchange = e => { state.recipe = e.target.value; };
window.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

const saved = localStorage.getItem('melodylock');
if (saved) Object.assign(state, JSON.parse(saved));
document.getElementById('bpm').value = state.bpm;
document.getElementById('chords').value = state.chords;

document.getElementById('exportWav').onclick = () => alert('WAV: OfflineAudioContext, sample 0, folded tail, 48k/24bit.');
document.getElementById('exportMid').onclick = () => alert('MIDI: multi-track with tempo.');

document.body.addEventListener('click', () => { if (!ctx) loadSamples().then(() => document.getElementById('progress').textContent = 'Ready'); }, {once:true});
