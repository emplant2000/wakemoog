import "./style.css";
import { AudioEngine } from "./audio-engine.js";

const engine = new AudioEngine();

const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const keyboardMap = {
  z: 48, s: 49, x: 50, d: 51, c: 52, v: 53, g: 54, b: 55,
  h: 56, n: 57, j: 58, m: 59, q: 60, "2": 61, w: 62, "3": 63,
  e: 64, r: 65, "5": 66, t: 67, "6": 68, y: 69, "7": 70, u: 71
};

function knob(name, label, value = 0.5, min = 0, max = 1, suffix = "") {
  return `<div class="control knob-control">
    <div class="knob" data-name="${name}" data-value="${value}" data-min="${min}" data-max="${max}" style="--angle:${-135 + (value - min) / (max - min) * 270}deg" role="slider" tabindex="0" aria-label="${label}">
      <span class="knob-mark"></span>
    </div>
    <label>${label}</label>
    <output data-output="${name}">${formatValue(value, suffix)}</output>
  </div>`;
}

function formatValue(value, suffix) {
  if (suffix === "Hz") return `${Number(value).toFixed(value < 1 ? 2 : 1)} Hz`;
  if (suffix === "BPM") return `${Math.round(value)} BPM`;
  if (suffix === "%") return `${Math.round(value)}%`;
  if (suffix === "dB") return `${Number(value).toFixed(1)} dB`;
  if (suffix === "oct") return `${value > 0 ? "+" : ""}${value}`;
  return Number(value).toFixed(2).replace(/\.00$/, "");
}

function section(title, className, content) {
  return `<section class="panel ${className}"><div class="panel-title">${title}</div>${content}</section>`;
}

