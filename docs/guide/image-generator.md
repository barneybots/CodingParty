# Image generator (ComfyUI)

[← Back to the README](../../README.md)

Generate images on the canvas and let agents request images with `spacepart generate`, all on your own computer.

The image button in the toolbar (or *New image generator (ComfyUI)* in the palette, or *New image generator here* in
the canvas right-click menu) creates a
node that generates images with [ComfyUI](https://github.com/Comfy-Org/ComfyUI) running on your computer. CodingParty
only talks to it through its HTTP API (default `http://127.0.0.1:8188`, configurable in Settings → Images); no ComfyUI
code runs inside the app.

- **Starts automatically:** if ComfyUI is not running and the portable Windows version is available (the folder with
  `python_embeded` and `ComfyUI\main.py`, chosen in Settings or found in the folder where CodingParty installs it,
  `D:\`, `C:\`, your user folder, Desktop or Downloads), CodingParty starts it without a window when a generator
  appears or someone requests an image, and stops it when the app closes (freeing graphics card memory). Meanwhile the
  node shows "Starting ComfyUI…"; its output goes to `%APPDATA%\CodingParty\logs\comfyui.log`. Turn this off with
  *Start ComfyUI automatically*.
- **In the node:** write the prompt (English works best), pick the model (the `.safetensors` files in
  `ComfyUI/models/checkpoints`) and the size, and click **Generate** (or press `Ctrl+Enter`). The ⚙ button holds what to
  avoid (negative prompt), steps, CFG and seed. The new image is shown large, with a gallery of earlier images below;
  double-click opens it in the Windows image viewer. The `⋯` menu shows the file in its folder, copies the path, puts
  the image on the canvas as a file, or removes it from the gallery (the file stays on disk).
- **Agents:** connect an agent to the generator and it can generate with `spacepart generate <generator> "<prompt>"`
  (or the `spacepart_generate_image` MCP tool). The request is queued immediately; when the image is ready, the path
  reaches the agent as a `[CodingParty]` message, and a Claude Code agent can open the file and check the result before
  asking for another version. Over a read-only link, the agent sees the images in `spacepart list` but cannot generate.
- **Models by style:** each model gets a style from its file name (anime, realistic or general), shown in the node's
  list and in `spacepart list`. An agent picks one with `--modelo anime`, `--modelo realistic`, or the file name (or
  part of it); without it, the model selected in the node is used. This way the Brain sends an anime request to the
  anime model and a photo request to the realistic one. The workflow uses clip skip 2, the recommended value for anime
  models.
- **Queue:** each generator makes one image at a time; you can queue more while one is running, and **Cancel** stops
  the running one and clears the queue. Deleting the node also cancels.
- **Where images go:** `Pictures\CodingParty`, with the generator name, the date and the seed in the file name.
- **ComfyUI status** is shown in the node header (click it to check again) and in Settings, with the graphics card,
  memory and how many models it has.

For now the workflow is the standard text-to-image one (model → prompt → KSampler `dpmpp_2m` / `karras` → image),
which works with SD 1.5 and SDXL models. On cards with 6 GB or less, SD 1.5 at 512 × 512 is the fastest.
Generators are included in saved teams and scores with their settings (prompt, model, size, steps, CFG, seed), but
not their images; if the ComfyUI of the person opening them lacks the model, the first available model is used.
