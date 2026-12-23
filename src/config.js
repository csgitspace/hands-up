// Public, non-secret configuration for the Pages front end. The repo is public: never put student
// data, spreadsheet IDs or emails here. Those live in the Apps Script project's Script Properties.

export const APP_NAME = 'Hands Up';
export const API_VERSION = 2;
export const ALLOWED_DOMAIN = 'royhart.org';

// On localhost the app talks to tools/dev-server.mjs, which runs the real Apps Script code against
// fake data, so nothing local ever touches district data.
export const IS_LOCAL = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);

// Apps Script web app (/exec) URL. Redeploy with `clasp update-deployment <id>` to keep it stable.
export const API_URL = IS_LOCAL ? '/api' : 'https://script.google.com/macros/s/AKfycbwWXDlwwV5hUfVrcUMqwaan2DmNG24ieU90Lh6ZEuWdtAavZ7T2fCM6FtXq-VXhr_-O6Q/exec';

// Google sign-in client (Google Cloud -> Google Auth Platform -> Clients). Public by design.
export const GOOGLE_CLIENT_ID = '95174415950-f7lktfghq7o0tnm63pfkk51loql8iv8t.apps.googleusercontent.com';
