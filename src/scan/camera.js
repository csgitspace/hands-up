// Camera selection and capture. The frame sent to the decoder is never mirrored; any preview
// mirroring is cosmetic and handled by the page.

const PREF_KEY = 'handsup.cameraId';

export const RESOLUTIONS = {
  '4k': { width: 3840, height: 2160, label: '4K (3840×2160)' },
  '1440p': { width: 2560, height: 1440, label: '1440p (2560×1440)' },
  '1080p': { width: 1920, height: 1080, label: '1080p (1920×1080)' },
  '720p': { width: 1280, height: 720, label: '720p (1280×720)' },
};

// Numeric/enum camera controls worth exposing when the camera reports them.
export const CONTROL_NAMES = [
  'zoom', 'focusMode', 'focusDistance', 'exposureMode', 'exposureCompensation', 'exposureTime',
  'brightness', 'contrast', 'sharpness', 'whiteBalanceMode', 'colorTemperature',
];

export function savedCameraId() {
  try { return localStorage.getItem(PREF_KEY); } catch { return null; }
}

export function saveCameraId(id) {
  try { localStorage.setItem(PREF_KEY, id); } catch { /* private mode: not remembered */ }
}

export async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

/** Saved choice first, then a HoverCam, then a rear-facing phone camera, then the first one. */
export function defaultCamera(cams) {
  const saved = savedCameraId();
  return (
    cams.find((c) => c.deviceId && c.deviceId === saved) ||
    cams.find((c) => /hovercam/i.test(c.label)) ||
    cams.find((c) => /back|rear|environment/i.test(c.label)) ||
    cams[0] ||
    null
  );
}

export async function openCamera({ deviceId, resolution = '4k' } = {}) {
  const { width, height } = RESOLUTIONS[resolution] || RESOLUTIONS['4k'];
  // zoom: true asks Chrome for pan/tilt/zoom access, so zoom shows up in getCapabilities() when the camera has it.
  const video = { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30 }, zoom: true };
  if (deviceId) video.deviceId = { exact: deviceId };
  else video.facingMode = { ideal: 'environment' };
  return navigator.mediaDevices.getUserMedia({ video, audio: false });
}

export function describeTrack(track) {
  const settings = track.getSettings ? track.getSettings() : {};
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  return { label: track.label, settings, caps };
}

export async function applyControl(track, name, value) {
  await track.applyConstraints({ advanced: [{ [name]: value }] });
  return track.getSettings()[name];
}