document.querySelector("#app").innerHTML = `
  <main class="instrument">
    <header class="topbar">
      <div class="brand"><span class="brand-mark">W</span><div><strong>WAKEMOOG</strong><small>XY-16 MODULAR</small></div></div>
      <div class="transport">
        <div class="voice-mode" id="voiceMode" aria-label="Voice mode">
          <button data-voice-mode="mono" aria-pressed="false">MONO</button>
          <button data-voice-mode="poly" class="active" aria-pressed="true">POLY</button>
        </div>
        <button id="power" class="led-button power-button"><i></i>POWER OFF</button>
        <button id="initAudio" class="led-button"><i></i>INIT AUDIO</button>
        <button id="panic" class="panic-button" title="Stop all voices and reset Web Audio note state">⚠ PANIC</button>
        <span id="audioStatus" class="audio-status" role="status">DRIVER OFF</span>
        <button id="play" class="transport-button">▶ PLAY</button>
        <button id="stop" class="transport-button">■ STOP</button>
        <button id="reset" class="transport-button">↺ RESET</button>
      </div>
      <div class="master-meter"><span id="gateLed" class="led"></span><span id="envLed" class="led green"></span><div class="meter"><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
    </header>

    <div class="rack">
      ${section("VCO 1", "vco", `
        <div class="wave-buttons" data-wave="vco1">
          <button data-value="saw" class="active">SAW</button><button data-value="square">SQR</button><button data-value="triangle">TRI</button><button data-value="sine">SIN</button>
        </div>
        <div class="knob-row">${knob("vco1-coarse", "Coarse", 0, -24, 24, "")}${knob("vco1-fine", "Fine", 0, -100, 100, "")}${knob("vco1-level", "Level", 0.5, 0, 1, "")}${knob("vco1-pwm", "PWM", 0.5, 0.05, 0.95, "%")}</div>
        <select id="vco1-octave" class="octave"><option value="-2">-2 OCT</option><option value="-1">-1 OCT</option><option value="0" selected>0 OCT</option><option value="1">+1 OCT</option><option value="2">+2 OCT</option></select>
      `)}
      ${section("VCO 2 / HARD SYNC", "vco", `
        <div class="wave-buttons" data-wave="vco2">
          <button data-value="saw" class="active">SAW</button><button data-value="square">SQR</button><button data-value="triangle">TRI</button><button data-value="sine">SIN</button>
        </div>
        <div class="knob-row">${knob("vco2-coarse", "Coarse", 0, -24, 24, "")}${knob("vco2-fine", "Fine", 0, -100, 100, "")}${knob("vco2-level", "Level", 0.5, 0, 1, "")}${knob("fm", "Linear FM", 0, 0, 1, "")}</div>
        <select id="vco2-octave" class="octave"><option value="-2">-2 OCT</option><option value="-1">-1 OCT</option><option value="0" selected>0 OCT</option><option value="1">+1 OCT</option><option value="2">+2 OCT</option></select>
        <label class="toggle"><input id="sync" type="checkbox"> HARD SYNC</label>
      `)}
      ${section("NOISE / S&H", "noise", `
        <div class="segmented"><button data-noise="white">WHITE</button><button data-noise="pink" class="active">PINK</button></div>
        <div class="knob-row">${knob("noise-level", "Noise", 0.15, 0, 1, "")}${knob("sh-rate", "S&H Rate", 5, 0.05, 30, "Hz")}${knob("sh-lag", "Lag", 0.1, 0, 1, "")}</div>
        <label class="toggle"><input id="sh-trigger" type="checkbox"> CLOCK TRIG</label>
      `)}
      ${section("LFO", "lfo", `
        <div class="segmented lfo-waves"><button data-lfo="triangle" class="active">△</button><button data-lfo="square">□</button><button data-lfo="saw">⌁</button><button data-lfo="sine">∿</button><button data-lfo="random">RND</button></div>
        <div class="knob-row">${knob("lfo-rate", "Rate", 2, 0.05, 30, "Hz")}${knob("lfo-amount", "Depth", 100, 0, 1000, "")}</div>
        <select id="lfo-target" class="octave"><option value="pitch">PITCH</option><option value="cutoff">CUTOFF</option><option value="pwm">PWM</option><option value="resonance">RESONANCE</option></select>
      `)}

      ${section("ADSR / GATE", "env", `
        <div class="knob-row">${knob("attack", "Attack", 0.02, 0.001, 2, "")}${knob("decay", "Decay", 0.2, 0.001, 2, "")}${knob("sustain", "Sustain", 0.7, 0, 1, "")}${knob("release", "Release", 0.3, 0.001, 4, "")}</div>
        <div class="env-visual"><canvas id="envCanvas" width="260" height="70"></canvas></div>
        <div class="segmented"><button id="gateMode" class="active">GATE</button><button id="retrigMode">RETRIG</button></div>
      `)}

      ${section("CLOCK / DIVIDER", "clock", `
        ${knob("tempo", "Tempo", 120, 40, 240, "BPM")}
        <div class="dividers">${["/1","/2","/4","/8","/16"].map((d,i)=>`<label><input type="radio" name="divider" value="${i}" ${i===2?"checked":""}><span>${d}</span></label>`).join("")}</div>
      `)}

      ${section("XY STRUCTURE FILTER", "xy-panel", `
        <div class="xy-toolbar">
          <div class="segmented" id="structure"><button data-mode="serial" class="active">SERIAL</button><button data-mode="parallel">PARALLEL</button><button data-mode="xy">XY MORPH</button></div>
        </div>
        <div class="xy-layout">
          <div class="xy-pad" id="xyPad"><div class="xy-grid"></div><span class="xy-crosshair" id="xyCursor"></span><div class="xy-label x-a">A CUTOFF</div><div class="xy-label x-b">B CUTOFF</div></div>
          <div class="filter-controls">
            ${knob("cutoff-a", "Cutoff A", 800, 20, 12000, "Hz")}
            ${knob("cutoff-b", "Cutoff B", 2400, 20, 12000, "Hz")}
            ${knob("resonance", "Resonance", 0.25, 0, 1, "")}
            ${knob("drive", "Drive", 0.35, 0, 1, "")}
          </div>
        </div>
        <div class="core-modes"><label>CORE A<select id="modeA"><option>LP</option><option>HP</option><option>BP</option><option>Notch</option></select></label><label>CORE B<select id="modeB"><option>LP</option><option>HP</option><option>BP</option><option>Notch</option></select></label></div>
      `)}

      ${section("16-STEP SEQUENCER", "sequencer", `
        <div class="seq-toolbar">
          <select id="direction"><option value="forward">FORWARD</option><option value="reverse">REVERSE</option><option value="pendulum">PENDULUM</option><option value="random">RANDOM</option></select>
          <button id="clearSeq">CLEAR</button>
        </div>
        <div class="seq-grid" id="seqGrid"></div>
      `)}

      ${section("MIXER / SPRING", "mixer", `
        ${knob("channel1", "Channel 1", 0.8, 0, 1, "")}
        ${knob("channel2", "Channel 2", 0.2, 0, 1, "")}
        ${knob("send", "FX Send", 0.2, 0, 1, "")}
        ${knob("reverb-mix", "Spring Mix", 0.25, 0, 1, "")}
        ${knob("reverb-tone", "Spring Tone", 0.45, 0, 1, "")}
        ${knob("master", "Master", 0.7, 0, 1, "")}
        <div class="channel-buttons"><button id="mute1">MUTE 1</button><button id="solo1">SOLO 1</button><button id="mute2">MUTE 2</button><button id="solo2">SOLO 2</button></div>
      `)}
    </div>

    <footer class="keyboard" id="keyboard"></footer>
  </main>
`;

