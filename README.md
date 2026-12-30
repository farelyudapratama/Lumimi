<p align="center">
  <img src="assets/lumimi-logo.svg" width="128" alt="Lumimi logo">
</p>

# Lumimi

> Your Live2D friend on the desktop: she chats, moves, speaks, and stays alive while you're busy.
>
> 🇮🇩 Versi Bahasa Indonesia: [`README-ID.md`](README-ID.md).

Lumimi turns a Live2D model into a friend you can talk to. You type or speak,
she answers out loud while moving her body, and when you walk away she keeps
doing things: mumbling to herself, greeting you when you're back. Everything
runs in one small app on your own machine.

[Windows setup](#windows) · [Linux preview](#linux-preview) · [Run from source](#run-from-source)

## What makes Lumimi different

**Import your own Live2D model.** Choose a Cubism 4 or 5 model folder
containing a `.model3.json`, or import a ZIP. Lumimi discovers the rig's
available expressions and motions. The character's range of actions depends
on the assets and parameters in the model.

**Her acting follows the conversation.** Her replies aren't flat text. When she
says she's happy, her body is happy too; when she's shy, her gaze drifts away.
You can tune how expressive she is per joint group.

**Work with the Assistant.** It can read files, search code, and run commands
in a workspace. The panel asks for approval before mutating tools run unless
you have already allowed the action for the session. Review can restore
snapshots from supported file tools during that runtime.

**Talk by voice.** SuperTonic runs locally once its model is installed.
Choose **Mic** in Chat or **Talk** in Pet. **Test mic** shows the input
level without sending audio. Chat lets you edit the transcript before
sending. Pet sends the text when you stop speaking. On the default setting,
both use on-device Whisper in the browser or app webview. An optional native
Whisper build can transcribe locally through the Rust backend. The first
model download requires internet access.
Webcam mood detection processes frames on your device.

## Choose a mode

- **Chat.** Talk by text or voice, with expressions and motion in the
  Live2D stage. Optional presence and mood cues can prompt idle reactions.
- **AI VTuber.** Respond to Twitch or YouTube Live chat while acting, with an
  OBS overlay and audience chat filtering.
- **Assistant.** Use the workbench to submit tasks, review plans, and approve
  tool actions.
- **Desktop Pet.** Keep a character in a separate window with cursor and
  voice interactions. Windows has a transparent, always-on-top overlay.
  Linux preview uses a regular window by default; there is an opt-in X11 overlay.

## Use the agenda without an API

In **Chat**, type `Note buy coffee`, `Remind me to drink water in 10 minutes`,
or `Focus 25 minutes`. Type `Agenda` to see your list. Notes and reminders
stay on this device and work before you install a Live2D model. Reminders
appear while Lumimi is open. Overdue items return at the next launch.
Open the agenda to edit dates, repeat on weekdays, snooze, or mark an
item done. The focus timer pauses spontaneous greetings.

**Settings → Conversation → Chat and Pet** lets you choose **Agenda only** to stop
Companion language model calls, **Local AI** for one enabled OpenAI-compatible
server on this computer, or **Selected connections** for normal routing.
Export your agenda from **Agenda → Agenda data**. Speech recognition, speech synthesis, Assistant and VTuber
have separate settings.

Open **Memory** in Chat to add, correct or delete a memory. Pause automatic
saving to choose what gets stored yourself. Your AI provider can still use
relevant memories you saved earlier. **Copy to Agenda** opens a draft you
can edit before saving.

Choose **Greetings** to pause greetings for an hour, turn them off, or set
daily quiet hours. Reminders still appear during a pause.

Chat and Pet share a conversation until you exit the desktop app. Clearing
Chat resets that conversation and leaves your agenda and saved memories intact.

Open **Agenda → Routines and weekly summary** to schedule a morning or
evening habit. You can set a daily target and opt into routine suggestions
in Chat and Pet settings. Suggestions use the last seven days of local
completion history. You decide whether to save a reminder.

In the desktop app, **Set up local AI** checks an existing Ollama or llama.cpp
server. **Windows integration** lets you enable sign-in launch, tray
reminders and global shortcuts. Press **Ctrl + Alt + N** to save a note
without opening Chat, or **Ctrl + Alt + L** to type in Chat. With tray mode
enabled, closing the window keeps Lumimi running. Right-click its tray
icon and choose **Quit Lumimi** to stop it.

## How it works

On both platforms, Tauri runs the embedded Live2D frontend and Rust backend
in one process. Chat uses your configured AI connections.
Choose **Connect AI → Add API**, enter your provider details, then select
**Save** and **Test connection**. To edit a connection, open **Settings → Conversation**.
In advanced settings, assign roles such as Chat and Assistant or leave
the role list empty for general routing.

In Chat, press **Shift + Enter** for a new line or **Enter** to send.
Choose **Read my text aloud** to hear what you type without asking the AI
for a reply. Agenda commands still work.

Choose **Character** on the stage to edit the name, personality or background,
then select **Save character**. In **Settings → Voice**, use **Test voice**
before saving. All characters share one voice engine, and each character
has its own pitch, speed and language settings.

```mermaid
flowchart LR
    YOU["You\ntext · voice · webcam"]
    LUMI["Lumimi\none desktop process:\nLive2D stage + local server"]
    BRAIN["AI provider of your choice\nOpenAI-compatible · Gemini ·\nAnthropic · Groq"]
    MODEL["Your Live2D model\nany Cubism 4/5"]
    LIVE["Twitch · YouTube Live"]

    YOU <--> LUMI
    LUMI --> BRAIN
    LUMI --> MODEL
    LUMI --> LIVE
```

Your settings, models, sheets, and motions live in `data/` under the app's
data root. That root is beside the executable on Windows and in portable
packages; installed Linux packages use `$XDG_DATA_HOME/lumimi` (default
`~/.local/share/lumimi`). For a full migration, also copy `.agent-memory/`
and any speech models under `engines/models/` if you use them.

## Get Lumimi

### Windows

Run `Lumimi-Setup.exe` for a per-user install, or extract the Windows
portable package and open `Lumimi.exe`. To build the package yourself, use
Windows with Rust (MSVC), Visual Studio C++ Build Tools and Bun.

```bash
bun install --frozen-lockfile
bun run setup:core
bun run setup:ort     # optional: prebundle the DirectML ONNX Runtime DLLs
bun run dist
```

`bun run dist` builds `dist/Lumimi/` with `Lumimi.exe` and its `static/`
assets. If Inno Setup 6 is installed, it also builds `dist/Lumimi-Setup.exe`,
a per-user installer. The app needs WebView2. Keep the portable folder
somewhere your account can write to, since Lumimi stores data beside the
executable. The packaging build includes SuperTonic support: TTS uses GPU
acceleration (DirectML) automatically on Windows when a compatible discrete GPU is present
and falls back to CPU otherwise; the GPU runtime is downloaded automatically on
first TTS use if it is not bundled. Native Whisper requires the `engine-stt`
Cargo feature and a separate model download.
If `dist/Lumimi/` already contains your profile, use a separate checkout to
rebuild the package. Packaging refuses to replace output containing user data.

### Linux preview

Linux preview packages can be built from source or produced by the manual
preview workflow. If you have a package, choose one for your distribution
and CPU (`x86_64` or `aarch64`). On Debian/Ubuntu, install the matching `.deb`
with `sudo apt install ./NAME.deb` (replace `NAME.deb` with the actual filename)
and open **Lumimi** from the application menu. For the `.tar.gz`, extract it
into a writable folder and run `./Lumimi` from the extracted `Lumimi/` folder.
Portable users need GTK3 and WebKitGTK 4.1 available on their distribution.
Neither platform's packaged app needs Rust or Bun to run.

## Run from source

Requires [Bun](https://bun.sh) and the Rust toolchain.
For the native app on Windows, run `bun install --frozen-lockfile` followed by
`bun run desktop`. For Linux, install the system dependencies listed below first
and use the same commands.

```bash
bun install --frozen-lockfile
bun run build
bun run dev            # open http://127.0.0.1:8310 in a browser
```

The first build downloads the official Cubism Core from the Live2D CDN (their
proprietary code, under its own license, never committed).

### Experimental Linux source build

Linux support is being developed on the same Rust workspace. The native shell
builds against WebKitGTK 4.1; Windows development does not require Linux
toolchains or libraries. Linux packages are previews, not stable releases.

On Ubuntu/Debian with WebKitGTK 4.1:

```bash
sudo apt-get install build-essential pkg-config libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev libdbus-1-dev
bun install --frozen-lockfile
bun run desktop
```

For a headless backend, use `bun run dev` or
`cargo test -p live2d-core -p live2d-engine --locked` without WebKitGTK.
Pet uses native pointer sensing on a genuine X11 session and a normal window
on Wayland. The experimental composited X11 overlay is opt-in via
`LUMIMI_X11_OVERLAY=1`; click-through requires a live sensor. Linux installed launches save
user data under `$XDG_DATA_HOME/lumimi` (default `~/.local/share/lumimi`)
and read static assets separately. Set absolute `LUMIMI_APP_ROOT` /
`LUMIMI_STATIC_DIR` to override, or `LUMIMI_LAYOUT=portable` to keep
data alongside the executable; development from the repo keeps its layout.
Use `bun run setup:ort` (requires unzip) for CPU ONNX Runtime on Linux
x64/ARM64; actual ARM64 inference and audio devices still need native tests.
Chromium, Chrome and Edge discovery uses executable paths (optional
absolute `LUMIMI_BROWSER_EXECUTABLE`). See [the Linux roadmap](docs/PLAN-LINUX.md) and
[verification status](docs/STATUS-LINUX-PORT.md).

**Linux packaging (host-native, opt-in by format):**

```bash
bun run setup:core
bun run setup:ort           # optional, package runtime + notices
bun run dist                # dist/linux-<arch>/Lumimi and tar.gz + checksum
bun run dist:linux:packages # additionally build .deb (dpkg-deb + readelf)
bun run dist --stt          # optional native Whisper (cmake + LLVM/libclang)
bun run dist:linux:rpm      # additionally build Fedora-style .rpm (rpmbuild)
bun run dist:linux:appimage # additionally build AppImage (local appimagetool)
```

The portable folder must be writable; installed packages keep data in the
XDG root. The .deb installs the application launcher and system resources,
not user data. It records the binary's minimum glibc version. RPM targets Fedora-style
packages. AppImage is a thin, relocatable bundle: the host still needs compatible
GTK3, WebKitGTK 4.1 and other runtime libraries; it is not a universal static
binary. Set APPIMAGETOOL to a verified local executable (and optionally
APPIMAGE_RUNTIME_FILE to a verified matching runtime for offline assembly).
No format is automatically installed or published. Disable AppImage autostart
before moving the image. Rebuilding refuses modified manifest-backed output
and retains a backup of legacy output without a manifest. Build on the
oldest target distribution you intend to support. A package built on a newer
distribution is not guaranteed to run on older ones. Before distributing,
check Live2D SDK licensing requirements. Autostart is opt-in; notification
delivery is best-effort via notify-send (libnotify-bin) and a session D-Bus
service. Tray and global shortcuts are disabled on Linux until validated.
Linux x86-64 is locally tested in Debian 13; ARM64, Ubuntu 22.04/24.04,
Fedora and Arch have dedicated preview CI jobs, not certified support yet.
Manual matrix and artifact workflows are independent of Windows; the artifact
workflow requires an explicit redistribution-license review. musl/Alpine,
32-bit and Linux CUDA are not supported by this preview.


## Privacy, in short

- Lumimi's HTTP server listens on loopback by default.
- Webcam mood detection runs locally and keeps frames on your device.
- Microphone audio goes to a cloud STT endpoint only if you select a cloud
  STT provider. Chat text and any context used for the reply go to the
  configured AI connection.
- API keys are stored in local configuration. The settings API returns
  masked keys.

## License

| Component | License |
|---|---|
| Lumimi code | per the repo owner's terms |
| PixiJS 8 | MIT |
| Cubism Core | Live2D Proprietary, downloaded separately at build |
| Cubism Framework | Live2D Open Software License |
| Live2D models | belong to their respective creators |

## For contributors

The working guide for humans and AI agents is [`AGENTS.md`](AGENTS.md).
See the [documentation index](docs/README.md) and
[build and distribution guide](docs/BUILD-AND-DISTRIBUTION.md) for platform
requirements, package formats, and CI.

> **A note on language:** the working docs (`AGENTS.md`, `docs/`) are written in
> Indonesian — that is the maintainer's working language. English issues,
> discussions, and PRs are welcome; machine translation is perfectly fine for
> reading the docs.
