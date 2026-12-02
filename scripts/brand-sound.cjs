// Renders the splash sound ("Envolée": a rising breath while the dots arrive, then a warm chord
// with a bell when the light sweeps the logo) to android/app/src/main/res/raw/splash_sound.ogg.
//   node_modules/.bin/electron scripts/brand-sound.cjs   (needs ffmpeg for the Ogg Vorbis encode)
// Times are seconds from the moment the splash appears, matching the animation in index.html.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const RATE = 44100, LENGTH = 3.4;

const synth = `(async () => {
  const ctx = new OfflineAudioContext(2, ${RATE} * ${LENGTH}, ${RATE});
  const comp = ctx.createDynamicsCompressor();
  const master = ctx.createGain(); master.gain.value = 0.6;
  master.connect(comp); comp.connect(ctx.destination);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  function tone(t, f, { type = 'sine', a = .003, d = .3, g = .15, f2 = null, dest = master } = {}) {
    const o = ctx.createOscillator(), v = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + a); v.gain.exponentialRampToValueAtTime(.0001, t + a + d);
    o.connect(v); v.connect(dest); o.start(t); o.stop(t + a + d + .05);
  }
  function bell(t, f, g = .12, d = 1.4) { tone(t, f, { g, d }); tone(t, f * 2.01, { g: g * .35, d: d * .6 }); tone(t, f * 3.02, { g: g * .15, d: d * .4 }); }
  function noise(t, dur, { g = .2, f1 = 300, f2 = 3000, q = 1.2 } = {}) {
    const n = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = b.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = rnd();
    n.buffer = b; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f1, t); bp.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const v = ctx.createGain(); v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + dur * .7); v.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp); bp.connect(v); v.connect(master); n.start(t); n.stop(t + dur);
  }
  function pad(t, fs, { g = .06, a = .12, d = 1.8 } = {}) {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.connect(master);
    fs.forEach((f) => { tone(t, f, { g, a, d, dest: lp }); tone(t, f * 1.003, { type: 'triangle', g: g * .5, a, d, dest: lp }); });
  }
  noise(.1, 1, { g: .18 });
  tone(.1, 110, { g: .08, a: .8, d: .6, f2: 220 });
  pad(1.05, [196, 293.66, 392, 493.88, 587.33], { g: .06, a: .08, d: 2.2 });
  bell(1.08, 1174.66, .05, 1.8);
  const buf = await ctx.startRendering();
  // 16-bit PCM WAV, short fade at the very end
  const ch = [buf.getChannelData(0), buf.getChannelData(1)], n = buf.length, out = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, 2, true); out.setUint32(24, ${RATE}, true); out.setUint32(28, ${RATE} * 4, true); out.setUint16(32, 4, true);
  out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
  const fade = ${RATE} * .15;
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) {
    const env = i > n - fade ? (n - i) / fade : 1;
    out.setInt16(44 + i * 4 + c * 2, Math.max(-1, Math.min(1, ch[c][i] * env)) * 32767, true);
  }
  let s = ''; const bytes = new Uint8Array(out.buffer);
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  return btoa(s);
})()`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<body></body>');
  const wav = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cyber-sound-')), 'splash.wav');
  fs.writeFileSync(wav, Buffer.from(await win.webContents.executeJavaScript(synth), 'base64'));
  const dest = path.join(root, 'android/app/src/main/res/raw/splash_sound.ogg');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libvorbis', '-q:a', '4', dest]);
  console.log('wrote', path.relative(root, dest), fs.statSync(dest).size, 'bytes');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
