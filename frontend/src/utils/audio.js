export function formatTimer(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatStuck(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function playAlertTone(kind = 'hint') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'siren' ? 'sawtooth' : 'sine';
    const baseFreq = kind === 'siren' ? 520 : kind === 'doom' ? 220 : 660;
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    if (kind === 'siren') {
      osc.frequency.linearRampToValueAtTime(880, ctx.currentTime + 0.35);
      osc.frequency.linearRampToValueAtTime(440, ctx.currentTime + 0.7);
    }
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (kind === 'siren' ? 0.75 : 0.25));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'siren' ? 0.75 : 0.25));
  } catch {
    // Ignore autoplay restrictions
  }
}
