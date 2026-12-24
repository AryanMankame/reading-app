# 0021: Working offline, and new versions

**Status:** accepted

**In simple words.** The books were already on the device, but the app itself
was fetched from the internet on every start. A *service worker* is a small
script the browser keeps beside the app; it answers the app's requests from
files saved earlier, so the app starts without a connection.

## Decision
- `offline/sw.js`, written by hand (about 60 lines, no library). A small build
  step (`offline/plugin.ts`) fills in the list of files and a version made
  from their content.
- **All files of the app are saved on the first visit** (about 5 MB), so a
  book opens offline even if none was opened before.
- **Every version has its own store.** An old page never receives new code.
- **A new version waits.** It is downloaded beside the old one; the library
  shows "A new version is ready" with an Update button. It also takes over
  when the app is closed everywhere and started again, so nobody is stuck.
  Reloading in the middle of a page without asking would be worse than
  reading on with yesterday's version.
- Files whose names contain their hash are copied from the old store instead
  of downloaded again.
- A web manifest and icons let Android install it like an app.

## Watch out for
- Servers may answer `Vary: Origin`. A script tag sends that header and our
  download does not, so the match must ignore it; otherwise the page loads
  offline without its scripts.
- The other browser tests block the service worker, so they always test the
  files just built. `e2e/offline.spec.ts` allows it and releases a second
  version from its own server to test the update.
- To get rid of the worker one day, publish an `sw.js` that deletes its
  stores and unregisters. Deleting the file does not remove it from devices.
