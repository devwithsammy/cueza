/** Tiny synthesized sound effects (no audio files to download). */
let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean) {
  enabled = on;
}

function audio(): AudioContext | null {
  if (!enabled || typeof window === 'undefined') return null;
  if (!ctx) {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function click(freq: number, gain: number, duration: number, when = 0) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + when;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.5, t + duration);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

export const sounds = {
  strike(power: number) {
    click(900 + power * 500, 0.15 + power * 0.25, 0.06);
  },
  pocket(delaySeconds: number) {
    click(180, 0.25, 0.22, delaySeconds);
    click(120, 0.18, 0.3, delaySeconds + 0.05);
  },
  turn() {
    click(660, 0.06, 0.12);
    click(880, 0.05, 0.12, 0.09);
  },
};
