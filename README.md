# Nyx Text Composer — After Effects CEP Panel

**Text Presets Plugin Panel** for **Adobe After Effects 2022–2026+** (`CSXS 11–14`).

## Features
- **108 Curated Text Presets** (72 Transitions + 36 Continuous Loops & FX) across 19 categories (20 filter tabs including `All`):
  - **Mask Reveal** (Mask Slide Up/Down/Left, Mask Rise Letters — with dynamic auto-sizing mask)
  - **Overshoot & Slide** (Overshoot Up/Drop, Whip From Right, Skew Slide Rush)
  - **Pop & Bounce** (Pop In Letters, Elastic Bounce, Spin & Pop, Punch Zoom Down)
  - **Fade & Tracking** (Cinematic Tracking, Tighten & Fade, Smooth Fade Wave, Random Dissolve)
  - **3D Flip & Rotate** (3D Flip X Up, 3D Swivel Y, 3D Fly From Camera, 3D Tumble Cascade)
  - **Typewriter** (Classic Typewriter, Word-By-Word Snap, Cipher Decode, Type & Stamp)
  - **Blur & Stretch** (Blur Dissolve, Motion Blur Whip, Vertical Stretch, Wide Squash Snap)
  - **Glitch & Flicker** (Neon Flicker, Digital Jitter, Cyber Scramble, Signal Lock)
  - **Loops & FX** *(36 continuous loops, stackable with IN/OUT)* — Stop-Motion Wiggle, Floating Wave, Cinematic Tracking Drift, Rhythmic Pulse, Neon Hue Cycle, Broken Neon Flicker, Shimmer Sweep, Kinetic Scale Ripple, 3D Float Sway, Impact Rumble, Gentle Pendulum, VHS Tracking Wobble, Horror Loops (Ominous Slow Creep, Haunted Letter Convulse, Boiling Decay Edges, Dying Fluorescent), plus 20 customizable physics/typography/3D/glitch/organic FX loops (Double Heartbeat, Squash & Stretch Bounce, Zero-G Orbit Float, Figure-8 Drift, Kinetic Skew Wave, Breathing Tracking, Mexican Wave Highlight, Alert Siren Pulse, Luxury Gold Gleam, Type Blink Chase, 3D Helix Wave, 3D Coin Flip Loop, 3D Breathing Tilt, Matrix Cipher Loop, Chromatic Split Pulse, Digital Slice Glitch, 8-Bit Strobe Pop, Underwater Float, Heat Haze Mirage, 16mm Film Gate Weave)
  - **Social & Captions** — Karaoke Word Highlight, Outline-to-Fill Snap, Highlighter Box Swipe, Rapid Hook Punch
  - **Mechanical & Data** — Slot-Machine Roll, Split-Flap Board, Number Counter (`$10,000` / `98%` auto-detected)
  - **Editorial & Boxes** — Center-Out Split, Auto-Boxed Title, Underline Draw, Chromatic RGB Hit
  - **Brutalist & Print** — Brutalist Hard-Snap, Ink Stamp Press, Archival Cutout, Swiss Block Wipe
  - **Sci-Fi & HUD** — Terminal Cursor Type, HUD Corner Brackets, Hologram Scanlines, Target Lock Readout
  - **Anime & Impact** — Beat Impact Slam, Cyber Tracking Jitter, Shear Slice Snap, Flash Strobe Punch
  - **Retro & VHS** — CRT Power-On, 80s Stutter Pop, VHS Tracking Wobble *(Loop FX)*, Retro Tape Bleed
  - **Luxury & Fashion** — Velvet Serif Reveal, Editorial 3D Whisper, Silk Curtain Mask, Horizon Line Reveal
  - **Kinetic Poster** — Staircase Interleave, Accordion Snap, Pendulum Swing, Domino 3D Cascade
  - **Horror & Thriller** — Creeping Dread Zoom, Possessed Twitch, Rotting Ink Decay, Analog Horror Alert, Ghostly Fog Fade, Jumpscare Slam
- **Live Animated Previews:** Hover any card (or toggle **Auto-Play**) to preview the animation in real time.
- **Draggable Timeline Markers (`In` / `Out`):** Applying an IN or OUT animation automatically adds a clean **`In`** or **`Out`** layer marker on the timeline—drag it left or right to speed up or slow down the animation visually (deletes cleanly on `Clear`, and falls back to the Effect Control slider if removed).
- **Live Effect Controls:** Every applied animation adds native sliders in **Effect Controls** (`Duration`, `Stagger %`, `Overshoot`, `Reverse Order`).
- **One-Click Clear:** Remove all Text Composer animations and masks from selected layers without touching your font, styling, or other effects.

## Installation

### Windows
1. Double-click **`Install.bat`**.
   - Enables Adobe's `PlayerDebugMode` (`CSXS.11`–`CSXS.14`), links the panel into `%APPDATA%\Adobe\CEP\extensions\com.textcomposer.panel`, and shows a confirmation popup.
2. Restart **Adobe After Effects**.
3. Open **`Window > Extensions > Nyx Text Composer`** and dock it anywhere in your workspace.

> **Reinstall or Uninstall:** Double-click **`Install.bat`** again and pick **Yes** (Reinstall) or **No** (Uninstall).

### macOS
1. Unzip the folder, then **Right-click > Open** on **`Install-Mac.command`** (if macOS says it's not executable, run `chmod +x Install-Mac.command` once in Terminal, then double-click it).
   - Enables Adobe's `PlayerDebugMode` (`CSXS.11`–`CSXS.14`), copies the panel into `~/Library/Application Support/Adobe/CEP/extensions/com.textcomposer.panel`, and shows a confirmation popup.
2. Restart **Adobe After Effects**.
3. Open **`Window > Extensions > Nyx Text Composer`**.

> **Reinstall or Uninstall:** Double-click **`Install-Mac.command`** again and choose **Reinstall** or **Uninstall**.

## Usage
1. Select one or more **Text Layers** in your active composition.
2. Browse or search presets in the **Text Composer** panel.
3. Click **IN**, **OUT**, or **BOTH** on any preset card (or click the preview box to apply **IN**).
4. Adjust timing anytime in the layer's **Effect Controls** panel (`[TC IN]` / `[TC OUT]`), or drag the layer's In/Out points on the timeline.
