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

**Talk by voice.** SuperTonic runs locally once its model is installed. In
Chat, microphone input can use local browser recognition, or native Whisper
in a build compiled with that feature. You can also configure cloud speech
providers. Webcam mood detection processes frames on your device.

## Choose a mode

- **Chat.** Talk by text or push-to-talk, with expressions and motion in the
  Live2D stage. Optional presence and mood cues can prompt idle reactions.
- **AI VTuber.** Respond to Twitch or YouTube Live chat while acting, with an
  OBS overlay and audience chat filtering.
- **Assistant.** Use the workbench to submit tasks, review plans, and approve
  tool actions.
- **Desktop Pet.** Keep a transparent, always-on-top character on your
  desktop. It reacts to the cursor and touch, idles on its own, and can chat
  by voice with a compatible speech setup.

## Use the agenda without an API

In **Chat**, type `Note buy coffee`, `Remind me to drink water in 10 minutes`,
or `Focus 25 minutes`. Type `Agenda` to see your list. Notes and reminders
stay on this device and work before you install a Live2D model. Reminders
appear while Lumimi is open. Overdue items return at the next launch.
Open the agenda to edit dates, repeat on weekdays, snooze, or mark an
item done. The focus timer pauses spontaneous greetings.

**Settings → AI → Chat and Pet** lets you choose **Agenda only** to stop
Companion language model calls, **Local AI** for one enabled OpenAI-compatible
server on this computer, or **Selected connections** for normal routing.
You can also review, edit or forget memories, set quiet hours and export
your agenda. Speech recognition, speech synthesis, Assistant and VTuber
have separate settings.

Chat and Pet share a conversation until you exit the desktop app. Clearing
Chat resets that conversation and leaves your agenda and saved memories intact.

Open **Agenda → Routines and weekly summary** to schedule a morning or
evening habit. You can set a daily target and opt into routine suggestions
in Chat and Pet settings. Suggestions use the last seven days of local
completion history. You decide whether to save a reminder.

On Windows, **Set up local AI** checks an existing Ollama or llama.cpp
server. **Windows integration** lets you enable sign-in launch, tray
reminders and global shortcuts. Press **Ctrl + Alt + N** to save a note
without opening Chat, or **Ctrl + Alt + L** to type in Chat. With tray mode
enabled, closing the window keeps Lumimi running. Right-click its tray
icon and choose **Quit Lumimi** to stop it.

## How it works

The Windows app combines a Tauri shell, an embedded Live2D frontend, and a
Rust backend in `Lumimi.exe`. Chat uses your configured AI connections.
In **Settings → AI**, assign connections to roles such as chat and Assistant,
or leave their role list empty to make them eligible for general routing.

```mermaid
flowchart LR
    YOU["You\ntext · voice · webcam"]
    LUMI["Lumimi\none desktop exe:\nLive2D stage + local server"]
    BRAIN["AI provider of your choice\nOpenAI-compatible · Gemini ·\nAnthropic · Groq"]
    MODEL["Your Live2D model\nany Cubism 4/5"]
    LIVE["Twitch · YouTube Live"]

    YOU <--> LUMI
    LUMI --> BRAIN
    LUMI --> MODEL
    LUMI --> LIVE
```

Your settings, models, sheets, and motions live in `data/`. For a full
migration, also copy `.agent-memory/` if you use Assistant memory and
restore any native speech models you installed.

## Get Lumimi

Lumimi is currently available for **Windows**. The easiest way: build the
portable folder yourself once, then use or share the result.

```bash
bun install
bun run setup:core
bun run dist
```

`bun run dist` builds `dist/Lumimi/` with `Lumimi.exe` and its `static/`
assets. If Inno Setup 6 is installed, it also builds `dist/Lumimi-Setup.exe`,
a per-user installer. The app needs WebView2. Keep the portable folder
somewhere your account can write to, since Lumimi stores data beside the
executable. The packaging build includes SuperTonic support. Native Whisper
requires the `engine-stt` Cargo feature and a separate model download.

## Run from source

Requires [Bun](https://bun.sh) and the Rust toolchain.

```bash
bun install
bun run build
bun run dev            # open http://127.0.0.1:8310 in a browser
```

The first build downloads the official Cubism Core from the Live2D CDN (their
proprietary code, under its own license, never committed).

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

The working guide for humans and AI agents is in [`AGENTS.md`](AGENTS.md), with
further binding rules in [`docs/`](docs/). Read them before touching code.

> **A note on language:** the working docs (`AGENTS.md`, `docs/`) are written in
> Indonesian — that is the maintainer's working language. English issues,
> discussions, and PRs are welcome; machine translation is perfectly fine for
> reading the docs.
