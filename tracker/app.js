const EXPECTED_UUID = '7a9c4100-d00m-4b2e-9f11-88201944001a';
const EXPECTED_KEY = 'DOOM-4994';
const DEVICE_NAME = 'LATVERIA-RELIC-01';

let radarRSSI = -64;
let sweepAngle = 0;
let sonarEnabled = false;
let audioCtx = null;
let sonarTimer = null;

// Pre-fill from QR URL query params
const params = new URLSearchParams(window.location.search);
if (params.get('team')) document.getElementById('in-team').value = params.get('team');
if (params.get('passcode')) document.getElementById('in-passcode').value = params.get('passcode');
if (params.get('uuid')) document.getElementById('in-uuid').value = params.get('uuid');
if (params.get('key')) document.getElementById('in-key').value = params.get('key');

function updateRingBadges() {
  const passOk = /^\d{3}-\d{2}[A-Z]$/i.test(document.getElementById('in-passcode').value.trim());
  const uuidOk = document.getElementById('in-uuid').value.trim().toLowerCase() === EXPECTED_UUID;
  const keyOk = document.getElementById('in-key').value.trim().toUpperCase() === EXPECTED_KEY;

  document.getElementById('ring-1').classList.toggle('unlocked', passOk);
  document.getElementById('ring-2').classList.toggle('unlocked', uuidOk);
  document.getElementById('ring-3').classList.toggle('unlocked', keyOk);
  return passOk && uuidOk && keyOk;
}

['in-passcode', 'in-uuid', 'in-key'].forEach((id) => {
  document.getElementById(id).addEventListener('input', updateRingBadges);
});
updateRingBadges();

document.getElementById('activation-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const errEl = document.getElementById('gate-error');
  if (!updateRingBadges()) {
    errEl.textContent = 'Credential mismatch. Verify Passcode, Level 2 UUID, and Level 3 Key (DOOM-4994).';
    return;
  }
  errEl.textContent = '';
  document.getElementById('gate-panel').classList.add('hidden');
  document.getElementById('radar-panel').classList.remove('hidden');
});

function setRSSI(val) {
  radarRSSI = Number(val);
  document.getElementById('rssi-val').textContent = `${radarRSSI} dBm`;
  document.getElementById('rssi-slider').value = radarRSSI;
  const lbl = document.getElementById('proximity-label');

  if (radarRSSI >= -52) {
    lbl.textContent = 'CLOSE-RANGE LOCK-ON • RELIC WITHIN 2 METERS';
    lbl.style.color = '#EAB308';
  } else if (radarRSSI >= -72) {
    lbl.textContent = 'Medium Signal • Proximity < 12m';
    lbl.style.color = '#10B981';
  } else {
    lbl.textContent = 'Weak Signal • Sweep Campus Sector';
    lbl.style.color = '#94A3B8';
  }

  if (sonarEnabled) startSonarLoop();
}

document.getElementById('rssi-slider').addEventListener('input', (e) => setRSSI(e.target.value));

function startSonarLoop() {
  clearInterval(sonarTimer);
  const ratio = Math.min(1, Math.max(0, (radarRSSI + 92) / 50));
  const period = Math.round(1150 - ratio * 960);
  const pitch = Math.round(420 + ratio * 680);

  sonarTimer = setInterval(() => {
    if (!sonarEnabled || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.09, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.08);
  }, period);
}

document.getElementById('btn-sonar').addEventListener('click', () => {
  sonarEnabled = !sonarEnabled;
  const btn = document.getElementById('btn-sonar');
  if (sonarEnabled) {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    btn.textContent = 'Sonar: ON';
    btn.classList.add('active');
    startSonarLoop();
  } else {
    btn.textContent = 'Sonar: OFF';
    btn.classList.remove('active');
    clearInterval(sonarTimer);
  }
});

document.getElementById('btn-ble-scan').addEventListener('click', async () => {
  const badge = document.getElementById('ble-mode-badge');
  if (!navigator.bluetooth) {
    badge.textContent = 'NO WEB BLE • USE SLIDER';
    return;
  }
  try {
    badge.textContent = 'SCANNING BLE...';
    if (navigator.bluetooth.requestLEScan) {
      const scan = await navigator.bluetooth.requestLEScan({
        filters: [{ name: DEVICE_NAME }],
        keepRepeatedDevices: true,
      });
      navigator.bluetooth.addEventListener('advertisementreceived', (event) => {
        if (event.rssi) setRSSI(event.rssi);
        badge.textContent = 'LIVE BLE LOCKED';
      });
      setTimeout(() => scan.stop(), 60000);
    } else {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: DEVICE_NAME }],
        optionalServices: [EXPECTED_UUID],
      });
      if (device) {
        badge.textContent = `PAIRED: ${device.name}`;
        setRSSI(-48);
      }
    }
  } catch (err) {
    badge.textContent = 'BLE CANCELLED • SIM MODE';
  }
});

function drawRadar() {
  const canvas = document.getElementById('doom-radar-canvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const maxR = 130;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const ratio = Math.min(1, Math.max(0, (radarRSSI + 92) / 50));
    const isLocked = radarRSSI >= -52;
    const ringColor = isLocked ? '#EAB308' : '#10B981';

    [0.34, 0.67, 1.0].forEach((scale, idx) => {
      const r = maxR * scale;
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = idx === 0 && isLocked ? 2.2 : 1.4;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const angle = (i * Math.PI) / 4;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });

    ctx.strokeStyle = '#1F2D26';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * maxR, cy + Math.sin(angle) * maxR);
      ctx.stroke();
    }

    sweepAngle = (sweepAngle + 0.03) % (Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * maxR, cy + Math.sin(sweepAngle) * maxR);
    ctx.stroke();

    const dist = (1 - ratio) * (maxR * 0.85);
    const bx = cx + Math.cos(-0.6) * dist;
    const by = cy + Math.sin(-0.6) * dist;
    ctx.fillStyle = ringColor;
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  requestAnimationFrame(drawRadar);
}
drawRadar();