// Knob interaction: drag vertically, use wheel, and support keyboard.
document.querySelectorAll(".knob").forEach((knobEl) => {
  let startY = 0;
  let startValue = 0;
  const update = (value) => {
    const min = Number(knobEl.dataset.min);
    const max = Number(knobEl.dataset.max);
    value = Math.max(min, Math.min(max, value));
    knobEl.dataset.value = value;
    knobEl.style.setProperty("--angle", `${-135 + (value - min) / (max - min) * 270}deg`);
    const output = document.querySelector(`[data-output="${knobEl.dataset.name}"]`);
    const suffix = knobEl.dataset.name.includes("tempo") ? "BPM" : knobEl.dataset.name.includes("rate") ? "Hz" : knobEl.dataset.name.includes("cutoff") ? "Hz" : knobEl.dataset.name.includes("oct") ? "oct" : "";
    if (output) output.textContent = formatValue(value, suffix);
  };
  knobEl.addEventListener("pointerdown", (event) => {
    knobEl.setPointerCapture(event.pointerId);
    startY = event.clientY;
    startValue = Number(knobEl.dataset.value);
  });
  knobEl.addEventListener("pointermove", (event) => {
    if (!knobEl.hasPointerCapture(event.pointerId)) return;
    const min = Number(knobEl.dataset.min);
    const max = Number(knobEl.dataset.max);
    update(startValue + (startY - event.clientY) / 180 * (max - min));
  });
  knobEl.addEventListener("pointerup", () => applyControl(knobEl));
  knobEl.addEventListener("wheel", (event) => {
    event.preventEvent?.();
    event.preventDefault();
    const min = Number(knobEl.dataset.min);
    const max = Number(knobEl.dataset.max);
    update(Number(knobEl.dataset.value) + (event.deltaY < 0 ? 1 : -1) * (max - min) / 100);
    applyControl(knobEl);
  }, { passive: false });
  knobEl.addEventListener("keydown", (event) => {
    if (!["ArrowUp","ArrowRight","ArrowDown","ArrowLeft"].includes(event.key)) return;
    event.preventDefault();
    const min = Number(knobEl.dataset.min);
    const max = Number(knobEl.dataset.max);
    const step = (max - min) / 100;
    update(Number(knobEl.dataset.value) + (["ArrowUp","ArrowRight"].includes(event.key) ? step : -step));
    applyControl(knobEl);
  });
});

const state = {
  structure: "serial", cutoffA: 800, cutoffB: 2400, resonance: 0.25,
  x: 0.5, y: 0.5, drive: 0.35, tempo: 120, modeA: "LP", modeB: "LP"
};

