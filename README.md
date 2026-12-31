# Drivebay

An iPhone app for looking after a Synology NAS: drive health and live readings, a file manager, Download Station, and system controls.

- `web/` holds the app's screens. Open `web/index.html` in a browser to try it with a made-up NAS.
  - `nas.js` is Home, `files.js` the file manager, `system.js` packages, containers, logs and power, `app.js`, `more.js` and `tidy.js` Download Station, `motion.js` the springs, drawers and gestures.
- `ios/` is the iPhone shell: NAS connection, Keychain, uploads, downloads, video playback, alerts.
- `test/run.py` and `test/nas.py` run every screen against a pretend NAS. `test/simulator.js` does the same inside the real app during a build.

Every push to `drivebay` builds an unsigned `Drivebay.ipa` and puts it under Releases. No NAS address or password is stored in this repository. The earlier app, NAS Downloads, is on `main`.
