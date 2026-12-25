# Apps demo video

A ~2 minute demo of the Progressor desktop and phone apps, made from a throwaway set-up
(two made-up computers, "Desk" and "Laptop", in `%TEMP%\progressor-demo`). Nothing real is shown.

`timeline.json` holds the chapters, captions, zooms and ports (desk 27913, laptop 27914,
WebView2 DevTools 27915, phone DevTools 27916).

1. `node scripts/media/apps-video/build-app.mjs` - a demo build of the desktop app on the demo port.
2. `node scripts/media/apps-video/record-all.mjs --dry` then without `--dry` - sets up the demo,
   starts the Android emulator and records every clip into `videos/working-files/apps-video/clips/`.
   No real mouse or keyboard input: the app is driven over WebView2 DevTools, the phone over adb.
3. `earshot make --spec scripts/media/apps-video/sounds.json` - sounds into `videos/working-files/apps-video/sounds/`.
4. `node scripts/media/apps-video/make-video.mjs` - writes the HyperFrames project in `video/`
   (assets are copied in and gitignored), then in `video/`: `hyperframes check`, `snapshot --review`,
   `preview`, `render`.

Credits: sounds made with Earshot; logo and icon are Progressor's own; all other pictures are
the apps themselves on made-up data.