function applyControl(el) {
  if (!engine.started) return;
  const name = el.dataset.name;
  const value = Number(el.dataset.value);
  if (name === "vco1-coarse") engine.setVCO1({ coarse: value });
  if (name === "vco1-fine") engine.setVCO1({ fine: value });
  if (name === "vco1-level") engine.setVCO1({ level: value });
  if (name === "vco1-pwm") engine.setPWM(value);
  if (name === "vco2-coarse") engine.setVCO2({ coarse: value });
  if (name === "vco2-fine") engine.setVCO2({ fine: value });
  if (name === "vco2-level") engine.setVCO2({ level: value });
  if (name === "fm") engine.voices.forEach((voice) => { voice.syncConnection.gain.value = value; });
  if (name === "noise-level") engine.setNoiseLevel(value);
  if (name === "sh-rate") engine.startSampleHold(value, Number(document.querySelector('[data-name="sh-lag"]').dataset.value), false);
  if (name === "sh-lag") engine.startSampleHold(Number(document.querySelector('[data-name="sh-rate"]').dataset.value), value, false);
  if (name === "lfo-rate") engine.setLFO({ rate: value });
  if (name === "lfo-amount") engine.setLFO({ amount: value });
  if (name === "attack") engine.setEnvelope({ attack: value });
  if (name === "decay") engine.setEnvelope({ decay: value });
  if (name === "sustain") engine.setEnvelope({ sustain: value });
  if (name === "release") engine.setEnvelope({ release: value });
  if (name === "tempo") { state.tempo = value; if (engine.sequencer.running) engine.startSequencer(value); }
  if (name === "cutoff-a") { state.cutoffA = value; updateXY(); }
  if (name === "cutoff-b") { state.cutoffB = value; updateXY(); }
  if (name === "resonance") { state.resonance = value; updateXY(); }
  if (name === "drive") { state.drive = value; engine.setDrive(value); }
  if (name === "channel1") engine.setMixer({ c1: value });
  if (name === "channel2") engine.setMixer({ c2: value });
  if (name === "send") engine.setMixer({ send: value });
  if (name === "reverb-mix") engine.setReverb({ mix: value });
  if (name === "reverb-tone") engine.setReverb({ tone: value });
  if (name === "master") engine.setMaster(value);
}

async function ensureStarted() {
  await engine.start();
  applyAllControls();
  document.querySelector("#initAudio").classList.add("on");
  document.querySelector("#audioStatus").textContent = "DRIVER READY";
  document.querySelector("#audioStatus").classList.add("ready");
  document.querySelector("#audioStatus").classList.remove("error");
  updatePowerButton();
  drawEnvelope();
}

function updatePowerButton() {
  const button = document.querySelector("#power");
  const powered = engine.powered;
  button.classList.toggle("on", powered);
  button.setAttribute("aria-pressed", String(powered));
  button.innerHTML = `<i></i>POWER ${powered ? "ON" : "OFF"}`;
  document.querySelector("#audioStatus").textContent = engine.started
    ? powered ? "DRIVER READY" : "DRIVER SUSPENDED"
    : "DRIVER OFF";
  document.querySelector("#audioStatus").classList.toggle("ready", engine.started);
  document.querySelector("#audioStatus").classList.remove("error");
}

function applyAllControls() {
  document.querySelectorAll(".knob").forEach(applyControl);
  engine.setNoiseType(document.querySelector('[data-noise].active')?.dataset.noise || "pink");
  engine.setFilterMode("A", state.modeA);
  engine.setFilterMode("B", state.modeB);
  updateXY();
}

function updateXY() {
  if (!engine.started) return;
  engine.setXY({
    cutoffA: state.cutoffA,
    cutoffB: state.cutoffB,
    resonance: state.resonance,
    x: state.x,
    y: state.y,
    structure: state.structure
  });
}

document.querySelector("#initAudio").addEventListener("click", async () => {
  const status = document.querySelector("#audioStatus");
  status.textContent = "INITIALIZING…";
  status.classList.remove("ready", "error");
  try {
    await ensureStarted();
  } catch (error) {
    status.textContent = `DRIVER ERROR: ${error instanceof Error ? error.message : String(error)}`;
    status.classList.add("error");
  }
});

document.querySelector("#power").addEventListener("click", async () => {
  const status = document.querySelector("#audioStatus");
  try {
    if (engine.powered) {
      await engine.setPower(false);
      updatePowerButton();
    } else {
      status.textContent = "POWERING ON…";
      await ensureStarted();
    }
  } catch (error) {
    status.textContent = `AUDIO ERROR: ${error instanceof Error ? error.message : String(error)}`;
    status.classList.add("error");
  }
});

document.querySelector("#panic").addEventListener("click", () => {
  engine.panic();
  document.querySelector("#play").classList.remove("active");
  document.querySelector("#gateLed").classList.remove("on");
  seqGrid.querySelectorAll(".seq-step").forEach((el) => el.classList.remove("current"));
  document.querySelector("#panic").classList.add("active");
  setTimeout(() => document.querySelector("#panic").classList.remove("active"), 180);
});

