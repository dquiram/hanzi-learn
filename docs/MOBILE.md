# Getting Hanzi Trainer onto your phone

The app is a **PWA** (progressive web app): once it is served over **https**, Chrome/Edge (Android) and Safari (iPhone/iPad) can install it to the home screen. It then opens full screen with its own icon and works **offline** (a service worker caches everything after the first visit).

Because it is a static site (no server code), hosting it is free and takes a few minutes. Browsers only allow "Install" and offline mode on https (or `localhost`), so the phone needs a real https address.

## Option A: GitHub Pages (recommended, free, updates by pushing)

The repository is ready for GitHub Pages with no build step: a small `index.html` in the repo root forwards to the app in `public/`.

1. Push the project to your repository (`https://github.com/dquiram/hanzi-learn`):
   ```
   cd D:\Projekte\hanzi_trainer
   git init -b main
   git add .
   git commit -m "Hanzi Trainer"
   git remote add origin https://github.com/dquiram/hanzi-learn.git
   git push -u origin main
   ```
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save**.
3. After a minute the app is at **https://dquiram.github.io/hanzi-learn/** (it forwards to `/hanzi-learn/public/`). Open that on your phone and install it. Every later `git push` updates it.

(A free GitHub account can use Pages on public repos; private repos need a paid plan. The app has no secrets, and your progress never leaves your device, so public is fine.)

*Optional, for a cleaner address without the forward:* set the Pages source to **GitHub Actions** and add `.github/workflows/pages.yml` with the content below; it publishes only `public/`. (I couldn't write that hidden folder onto your PC, so it is here to copy.)

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: public
      - id: deployment
        uses: actions/deploy-pages@v4
```

## Option B: Netlify / Cloudflare Pages drag-and-drop

Drag the **`public`** folder onto <https://app.netlify.com/drop> (or create a Cloudflare Pages project and upload the folder). You get an https address immediately.

## Install on the phone

- **Android (Chrome):** open the address, tap the **Install** button the app shows (or ⋮ → *Install app*).
- **iPhone/iPad (Safari):** open the address, **Share → Add to Home Screen**. (Must be Safari.)

Open it once while online; after that it works without a connection. When you publish a new version, the app picks it up the next time you open it with a connection (you may need to close and reopen it once).

## Your progress is per device

Progress is saved in the browser/app on each device, so the phone and the computer have **separate** progress. To move it: **Settings → Export backup** on one, **Import backup** on the other (send the file to yourself). iPhone note: an app added to the home screen has its own storage, separate from Safari, so export before you switch between the two. Automatic sync between devices is not built in; ask if you want it later.

## Trying it on the phone before hosting

On the same Wi-Fi run `npm run start:lan`; it prints an `http://192.168.x.x:5173` address to open on the phone. Over plain http the phone can *use* the app in the browser, but cannot install it or work offline (those need https). Your PC firewall may ask to allow Node.

## A "real" app (APK / App Store) with Capacitor, later

You don't need this for personal use (the PWA behaves like an app), but the project is ready to be wrapped:

```
npm i @capacitor/core @capacitor/cli @capacitor/android     # add @capacitor/ios on a Mac
npx cap add android
npx cap sync
npx cap open android        # builds an APK in Android Studio
```

`capacitor.config.json` already points at `public/` as the web directory. Notes: the app uses the Web Speech API for audio, which uses the phone's installed Mandarin text-to-speech voice (install one in the Android/iOS system settings if audio is missing). Installing a self-built APK on your own phone is free; the App Store needs a paid Apple developer account.
