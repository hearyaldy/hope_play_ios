# Hope Play

Desktop playout, packaged for Windows and also runnable from source on macOS. Each channel has its own playlists, graphics, schedule and encoder targets, and all channels run at the same time.

## Start

**Windows:** run `Hope Play Setup <version>.exe`. It includes FFmpeg and the speech model.

From the source code:
- **Windows:** install Node.js and FFmpeg (`winget install Gyan.FFmpeg`), then double-click `Hope Play.cmd`.
- **macOS:** install Node.js and FFmpeg (`brew install ffmpeg`), then run `npm install && npm start`. NDI and SDI (DeckLink) have not been set up or tested on macOS; streaming targets (RTMP/RTMPS, SRT, UDP MPEG-TS) and recording work the same as on Windows.

1. **Add files** to the playlist, or drop them in.
2. **Targets > Add target**: RTMP/RTMPS, SRT, UDP MPEG-TS, NDI, SDI or a recording folder. One channel can feed several.
3. **Go on air**.
4. **Add channel** for a separate output with its own playlists and targets.

**Playlists:** a channel can hold several. Add them on the left; "Playlist settings" chooses the days and time each one goes on air by itself. "At the end" chooses whether a playlist plays again, goes on to the next one with something in it (after the last comes the first), or stops.

**Playlist editor:** the button at the top right opens a second window for preparing playlists. Media folders are on the left, a preview player on the right, and the draft in the middle with planned times, gaps and overlaps. Channels do not change until you click "Send to channel". The draft is kept when you close the window.

**Order:** drag programmes to rearrange them, or select several and drag them together. Files dropped from Windows land where the line shows. Playlists in the left column can be dragged too. Alt+Up and Alt+Down do the same from the keyboard.

**Trimming:** Edit (or double-click) on a video opens a sheet from the bottom. Drag the left handle to set the start and the right one to set the end. For exact cuts use the frame and second buttons, the arrow keys, or "Start here" and "End here" while watching. The file itself is never changed.

**Listening:** the speaker on a channel plays it on this PC only; Ctrl+click adds a second channel. Volume is at the top right and the output is in Settings. A channel turns red after 10 seconds on air without sound, except while paused.

**Playlist files:** Open loads a saved `.mcpl` (or `.m3u`) as its own playlist. Save (Ctrl+S) writes back to the same file, Save as makes a copy, and Import adds a file's items to the open playlist.

**Captions:** an `.srt` or `.vtt` file with the video's name, in the same folder, is shown when captions are on for the channel. The Captions tab can also make English captions from speech (Whisper, offline). It writes `name.en.srt` beside the video and translates other languages to English. It needs `ggml-large-v3-q5_0.bin` from https://huggingface.co/ggerganov/whisper.cpp in the `models` folder. Live inputs are not captioned.

**Receiving from OBS:** Live > Add live input, tick "Receive", Stream URL `rtmp://0.0.0.0:1935/live`, and choose a stream key. In OBS use `rtmp://<this PC's address>:1935/live` and the same key. Each receiving input needs its own port. Windows Firewall must allow FFmpeg.

## How it works

- Every channel is a separate process, and every streaming target has its own sender process. If one fails, it restarts without touching the others.
- A channel is encoded once and shared by its streaming targets, so they all get the same bitrate. NDI and SDI get uncompressed frames.
- Settings and playlists: `%APPDATA%\Hope Play\playout.json`. Stream keys are encrypted with Windows. As-run lists and event logs are in the `logs` folder beside it.

## Extra setup

- **NDI**: install the NDI 6 Tools or Runtime from https://ndi.video.
- **SDI**: needs a DeckLink card, the Blackmagic Desktop Video driver, and an FFmpeg build with DeckLink support. Set that FFmpeg in Settings. The picture size and frame rate must be a mode your card supports. Output is progressive only.

## Building the installer

1. `npm install`, and put `ggml-large-v3-q5_0.bin` in `models`.
2. Unpack the NSIS 3 zip from https://nsis.sourceforge.io anywhere.
3. `node tools/build-installer.js <NSIS folder>` writes the setup file to `dist`.

The installer contains the GPL build of FFmpeg from https://www.gyan.dev/ffmpeg, with its license and README. The setup file is not signed, so Windows warns about an unknown publisher.

## Tests

- `npm test`: logic
- `npm run test:streams`: three channels into real RTMP, SRT and UDP receivers
- `node test/livekey.js`: live RTMP input with a stream key
- `node test/ndi.js`: NDI out and back in
- `node test/app.js`: drives the real app window
- `node test/desk.js`: the playlist editor window, and sending to a channel
- `node test/trim.js`: the trim sheet, with real mouse drags
- `node test/endlist.js`: what happens at the end of a playlist
- `node test/playlistfile.js` and `node test/sound.js`: playlist files, listening and the silence warning

| Folder | Contents |
| --- | --- |
| `src/engine` | Channel process: clip decoding, scheduling, graphics mixing, encoding, targets |
| `src/cg` | Draws graphics, shared by the editor and the on-air output |
| `src/main` | App process: settings, logs, file access |
| `assets` | Icon; edit the SVG files, then run `npm run icon` |
| `src/ui` | Control window and graphics editor |
| `tools` | Icon and installer builds |
