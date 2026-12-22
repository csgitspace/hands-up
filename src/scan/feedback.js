// Scanner feedback: a short beep and an edge flash when a card is captured, and keeping a dedicated
// iPad's screen awake. Audio must be unlocked from a tap (iOS rule), so call unlockAudio() in one.

let audio = null;
let wakeLock = null;

export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!audio && AC) audio = new AC();
    if (audio && audio.state === 'suspended') audio.resume();
  } catch { /* no sound */ }
}

export function beep(freq = 1320) {
  if (!audio) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.13);
}

/** Flash an element that has an `.on` state styled (see #flash in the scanner pages). */
export function flash(el) {
  el.classList.add('on');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('on')));
}

export async function keepAwake() {
  try {
    if (navigator.wakeLock && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* not supported or refused: the screen may dim */ }
  return wakeLock;
}

export function cameraErrorMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError': return 'Camera access was blocked. On an iPad: Settings → Safari → Camera → Allow, then try again.';
    case 'NotFoundError': return 'No camera was found.';
    case 'NotReadableError': return 'The camera is busy in another app. Close it and try again.';
    default: return `Could not start the camera: ${(err && (err.message || err.name)) || err}`;
  }
}
