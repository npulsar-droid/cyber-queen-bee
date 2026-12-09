# Cyber Queen Bee — Live2D 2.5D Avatar Lab

[日本語 README はこちら (Japanese)](README.ja.md)

An interactive **Live2D-style 2.5D Cyber Queen Bee Avatar** built with zero frameworks (vanilla HTML5 Canvas, CSS, ES Modules, and Web Audio API), powered by **10 native RGBA transparent PNG layers** decomposed with **Nano Banana 3**.

<p align="center">
  <img src="assets/reference/nano_banana3_queen_bee_alpha.png" alt="Cyber Queen Bee Mascot" width="320" />
</p>

## Live Demo (GitHub Pages)

- **English (Main):** https://npulsar-droid.github.io/cyber-queen-bee/
- **Japanese (`?lang=ja`):** https://npulsar-droid.github.io/cyber-queen-bee/?lang=ja

*(You can also switch seamlessly between **EN** and **JP** anytime using the toggle in the top-right HUD.)*

## Features

- **10-Layer Native RGBA Decomposition (`alpha = 0`):** Every animated part is an independent transparent PNG calibrated in `assets/rig_manifest.json` (`Silhouette IoU = 0.941` against the original illustration).
- **2.5D Mouse Parallax & Spring Physics:** Hierarchical bone rigging (`torso` → wings, head, arms/banana; `head_base` → eyes, mouth, crown) with smooth spring follow-through, 60fps translucent cyber wing flutter, natural randomized auto-blink, and idle levitation/breathing.
- **Interactive Controls (Bottom Deck / Keyboard Shortcuts):**
  - `🗣️ Talk: ON/OFF` (`1`) — Procedural Web Audio API kawaii cyber-fairy synth voice with real-time amplitude-driven lip-sync and lively body bounce.
  - `👑 Nod / Smug Pose` (`2`) — Confident double-nod, happy crescent eyes, spring crown pop, gold/cyan diamond sparkles, and fanfare chime.
  - `🎵 Beat Dance: ON/OFF` (`3`) — 124 BPM procedural chiptune/future-bass beat loop synchronized with bounce choreography and a radial neon spectrum visualizer.
  - `🧩 Exploded Parts: ON/OFF` (`4`) — Smoothly expands the assembled avatar into a 2×5 showcase of all 10 transparent PNG layers over transparency checkerboards with Z-order badges and pixel dimensions, then snaps seamlessly back to the rigged pose.
  - `🔍 Compare` (`C`) — Side-by-side comparison between the static Nano Banana 3 original PNG and the live 60fps 10-layer 2.5D rig.

## Layer Architecture

| Z-Index | Layer ID | Part Name | Parent Bone | Dimensions |
| :---: | :--- | :--- | :--- | :---: |
| `Z10` | `wing_left` | Cyber Wing L (far translucent wing) | `torso` | `518×828` |
| `Z15` | `wing_right` | Cyber Wing R (near translucent pair) | `torso` | `813×768` |
| `Z20` | `torso` | Cyber Torso (inpainted striped body) | *(root)* | `412×434` |
| `Z30` | `head_base` | Head Helmet & Antennae (blank faceplate) | `torso` | `903×938` |
| `Z35` | `eyes_open` | Cyan Eyes (Open) | `head_base` | `881×390` |
| `Z36` | `eyes_happy` | Happy Eyes (Blink / Smug) | `head_base` | `338×86` |
| `Z37` | `mouth_closed` | Smile Mouth (Closed) | `head_base` | `454×160` |
| `Z38` | `mouth_open` | Talk Mouth (Open) | `head_base` | `736×489` |
| `Z40` | `crown` | Golden Cyber Crown | `head_base` | `1011×795` |
| `Z50` | `arms_banana` | Arms & Neon Banana | `torso` | `548×455` |

## Run Locally

No build step or dependencies required — serve the static folder with any HTTP server:

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765/ in your browser.
