# NAS Downloads

An iPhone app for managing downloads on a Synology NAS through Download Station.

- `web/` holds the app's screens. Open `web/index.html` in a browser to try it with sample downloads.
- `ios/` is the iPhone shell: NAS connection, Keychain, magnet links and torrent files.
- `web/tidy.js` names finished films and TV for Jellyfin and files them. It never deletes or overwrites.
- `test/run.py` runs the screens against a pretend NAS, and `test/names.js` checks file name recognition.

Every push to `main` builds an unsigned `NASDownloads.ipa` and puts it under Releases. No NAS address or password is stored in this repository.
