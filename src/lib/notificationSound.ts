/**
 * Built-in Web Audio API sweet notification chime synthesizer.
 * Zero external MP3/audio dependencies — works 100% offline and in Android WebView.
 */

export const CCS_NOTIFICATION_PREFS_STORAGE_KEY = 'ccs_user_notification_prefs_v1';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;
let lastChimePlayedAtMs = 0;

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Reads user preference for notification sound from shared settings storage.
 * Enabled (`true`) by default.
 */
export function isNotificationSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CCS_NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { soundEnabled?: boolean };
    return parsed.soundEnabled !== false;
  } catch {
    return true;
  }
}

/**
 * Persists user notification sound preference without overwriting other notification flags.
 */
export function setNotificationSoundEnabled(enabled: boolean): void {
  try {
    const raw = localStorage.getItem(CCS_NOTIFICATION_PREFS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    localStorage.setItem(
      CCS_NOTIFICATION_PREFS_STORAGE_KEY,
      JSON.stringify({
        ...parsed,
        soundEnabled: Boolean(enabled),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Attaches a passive one-time user-gesture listener so mobile browsers and Android WebView
 * unlock Web Audio smoothly before the first incoming notification arrives.
 */
export function unlockNotificationAudio(): void {
  if (typeof window === 'undefined' || audioUnlockAttached) return;
  audioUnlockAttached = true;

  const unlock = () => {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

/**
 * Plays a gentle, pleasant, sweet two-tone bell melody (E6 -> A6 with warm overtone)
 * using pure Web Audio API synthesis.
 */
export function playNotificationChime(options?: { force?: boolean }): boolean {
  const force = Boolean(options?.force);
  if (!force && !isNotificationSoundEnabled()) {
    return false;
  }

  const nowMs = Date.now();
  if (!force && nowMs - lastChimePlayedAtMs < 1100) {
    return false;
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  const scheduleNotes = () => {
    try {
      const t0 = ctx.currentTime + 0.015;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.22, t0);
      master.connect(ctx.destination);

      // Gentle two-tone sweet bell chime: E6 (1318.5 Hz) -> A6 (1760 Hz)
      const notes = [
        { freq: 1318.51, overtone: 2637.02, start: t0, duration: 0.34, peak: 0.68 },
        { freq: 1760.0, overtone: 3520.0, start: t0 + 0.145, duration: 0.48, peak: 0.78 },
      ];

      for (const note of notes) {
        const osc = ctx.createOscillator();
        const overtoneOsc = ctx.createOscillator();
        const gain = ctx.createGain();
        const overtoneGain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, note.start);

        overtoneOsc.type = 'triangle';
        overtoneOsc.frequency.setValueAtTime(note.overtone, note.start);

        // Smooth bell envelope: quick crisp attack, silky exponential decay
        gain.gain.setValueAtTime(0.0001, note.start);
        gain.gain.linearRampToValueAtTime(note.peak, note.start + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0008, note.start + note.duration);

        overtoneGain.gain.setValueAtTime(0.0001, note.start);
        overtoneGain.gain.linearRampToValueAtTime(note.peak * 0.14, note.start + 0.012);
        overtoneGain.gain.exponentialRampToValueAtTime(0.0005, note.start + note.duration * 0.55);

        osc.connect(gain);
        overtoneOsc.connect(overtoneGain);
        gain.connect(master);
        overtoneGain.connect(master);

        osc.start(note.start);
        overtoneOsc.start(note.start);
        osc.stop(note.start + note.duration + 0.03);
        overtoneOsc.stop(note.start + note.duration + 0.03);
      }

      lastChimePlayedAtMs = Date.now();
    } catch {
      // Ignore Web Audio scheduling errors on restricted devices
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        scheduleNotes();
      })
      .catch(() => {});
    return true;
  }

  scheduleNotes();
  return true;
}
