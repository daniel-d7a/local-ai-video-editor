- I need to understand how is that working
- I want to add some sort of progress to the speech analysis, or stream the text as it comes in.
- I need a v2 where I can add more clips together, and have it stitch them using some clean method.
- I want to be able to add graphics in various styles
- I want to add the AI director, where I can prompt the AI and it does the editing.
- exported videos have way smaller text

- I think I need to create more content, so that I know what edits I need to make to the app, or what styles do I need to add to it.

## Future Ideas / Backlog

### 1. Editing Speed & Ergonomics

- **Workflow Mode Presets in Top Bar**: One-click **1. Cut** (Transcript + Silence + AI Review), **2. Visuals** (4-Track Timeline + Diagrams + Media Bin), and **3. Polish & Export** (Captions + Audio/SFX + Export) presets so panels auto-arrange for each stage.
- **Sticky Split-Screen Layout (`>=1440px`)**: Pin the 9:16 Video Player on the left while the Transcript + AI panels scroll beside it, so the video never scrolls out of sight.
- **Keyboard Shortcuts**: `Space` (Play/Pause), `J`/`K`/`L` or `Left`/`Right` (step/seek), `C` (toggle manual cut at current word), `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` (Undo/Redo).
- **Real Audio Waveform on `Video 1`**: Draw a lightweight SVG waveform inside the `Video 1` track to see silence and retake pauses visually.

### 2. Captions & Visual Polish

- **Custom Local Font Upload + Extra Arabic/Latin Fonts**: Drop any `.ttf`/`.otf` into `assets/fonts/` (e.g., `Tajawal`, `Almarai`, `Readex Pro`, `JetBrains Mono`) and select it in both the browser preview and `libass` export.
- **Per-Word Emphasis / Pop Style**: Mark a word in the transcript as **Emphasized** (larger scale or accent color in captions + optional `pop.wav` trigger).
- **Hook / Intro Title Card Template**: Dedicated 2–3 second animated **Hook Banner** template at `t=0` for the opening sentence of a Reel.
- **AI Thumbnail / Cover Frame Picker**: Grab a frame from the video and overlay a quick BiDi title for the Instagram Reel cover.

### 3. Audio & AI Workflow

- **One-Click Audio Cleanup (FFmpeg)**: Toggleable voice polish chain (`highpass=f=80`, `afftdn` light noise reduction, `loudnorm` to `-14 LUFS`) during export.
- **Custom AI Prompt Presets**: Save reusable prompts in AI Director (e.g., _"Tech Explainer: add 1 diagram every 30s + punch-in on topic shifts"_).
- **Graceful Shutdown Hardening**: Spawn `uv` in its own process group with a `SIGTERM` handler in `worker/analyze.py` so even a hard server kill never leaves an orphan Python process or temp `.wav`.
