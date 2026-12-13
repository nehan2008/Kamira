# ASCII.CAM Vintage Film Lab

A real-time analog camera, darkroom, and vintage film workstation inspired by the classic iOS camera experience. Built on an interactive 60fps HTML5 Canvas 2D image-processing pipeline, it runs live webcam feeds, imported photos, or an animated studio portrait through real-time film stocks, dynamic analog drift, optical effects, and classic viewfinder overlays.

---

## Features

### Minimal iPhone-Inspired Camera Interface
- **Top Control Strip**: Monochrome quick toggles for **Flash** (`off` / `auto` / `on`), **HDR** tone mapping, **Self-Timer** (`Off`, `3s`, `5s`, `10s`), **Live Cam**, **Import Photo**, **Camera Flip** (`Front` / `Rear`), and instant **Clean PNG Export**, plus a centered recording clock (`HH:MM:SS`).
- **Unobstructed Live Viewfinder**: Responsive canvas supporting drag-and-drop image loading, mouse-wheel/bar zoom (`1×`, `1.5×`, `2×`, `3×`, `5×` with hardware optical zoom when supported by the device), double-click lens flip, and tap-to-focus with an ephemeral inline **EV** exposure slider.
- **Three Capture Modes**:
  - **PHOTO**: High-resolution clean-frame PNG capture with optional countdown timer and screen flash fill.
  - **VIDEO**: Real-time `MediaRecorder` WebM capture directly from the graded output stream with active filters, Retro-Shift, and analog overlays baked in.
  - **MOTION PHOTO**: Continuous pre-shutter ring buffer plus post-shutter burst capture for Apple Live Photo–style playable motion sequences.

### Live Horizontal Filter Carousel
- Accessible via the bottom-right three-circle filter button (`FilterCarousel`).
- Renders real live-processed thumbnails of your current camera or photo frame across **63 live filters** in **13 categories**:
  - `All`, `Original`, `Film`, `Kodak` (`Kodak Gold 200`, `Kodak Portra 400`, `Kodachrome '64`, `Kodak Tri-X 400`), `Polaroid` (`Polaroid '79`, `Polaroid SX-70`), `Vintage`, `VHS` (`VHS '87 Tracking`, `VHS Hi-Fi`, `VHS Widescreen`, `Camcorder Hi8`), `Cinematic`, `Black & White`, `Warm`, `Cool`, `Retro` (`CCD Digicam`, `PS1 '98`, `Game Boy '89`, `Mono ASCII`, `Phosphor Green`), and `Artistic` (`Watercolor`, `Comic Ink`, `Artbook Sketch`, `Double Exposure`, `Braille HD`, etc.).
- Selecting `Original` renders a clean, neutral pass-through feed; any active filter applies immediately to the live viewfinder, still captures, Motion Photos, and recorded videos.

### Optics & Darkroom Bottom Sheets
Compact translucent bottom sheets (`SwipeBottomSheet`) keep the live viewfinder visible above and support **swipe-down-to-dismiss** (touch & mouse drag), backdrop tap, or `Esc`:

- **Optics**:
  - **Lens**: Zoom magnification (`1×–8×`), Exposure (`-3` to `+3 EV`), Focus Depth (`Sharp`, `f/1.4`, `Soft`, `Tilt`), ISO Speed (`100`–`3200`), Portrait Background Blur, Fisheye Distortion, Shaped Aperture Bokeh (`circle`, `hexagon`, `star`, `heart`, `diamond`, `starburst`), and Miniature Tilt-Shift.
  - **Framing**: Analog viewfinders (`SLR Split`, `Rangefinder`, `Super 8`, `6×6`, `Clean`), Aspect Ratios (`Native`, `3:2`, `4:3`, `1:1`, `16:9`, `9:16`, `2.35:1`, `2.39:1`), Composition Grids (`Rule of Thirds`, `Golden Ratio`, `4×4`, `Aspect Frame Guides`), and IRE False Color exposure meter.
  - **Creative**: Analog Film Burn, RGB Channel Split, Kaleidoscope, Symmetry Mirror, Long Exposure Shutter integration (`1s`–`8s` or `Bulb`), and Light Trails Accumulator.
  - **Overlays**: CinemaScope Black Bars, Quartz Date Stamp (`'96`), Camcorder Timecode HUD (`Hi8`, `VHS-C`, `MiniDV`), and Custom Film Note Stamp.
  - **Capture**: Flash mode, HDR toggle, Motion Photo buffer toggle, and self-timer selector.
- **Darkroom**:
  - **Filters**: Full filter browser, **Dynamic Retro-Shift** live modulation (`Off`, `Kodachrome`, `Super 8`, `VHS Drift`, `Prism`), Camera Style profiles, and White Balance presets.
  - **Light**: Exposure, Brightness, Contrast, Highlights, Shadows, Whites, Blacks.
  - **Color**: Temperature, Tint, Saturation, Vibrance, and an **8-Band HSL Mixer** (`Red`, `Orange`, `Yellow`, `Green`, `Aqua`, `Blue`, `Purple`, `Magenta`).
  - **Detail**: Sharpness, Structure, Clarity, Texture, Dehaze, Luminance & Color Noise Reduction.
  - **FX**: ISO grain presets, Film Grain size/roughness, Optical Vignette, Halation, Light Leaks, Matte Film Fade, Atmospheric Glow, and Chromatic Aberration.
  - **Studio**: Shutter Persistence, Kelvin/Tint fine control, ASCII density/contrast/noise gate, Living Eyes gaze/blink controls, and Matrix cascade overlay.

