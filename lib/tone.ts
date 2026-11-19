"use client";
// Short original three-beep tone made with the Web Audio API (no audio file, so a missing asset can never crash the app).
// Browsers only allow sound after a user tap, so unlockAudio() is called from the "Go online" / sound-ON buttons.
let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    void ctx.resume();
  } catch { /* audio is optional */ }
}

export function playDutyTone(): void {
  try {
    const c = ctx;
    if (!c || c.state !== "running") return;
    const t0 = c.currentTime;
    [880, 660, 880].forEach((freq, i) => {
      const o = c.createOscillator(), g = c.createGain(), s = t0 + i * 0.22;
      o.type = "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.25, s + 0.02); g.gain.linearRampToValueAtTime(0, s + 0.18);
      o.connect(g); g.connect(c.destination); o.start(s); o.stop(s + 0.2);
    });
  } catch { /* never let sound break duty handling */ }
}
