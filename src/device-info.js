/*
 * Hands Up device check. A classic ES5 script, not a module, so it runs on any iPad and can tell
 * the teacher why an old one can't run the scanner. Exposes window.HandsUpDevice.
 */
(function (global) {
  'use strict';

  var MIN_IPADOS = 15; // module workers

  function uaVersion(ua) {
    // iPhone-style UA: "CPU OS 15_4 like Mac OS X"; Safari's own: "Version/15.4"
    var m = ua.match(/\bOS (\d+)_(\d+)(?:_\d+)? like Mac OS X/) || ua.match(/Version\/(\d+)\.(\d+)/);
    return m ? Number(m[1]) + Number(m[2]) / 10 : null;
  }

  // iPadOS 13+ Safari pretends to be a Mac and a Home Screen app drops "Version/", so also infer a
  // floor from features that shipped in known Safari versions.
  function featureFloor() {
    var checks = [
      [17.4, typeof Promise.withResolvers === 'function'],
      [16.4, typeof global.OffscreenCanvas === 'function'],
      [16.0, typeof Array.prototype.toSorted === 'function'],
      [15.4, typeof global.structuredClone === 'function'],
      [15.0, !!(global.CSS && CSS.supports && CSS.supports('aspect-ratio: 1'))],
      [14.5, typeof global.WeakRef === 'function'],
      [14.0, typeof global.BigInt === 'function'],
      [13.0, typeof Promise.allSettled === 'function'],
      [12.0, typeof Array.prototype.flat === 'function'],
    ];
    for (var i = 0; i < checks.length; i++) if (checks[i][1]) return checks[i][0];
    return null;
  }

  function testModuleWorker(cb) {
    var done = false;
    var w = null;
    function finish(ok) {
      if (done) return;
      done = true;
      try { if (w) w.terminate(); } catch (e) { /* ignore */ }
      cb(ok);
    }
    try {
      var url = URL.createObjectURL(new Blob(['import.meta; self.postMessage("ok");'], { type: 'text/javascript' }));
      w = new Worker(url, { type: 'module' });
      w.onmessage = function () { finish(true); };
      w.onerror = function () { finish(false); };
      setTimeout(function () { finish(false); }, 3000);
    } catch (e) {
      finish(false);
    }
  }

  /** Synchronous facts. */
  function collect() {
    var ua = navigator.userAgent;
    var ipadAsMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
    var device = /iPad/.test(ua) || ipadAsMac ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'Computer';
    var isApple = device === 'iPad' || device === 'iPhone';
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext && canvas.getContext('2d');
    return {
      device: device,
      osVersionFromUA: isApple ? uaVersion(ua) : null,
      osAtLeast: isApple ? featureFloor() : null,
      homeScreenApp: navigator.standalone === true || !!(global.matchMedia && matchMedia('(display-mode: standalone)').matches),
      screen: screen.width + 'x' + screen.height + ' @' + (global.devicePixelRatio || 1) + 'x',
      cpuThreads: navigator.hardwareConcurrency || null,
      features: {
        camera: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
        webAssembly: typeof global.WebAssembly === 'object',
        moduleScripts: 'noModule' in document.createElement('script'),
        offscreenCanvas: typeof global.OffscreenCanvas === 'function',
        createImageBitmap: typeof global.createImageBitmap === 'function',
        canvasRoundRect: !!(ctx && ctx.roundRect),
        wakeLock: !!navigator.wakeLock,
        serviceWorker: 'serviceWorker' in navigator,
      },
      userAgent: ua,
    };
  }

  /** Overall verdict once the async module-worker test is known. */
  function verdict(info, moduleWorkers) {
    var f = info.features;
    var os = info.osVersionFromUA || info.osAtLeast;
    if (!f.webAssembly || !f.moduleScripts) {
      return { level: 'bad', text: 'Too old to run the scanner. This browser lacks WebAssembly or modern scripts.' };
    }
    if (!f.camera) {
      return info.homeScreenApp
        ? { level: 'bad', text: 'The camera is not available to Home Screen apps on this iPadOS version (needs 13.4+). Try opening the page in Safari instead.' }
        : { level: 'bad', text: 'This browser does not allow camera access.' };
    }
    if (!moduleWorkers) {
      return { level: 'warn', text: 'The scanner needs iPadOS ' + MIN_IPADOS + ' or newer' + (os ? ' (this one looks like ' + os + ')' : '') + '. A compatibility build is possible if several iPads are in this state.' };
    }
    if (!f.offscreenCanvas) {
      return { level: 'ok', text: 'Ready. Frames are read on the page rather than in the background on this iPadOS, so decoding is a little slower.' };
    }
    return { level: 'ok', text: 'Ready for the Hands Up scanner.' };
  }

  global.HandsUpDevice = { collect: collect, verdict: verdict, testModuleWorker: testModuleWorker, MIN_IPADOS: MIN_IPADOS };
})(this);
