# Kamira

**A camera with a little film history in it.**

Kamira is a vintage-inspired camera app for people who enjoy the look and feel of photographs—not just taking them. Explore film-inspired colours, experiment with lens and framing effects, and capture photos, videos, and motion moments from one simple camera interface.

The project includes an Android app and a hosted browser version. Use Kamira on the web at **[kamira.ai.studio](https://kamira.ai.studio/)**, or install the Android app on your phone.

<p align="center">
  <strong>Photo · Video · Motion Photo · Film-inspired looks</strong>
</p>

---

## What you can do

### Capture

- **Photo** — take still photos and save image captures.
- **Video** — record clips with your selected look and visual effects.
- **Motion Photo** — keep a little movement around the moment you capture.
- **Timed Burst** — capture a sequence of shots with timing controls.
- **Self-timer** — choose a countdown before taking a photo.
- **Camera controls** — switch cameras, adjust zoom, tap to focus, and control exposure where supported by the device.

### Find your look

Browse the filter collection and try different film-inspired styles, from warm and nostalgic tones to monochrome, cinematic, VHS, and experimental effects.

- Filter previews use static thumbnails, so browsing the collection does not need to keep processing the live camera feed.
- Select a look to apply it to the camera preview and supported captures.
- Choose the original/neutral look whenever you want to start fresh.

### Shape the image

The **Optics** and **Darkroom** tools let you go beyond a preset.

- **Optics:** zoom, exposure, focus depth, portrait blur, lens effects, framing guides, aspect ratios, and creative optical effects.
- **Darkroom:** colour temperature, tint, saturation, contrast, highlights, shadows, detail, grain, vignette, halation, light leaks, and other finishing effects.
- **Viewfinder styles:** choose framing guides and overlays to change the feel of the shooting experience.

Some controls depend on the camera hardware and browser/device support.

### Review and keep your captures

Use the in-app gallery to review your photos, play supported Motion Photos and videos, and export your captures. Supported exports include image files and contact-strip images for Motion Photo sequences.

---

## Get Kamira on Android

The easiest way to install the Android app is to download the latest release.

### Option 1: Download the APK

1. Open **[Kamira Releases](https://github.com/nehan2008/Kamira/releases)**.
2. Open the latest release.
3. Download **Kamira.apk**.
4. Open the downloaded APK on your Android phone.
5. If Android asks, allow your browser or file manager to install apps from that source, then continue with installation.

Only download the APK from this project's official GitHub Releases page.

### Option 2: Get updates with Obtainium

[Obtainium](https://github.com/ImranR98/Obtainium) can watch the GitHub repository for new releases.

1. Install Obtainium on your Android phone.
2. Open it and choose **Add App**.
3. Paste this repository URL:

   https://github.com/nehan2008/Kamira

4. Let Obtainium identify the GitHub release source.
5. Add the app and install the available release.

When a newer compatible release is published, Obtainium can notify you so you can update the app.

---

## Try Kamira online

**[Open Kamira](https://kamira.ai.studio/)** to use the browser version without cloning the repository. Allow camera access when your browser asks for it. Camera features and performance depend on your browser and device.

## Run the web version locally

If you want to work on the project, you can also run the web version locally.

### You will need

- [Node.js](https://nodejs.org/) 20 or newer
- npm (included with Node.js)

### 1. Get the project

~~~bash
git clone https://github.com/nehan2008/Kamira.git
cd Kamira
~~~

### 2. Install dependencies

~~~bash
npm install
~~~

### 3. Start the development server

~~~bash
npm run dev
~~~

Open the local address printed in your terminal. Allow camera access when your browser asks for it. You can also try the app with an imported image where that workflow is available.

### 4. Check and build

~~~bash
npm run lint
npm run build
~~~

To build the web assets for the Android project:

~~~bash
npm run build:android
~~~

---

## Keyboard shortcuts

When using the browser version:

| Shortcut | Action |
| --- | --- |
| Space | Take a photo or control video recording |
| [ / ] | Move to the previous or next filter |
| G | Toggle the composition grid |
| I | Toggle the IRE exposure display |
| Click/tap the viewfinder | Set the focus and metering point |
| Double-click the viewfinder | Switch between front and rear cameras |
| Mouse wheel over the viewfinder | Adjust zoom |
| Drag an image onto the viewfinder | Load that image |

Available shortcuts can vary by device and input method.

---

## Built with

Kamira combines a web-based camera interface with an Android application wrapper.

- **UI:** React, TypeScript, Vite, and Tailwind CSS
- **Camera and capture:** browser media APIs, Canvas, and MediaRecorder
- **Image processing:** custom Canvas-based rendering and colour-grading code
- **Android:** Kotlin, Android SDK, and AndroidX WebKit

---

## How Android releases are made

The repository includes a GitHub Actions workflow that builds and signs the Android APK when changes are pushed to the main branch.

The workflow:

1. Installs the project dependencies and checks the TypeScript code.
2. Builds the web assets bundled into the Android app.
3. Builds the Android release APK.
4. Verifies the APK signature.
5. Publishes a GitHub Release with the file named **Kamira.apk**.

Release signing credentials are stored as GitHub Actions secrets; the keystore is not committed to the repository.

You can follow builds in [GitHub Actions](https://github.com/nehan2008/Kamira/actions) and get published APKs from [Releases](https://github.com/nehan2008/Kamira/releases).

---

## Project layout

~~~text
.
├── android/                 # Native Android application
├── scripts/                 # Build and Android asset-sync scripts
├── src/
│   ├── components/          # Camera interface and UI components
│   ├── engine/              # Image processing and visual effects
│   └── types/               # Camera and filter types
├── .github/workflows/       # Automated Android release workflow
├── server.ts                # Local development server
└── package.json             # Scripts and dependencies
~~~

---

## Feedback and contributions

Found a bug, have an idea, or want to suggest an improvement?

- [Open an issue](https://github.com/nehan2008/Kamira/issues) with steps to reproduce the problem.
- Include your device model and Android/browser version when reporting camera or performance issues.
- For feature ideas, describe the problem you want to solve and how you expect the app to behave.

Thanks for checking out Kamira.

---

<p align="center">
  <sub>Kamira — make the moment look like yours.</sub>
</p>