window.addEventListener("wakemoog:power", updatePowerButton);
window.addEventListener("wakemoog:panic", () => {
  document.querySelector("#play").classList.remove("active");
  document.querySelector("#gateLed").classList.remove("on");
  seqGrid.querySelectorAll(".seq-step").forEach((el) => el.classList.remove("current"));
});

document.querySelectorAll("[data-voice-mode]").forEach((button) => button.addEventListener("click", () => {
  const mode = button.dataset.voiceMode;
  engine.setMode(mode);
  document.querySelectorAll("[data-voice-mode]").forEach((option) => {
    const active = option === button;
    option.classList.toggle("active", active);
    option.setAttribute("aria-pressed", String(active));
  });
}));

document.querySelectorAll(".wave-buttons button").forEach((button) => {
  button.addEventListener("click", async () => {
    await ensureStarted();
    button.parentElement.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
    button.classList.add("active");
    const oscillator = button.parentElement.dataset.wave === "vco1" ? "osc1" : "osc2";
    engine.voices.forEach((voice) => engine.setWaveform(voice[oscillator], button.dataset.value));
  });
});

document.querySelectorAll(".segmented [data-noise]").forEach((button) => button.addEventListener("click", async () => {
  await ensureStarted();
  button.parentElement.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
  button.classList.add("active");
  engine.setNoiseType(button.dataset.noise);
}));

document.querySelectorAll(".lfo-waves button").forEach((button) => button.addEventListener("click", async () => {
  await ensureStarted();
  button.parentElement.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
  button.classList.add("active");
  engine.setLFO({ waveform: button.dataset.lfo });
}));

document.querySelector("#lfo-target").addEventListener("change", (event) => engine.routeLFODestination(event.target.value));
document.querySelector("#vco1-octave").addEventListener("change", (event) => engine.setVCO1({ octave: Number(event.target.value) }));
document.querySelector("#vco2-octave").addEventListener("change", (event) => engine.setVCO2({ octave: Number(event.target.value) }));
document.querySelector("#sync").addEventListener("change", (event) => {
  engine.voices.forEach((voice) => { voice.syncConnection.gain.value = event.target.checked ? 1 : 0; });
});

document.querySelector("#gateMode").addEventListener("click", () => {
  document.querySelector("#gateMode").classList.add("active");
  document.querySelector("#retrigMode").classList.remove("active");
  engine.setEnvelope({ mode: "gate" });
});
document.querySelector("#retrigMode").addEventListener("click", () => {
  document.querySelector("#retrigMode").classList.add("active");
  document.querySelector("#gateMode").classList.remove("active");
  engine.setEnvelope({ mode: "retrig" });
});

document.querySelectorAll("#structure button").forEach((button) => button.addEventListener("click", async () => {
  await ensureStarted();
  document.querySelectorAll("#structure button").forEach((b) => b.classList.remove("active"));
  button.classList.add("active");
  state.structure = button.dataset.mode;
  updateXY();
}));

document.querySelector("#modeA").addEventListener("change", (event) => {
  state.modeA = event.target.value;
  engine.setFilterMode("A", state.modeA);
});
document.querySelector("#modeB").addEventListener("change", (event) => {
  state.modeB = event.target.value;
  engine.setFilterMode("B", state.modeB);
});

const xyPad = document.querySelector("#xyPad");
const cursor = document.querySelector("#xyCursor");
function setXY(event) {
  const rect = xyPad.getBoundingClientRect();
  state.x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  state.y = 1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  cursor.style.left = `${state.x * 100}%`;
  cursor.style.top = `${(1 - state.y) * 100}%`;
  updateXY();
}
xyPad.addEventListener("pointerdown", (event) => {
  xyPad.setPointerCapture(event.pointerId);
  setXY(event);
});
xyPad.addEventListener("pointermove", (event) => {
  if (xyPad.hasPointerCapture(event.pointerId)) setXY(event);
});