### Camera Roll & Contact Sheet Gallery
- View captured stills, play/pause and scrub **Motion Photos**, and play back recorded **WebM video reels**.
- Download individual PNGs/WebMs or export Motion Photos as a multi-frame **Contact Strip PNG**.

---

## Keyboard & Pointer Shortcuts

| Input | Action |
| --- | --- |
| `Space` | Trigger shutter / start or stop video recording |
| `[` / `]` | Cycle backward / forward through filters |
| `G` | Toggle Rule of Thirds grid |
| `I` | Toggle IRE False Color exposure meter |
| Tap / Click viewfinder | Set focus & metering point + reveal quick EV slider |
| Double-click viewfinder | Flip Front / Rear camera lens |
| Mouse wheel on stage | Adjust zoom magnification |
| Drag & drop image | Load an image directly into the viewfinder |

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React
- **Image & Video Engine**: Custom HTML5 Canvas 2D pixel pipeline (`src/engine/`), Web `MediaDevices` (`getUserMedia`), `MediaRecorder` API, Web Audio API
- **Server / Dev Environment**: Express + TSX (`server.ts`) serving Vite middleware in development and static `dist/` in production

---

## Project Structure

```text
├── server.ts                        # Express server + Vite dev middleware
├── index.html                       # Entry HTML & viewport configuration
├── src/
│   ├── App.tsx                      # Main camera state, 60fps loop, capture & recording orchestration
│   ├── index.css                    # Tailwind CSS import, slider & scrollbar styles
│   ├── types/
│   │   └── camera.ts                # Filter catalog (63 filters / 13 categories) & camera state types
│   ├── engine/
│   │   ├── filtersAndViewfinder.ts  # Visual modes, ASCII/Braille renderers, Cinema FX, analog viewfinders
│   │   ├── colorAndGrading.ts       # Photographic styles, tonal grading, HSL mixer, Retro-Shift pass
│   │   └── demoPortrait.ts          # Built-in animated studio portrait & pupil detection
│   └── components/
│       ├── CameraTopBar.tsx         # Top toolbar (Flash, HDR, Timer, Live Cam, Import, Flip, Save, Clock)
│       ├── BottomShutterBar.tsx     # 3-mode dial (PHOTO, VIDEO, MOTION PHOTO), shutter, gallery & toggles
│       ├── FilterCarousel.tsx       # Classic horizontal live-preview filter strip & category tabs
│       ├── SwipeBottomSheet.tsx     # Reusable swipe-down-to-dismiss translucent bottom sheet
│       ├── OpticsDrawer.tsx         # Lens, Framing, Creative, Overlays & Capture controls
│       ├── DarkroomDrawer.tsx       # Filters, Light, Color, Detail, FX & Studio grading controls
│       └── GalleryModal.tsx         # Camera roll viewer, Motion Photo player & contact-strip exporter
```

---

## Getting Started

### Prerequisites
- **Node.js** 20+ (or compatible runtime with `npm`)

### Installation

```bash
npm install
```

### Run Development Server

```bash
npm run dev
```

The app runs on `http://localhost:3000`. Grant browser camera permission when prompted to use the live webcam, or test immediately with the built-in interactive studio portrait or any dropped/uploaded image.

### Typecheck & Production Build

```bash
npm run lint
npm run build
npm start
```

### Environment Variables
See `.env.example` for optional runtime configuration (`APP_URL` and `GEMINI_API_KEY` if using server-side endpoints).

---

## Android App (Offline APK & Obtainium)

The `android/` folder contains a standalone Kotlin Android app (`com.asciicam.app`) that bundles the compiled offline app directly inside the APK so the camera, 63 filters, Darkroom, Optics, Timed Burst, Long Exposure, and Gallery all run locally on your phone with **zero Wi-Fi**.

### Install & Auto-Update via Obtainium (Recommended)
1. Install **[Obtainium](https://github.com/ImranR98/Obtainium)** on your Android phone.
2. Open Obtainium and tap **Add App**.
3. Enter the GitHub repository URL:
   ```text
   https://github.com/nehan2008/Kamira
   ```
4. Leave the app source as **GitHub** (Obtainium automatically detects the latest GitHub Release and downloads `ASCII.CAM.apk`).
5. Tap **Add**, then **Install**. Obtainium will notify you and update in-place whenever a new version tag (`v*`) is released, preserving your local settings, custom presets, and saved reels.

### Direct APK Download
1. Open the repository **Releases** page: `https://github.com/nehan2008/Kamira/releases`
2. Download `ASCII.CAM.apk` from the latest release and open it on your Android device.

### Building Locally or Publishing Signed Releases
- Bundle offline web assets into `android/app/src/main/assets/public/`:
  ```bash
  npm run build:android
  ```
- Signed release APKs are built automatically by `.github/workflows/build-apk.yml` whenever a version tag (for example `v1.0.0`) is pushed, verified with `apksigner`, and attached as `ASCII.CAM.apk` to the corresponding GitHub Release.