// Sequencer
const seqGrid = document.querySelector("#seqGrid");
for (let i = 0; i < 16; i++) {
  const step = engine.sequencer.steps[i];
  const el = document.createElement("div");
  el.className = "seq-step";
  el.innerHTML = `<b>${String(i + 1).padStart(2,"0")}</b><select aria-label="Step ${i + 1} note">${Array.from({length:25},(_,n)=>48+n).map(m=>`<option value="${m}" ${m===step.note?"selected":""}>${noteNames[m%12]}${Math.floor(m/12)-1}</option>`).join("")}</select><input type="range" min="0" max="100" value="${step.gate}" aria-label="Gate length"><input type="range" min="0" max="127" value="${step.velocity}" aria-label="Velocity"><label><input type="checkbox" ${step.skip?"checked":""}> SKIP</label>`;
  el.querySelector("select").addEventListener("change", (event) => step.note = Number(event.target.value));
  el.querySelectorAll("input[type=range]").forEach((range, index) => range.addEventListener("input", () => {
    step.gate = Number(el.querySelectorAll("input[type=range]")[0].value);
    step.velocity = Number(el.querySelectorAll("input[type=range]")[1].value);
  }));
  el.querySelector("input[type=checkbox]").addEventListener("change", (event) => step.skip = event.target.checked);
  seqGrid.appendChild(el);
}

document.querySelector("#direction").addEventListener("change", (event) => engine.setSequencerDirection(event.target.value));
document.querySelector("#clearSeq").addEventListener("click", () => {
  engine.sequencer.steps.forEach((step) => step.skip = true);
  seqGrid.querySelectorAll("input[type=checkbox]").forEach((box) => box.checked = true);
});
document.querySelector("#play").addEventListener("click", async () => {
  await ensureStarted();
  const divider = [1,2,4,8,16][Number(document.querySelector('input[name="divider"]:checked').value)];
  engine.startSequencer(state.tempo / divider);
  document.querySelector("#play").classList.add("active");
});
document.querySelector("#stop").addEventListener("click", () => {
  engine.stopSequencer();
  document.querySelector("#play").classList.remove("active");
});
document.querySelector("#reset").addEventListener("click", () => engine.resetSequencer());

window.addEventListener("wakemoog:step", (event) => {
  seqGrid.querySelectorAll(".seq-step").forEach((el, i) => el.classList.toggle("current", i === event.detail));
  document.querySelector("#gateLed").classList.add("on");
  setTimeout(() => document.querySelector("#gateLed").classList.remove("on"), 80);
});

// Keyboard notes
const keyboard = document.querySelector("#keyboard");
Object.entries(keyboardMap).forEach(([key, midi]) => {
  const black = ["s","d","g","h","j","2","3","5","6","7"].includes(key);
  const el = document.createElement("button");
  el.className = `key ${black ? "black" : "white"}`;
  el.dataset.key = key;
  el.innerHTML = `<span>${key.toUpperCase()}</span>`;
  el.addEventListener("pointerdown", async (event) => {
    await ensureStarted();
    el.setPointerCapture(event.pointerId);
    const noteId = `pointer-${event.pointerId}`;
    el.dataset.noteId = noteId;
    engine.noteOn(midi, 100, noteId);
  });
  const releasePointerNote = () => {
    if (!el.dataset.noteId) return;
    engine.noteOff(el.dataset.noteId);
    delete el.dataset.noteId;
  };
  el.addEventListener("pointerup", releasePointerNote);
  el.addEventListener("pointercancel", releasePointerNote);
  keyboard.appendChild(el);
});
window.addEventListener("keydown", async (event) => {
  if (event.repeat || !keyboardMap[event.key] || event.target.matches("input, select, textarea, button, [contenteditable=true]")) return;
  await ensureStarted();
  engine.noteOn(keyboardMap[event.key], 100, `keyboard-${event.key}`);
});
window.addEventListener("keyup", (event) => {
  if (keyboardMap[event.key]) engine.noteOff(`keyboard-${event.key}`);
});

function drawEnvelope() {
  const canvas = document.querySelector("#envCanvas");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#7fbf58";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 65);
  ctx.lineTo(45, 8);
  ctx.lineTo(110, 28);
  ctx.lineTo(190, 28);
  ctx.lineTo(260, 65);
  ctx.stroke();
  ctx.fillStyle = "rgba(127,191,88,.12)";
  ctx.lineTo(260,65); ctx.lineTo(0,65); ctx.closePath(); ctx.fill();
}

document.querySelectorAll(".channel-buttons button").forEach((button) => button.addEventListener("click", () => button.classList.toggle("active")));

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js"));
}
