# Hope Play

Desktop playout, packaged for Windows and also runnable from source on macOS. Each channel has its own playlists, graphics, schedule and encoder targets, and all channels run at the same time.

See the [development plan](ROADMAP.md) for the feature roadmap.

## Start

**Windows:** run `Hope Play Setup <version>.exe`. It includes FFmpeg and the speech model.

From the source code:
- **Windows:** install Node.js, run `npm install` and `npm run ffmpeg`, then double-click `Hope Play.cmd`.
- **macOS:** install Node.js and FFmpeg (`brew install ffmpeg`), then run `npm install` and `npm start`. `npm run ffmpeg` is Windows-only (it fetches the Windows builds this project ships); FFmpeg on PATH or in `/opt/homebrew/bin` or `/usr/local/bin` is used instead. NDI, SDI (DeckLink), live capture-device inputs and in-app updates have not been set up or tested on macOS; streaming targets (RTMP/RTMPS, SRT, UDP MPEG-TS), recording and the rest of the app work the same as on Windows.

1. **Add files** to the playlist, or drop them in.
2. Open **Sections → Targets → Add target**. Choose RTMP/RTMPS, SRT, UDP MPEG-TS, NDI, SDI or a recording folder. One channel can feed several.
3. **Go on air**.
4. **Add channel** for a separate output with its own playlists and targets.

Use **Sections** in the top bar to switch the right panel between Targets, Graphics, Live, Captions, Schedule, Ads & filler, Log and Setup.

## Update Hope Play

1. Copy the new setup file to the PC and pick a quiet moment.
2. Choose **About → Update…** and select the file. The dialog names the channels that go off air.
3. Choose **Go off air and update**. Hope Play closes, installs, opens again and puts the same channels back on air.

Viewers lose the stream during the update. Channels return at what is due by the clock: playlists that follow the clock join the current programme, and other playlists skip ahead by the time the update took. Scheduled events in between are missed. Graphics shown by hand have to be shown again. End live inputs and resume paused channels first.

Leave the PC on and signed in. If the installer reports a failure, Hope Play opens again in the version that is there, returns to air and says that the update was not installed. `%APPDATA%\Hope Play\update.log` has the details. Keep the previous setup file: choosing it the same way goes back to that version.

If Hope Play does not open within 30 minutes of closing, it asks before returning to air. Version 0.9.3 and older do not have this button. Close them and run the setup file by hand once. For no interruption at all, run a second PC and switch to it first.

## Save and edit graphics

In any graphic editor, use **Add clock / day** to add a clock, the full English weekday, or both as separate editable layers. Both follow the playout PC's local time. For inline values in a text layer or ticker, use **Insert live value**. Linked ticker files can also contain `{weekday}`, `{time}` or `{time-short}`.

Open **Sections → Graphics**. Choose **Edit** to change a graphic on this channel. **Save graphic** in the editor applies your changes. Use **Save** on a graphic's card to export it to a separate `.hpgraphics` file, or **Save all** to export the channel's graphics together.

**Load graphics** opens a single graphic in the editor. Choose **Save graphic** to add it as a new copy. For multiple graphics, confirm to append the set. Existing graphics stay in place. Automatic triggers can display newly added graphics immediately.

Files include images and a snapshot of linked ticker text. To resume live text updates, edit the ticker and browse for its text file. Layer positions and sizes scale to the destination resolution. Check the result when the aspect ratio changes.

## Save and transfer targets

Hope Play saves each channel's targets automatically. To reuse a list, open **Targets** and choose **Save**. Choose a password of at least eight characters and save the `.hptargets` file. The entire file is encrypted, including stream keys and passphrases. Keep the password separately. You need it to open the file on this PC or another PC.

- **Load** replaces the selected channel's targets and restores their enabled settings.
- **Import** merges a file into the selected channel. **Copy** merges the current list into another channel. Both keep existing destinations and skip matches. Different RTMP keys or SRT stream IDs count as separate destinations.
- **Clear** removes the selected channel's targets after confirmation. It leaves saved files and other channels alone.

Review the destination channel and the listed changes before confirming. Changes to an on-air channel take effect immediately. Check recording folders and hardware names when moving a list to another PC. Video and audio encoding settings stay with the channel.

## Working with channels

**Playlists:** a channel can hold several. Add them on the left; "Playlist settings" chooses the days and time each one goes on air by itself. "At the end" chooses whether a playlist plays again, goes on to the next one with something in it (after the last comes the first), or stops.

## Playlist column

Choose **Lists** to browse playlists. The buttons under the list are icons: point at one to see its name. Click **Playlist tools** to fold them away or bring them back. The number beside each name is its place in the list. It changes when you reorder playlists and stays the same while you search. **View all** shows it too. Open a playlist and switch to **Summary** to see one pass of enabled content, daily coverage before repeats, skipped entries and group totals. **Intelligence** checks for coincident scheduled starts, active clip loops, gaps, cuts and overruns. These local checks work offline and leave the running order unchanged.

Use **Intelligence → Scan media** for a file and caption check of the open playlist. Click a result to select its entry or choose **Relink source** for missing or unreadable media. Results are a snapshot. Scan again after changing files on disk.

## Phase 8 dashboard customization

- **Themes** — Choose **Layout → Appearance**. **Standard dark blue**, **Neutral dark grey**, **High contrast** and **Light** apply to every Hope Play window on this PC. Video, level meters and what goes on air stay the same.
- **Size and spacing** — **Compact** fits more rows on the screen. **Large** gives bigger text and buttons. This is separate from the Compact workspace, which changes the arrangement.
- **Channel colors** — In **Setup**, choose a color for a channel. It appears on the channel's tab, above its monitors and in Multiview, so it is harder to operate the wrong channel. Red is left out because it means on air.
- **Channel layouts** — Save an arrangement under **Layout**, then choose it in the channel's **Setup**. It is used each time you select that channel. A channel without one keeps the current arrangement. Layouts are stored on this PC.
- **Keyboard shortcuts** — None are set at first. Choose **Layout → Keyboard shortcuts**, click an action and press the keys, or choose **Use suggested keys**: F5 Play, F6 Pause, F7 Next, F8 Take, F9 Captions, and Ctrl+1 to Ctrl+4 for the first four graphics. Point at a button to see its key.

A shortcut presses the button on screen for the selected channel. It does nothing if the channel is locked, the button is hidden or unavailable, or a dialog is open. Going on or off air by key always asks first, even when the preflight checks find nothing. Holding a key counts once. Letters and numbers need Ctrl or Alt, and do nothing while you type in a field. Keys already used by Hope Play or Windows, such as Ctrl+S, F2, F11 and Alt+1 to Alt+9, cannot be chosen. Shortcuts work in the main window only.

## Phase 7 graphics and branding

- **Templates** — In **Graphics**, press **Choose a template**. The gallery shows a preview of each design in four groups: **Lower thirds**, **Information** (breaking news, Bible verse, song words, quote, event, contact line and more), **Full screen**, and **Clocks and tickers**. Set **Accent color** to your channel's color first. Choosing a design opens it in the editor, where everything can be changed.
- **Titles** — One lower third can carry many names. Choose any design under **Lower thirds** in the template gallery except the plain **Lower third**, or insert **Title, line 1** to **line 3** in any graphic. **Show** then opens its list: add a title for each name and press **Show** beside it. Changing title fades the old one out first. The dialog can also hide each title by itself after some seconds. If you remove a title while it is visible, the graphic leaves the screen. Changes to a visible title go on air when you leave the field.
- **Announcements** — **Coming up next** appears before the end of a programme with the next title and its start time. Set how long before the end, how long it stays, and the shortest item it may appear on. **Next programme** skips ads, breaks, filler and items in the Ad or Promo category. With no programme to announce, it stays away. The times are the same forecast as Coming Up, so an overrunning live programme moves them.
- **Overlays at set times** — In the graphic editor choose **Show → At set times, again and again**. Set a time window, days, dates, how often it appears and how long it stays. A window past midnight belongs to the day it began. **Programme guide** starts with this, every 30 minutes for 15 seconds, and lists up to four coming programmes. For these and for announcements, **Hide** ends only the current showing.
- **One time only** — In **Schedule**, **Show a graphic** can choose the title and hide the graphic again after some seconds. If that title has since been removed, nothing is shown and the log says so.
- **Other channels** — **Copy** on a graphic's card copies it to other channels, sized to their picture. The copies are independent. Titles are also included in saved `.hpgraphics` files.
- **Graphics on one clip** — Press **Edit** on a clip. Under its pictures is a timeline for graphics. Drag a graphic from the list to the moment it should appear, or click it to use the picture shown. Slide it along the timeline to move it, and drag its ends to change how long it stays. The picture shows the graphics as viewers will see them, while you play and while you drag. Those that depend on the clock or on the next programme are left out there. You can also type both, choose the title, and add as many as you need. Arrow keys move the chosen one by a frame, with Shift by a second, and with Alt they change its length. **Delete** removes it. Times belong to the picture, so a new trim does not shift them. Pictures and live items have the same timeline. The playlist shows **GFX ×2** on a clip with two. **Hide** takes off the one showing now and leaves the rest. A copy in another channel starts without them. In the separate playlist editor window, graphics cannot be placed, but those already on a clip are kept.

An item set to disable or force a graphic still takes priority over all of these.

## Phase 6 broadcast safety

- **Preflight** — **Go on air** first checks the enabled targets, the media due in the next four hours, open time, the safety settings and the encoder. With no problems or warnings the channel goes on air by itself. Otherwise you see a list: **Fix** will stop something from working, **Check** deserves a look, and **Note** is advice. **Show** and **Targets** take you to the place to fix it. **Go on air anyway** is always available, and so is **Skip checks and go on air** while the checks run. To check without starting, use **Setup → Preflight check**. For RTMP targets the check only confirms that the server answers. It does not send the stream key or test whether the key is accepted. Other stream types are checked for a missing or repeated address only. Channels that go on air when the app starts, or return after a crash, are not checked.
- **Tomorrow's gaps** — **Alerts** lists time with nothing to play until the end of tomorrow, for channels that are on air or have scheduled playlists. The forecast follows loops, fixed starts, filler and timed events. It updates after an edit and every five minutes. Click a line to open the calendar. A gap found for tomorrow is also written to the event log. A forecast cannot know about files that will fail or a live programme that overruns.
- **Time on air** — While a channel is on air, the time since it went on air runs in the **Time on air** box at the bottom, beside **Play ad break now**. Point at it to see when it started. **Monitoring** shows it for every channel. It starts again from zero when the channel goes off air, or stops unexpectedly and returns.
- **Scrolls to what is playing** — When a clip starts, its playlist scrolls by itself until that clip is at the top. The list on the left does the same when another playlist starts. The order stays the same, and you can scroll away: it moves again at the next clip. While you work in the playlist, it waits about eight seconds.
- **Return to air** — If Hope Play or the PC stops while a channel is on air, the next start asks which channels should return. To skip the question, tick **Setup → Return to air without asking after a crash or power cut** for that channel. If the app stops again within two minutes of returning, it asks anyway. Playlists that follow the clock continue with what is due. Others start the interrupted item again. Hope Play must be started first: after a power cut, Windows has to sign in and open it. Closing the app normally is never treated as a crash, but restarting Windows while on air can be.
- **Emergency graphics** — In **Graphics**, add **Emergency slate**, or set any graphic to show **In an emergency**. It covers the picture while the standby video plays, and after 1.5 seconds with nothing to show on air. It leaves when the programme returns. **Show** also puts it on by hand. **Hide** does not remove it during an emergency. It changes the picture only, so the standby video is still heard.

## Phase 5 daily scheduling

These tools work on the open playlist of the selected channel. Changes to playlists can be reversed with **Undo**.

- **Timeline** — Click **Timeline** above the running order to see the day with one line per hour, from the playlist's start time. Drag a programme onto the left or right half of another to place it before or after, or onto an open gap. Select one to use **Earlier**, **Later**, **Set time**, **Edit** or **Remove**. The arrow keys select, and Alt with an arrow key moves. A diamond marks a fixed start. Those programmes cannot be dragged until you change or clear the time. The arrows at the top go to the previous and next dated playlist. Skipped entries, loops and filler are not shown.
- **Repeats** — In Timeline choose **Repeat rule**, or use **Intelligence → Repeats**, and enter the hours to keep between plays of the same file. Closer repeats turn red in Timeline and are listed in Intelligence. The check covers this day and the scheduled days around it, including clips inside blocks. Ads and pictures are not counted, and neither is a playlist that loops. Copies of a file under another name or folder count as different files. Auto-fill starts with the same number of hours, which you can change for each fill. It leaves time open when no clip fits the rule.
- **Copy to dates** — Click dates in the month, or tick weekdays and choose **Select**. A new playlist is made for each date. Empty playlists at the same start time are filled. Dates that already have programmes at that start time are kept, unless you tick **Replace**. The playlist that is playing is never replaced. A playlist with a different start time on that date stays as it is.
- **Templates** — Open a playlist you use often and choose **Templates → Save open playlist as template**. **Use** asks for dates in the same way and remembers the weekdays for next time. It makes the days once: come back to add later dates. Editing the playlist or the days afterwards does not change the template. Save again under the same name to update it. Templates belong to one channel. A break that has since been deleted is brought back with the template.

## Phase 4 media library

Open **Playlist editor → Add folder**, then **Media library**. The library searches the saved folders and their subfolders. The editor watches the current folder while you browse. On Windows the library watches its folder trees while open and refreshes after file changes settle. Choose **Refresh** to reread folders and local logs, especially on network drives where change notifications can be unreliable. Folder changes never add clips to a playlist automatically.

- Filter by name or path, category, use, resolution, duration in seconds or last-played date. **Read metadata** probes files one at a time. Duration and resolution filters start that scan as needed. Close the library to stop after the current file.
- **Repeated** means at least two enabled occurrences in the draft and channel playlists combined, including referenced blocks. **Unused** means zero such occurrences. A draft copied from a channel counts separately. These counts exclude other saved files and standalone standby settings. **Never played** means no successful playback time for that path in the available local as-run logs. These logs can include off-air playback.
- **Find duplicates** compares same-size files using SHA-256. Identical files share a group number. No files are removed. Large collections can take time to compare.
- Use **Preview** or **Filmstrip** to inspect six frames from a video. Select files across pages and choose **Add to draft**. Changes stay in the editor until sent.

### Relink a moved folder

In **Playlist editor → Relink folder**, change the current draft. In **Intelligence → Relink folder**, change playlists and blocks across the selected channel. Choose the original folder or enter a common parent, then browse for the new folder. **Preview matches** checks each corresponding relative path, including subfolders. Review the list because existing paths can also be replaced. The check verifies media compatibility and saved trims. It cannot verify that a replacement contains the intended programme.

**Relink compatible entries** leaves missing and incompatible files unchanged. One **Undo** restores all previous paths. An active decoder continues until the next start. Save any external playlist files separately to update those copies.

## Phase 3 monitoring and reports

Click **Monitoring ↗** in the bottom status bar. The dashboard shows CPU, memory, storage for app data and recording drives, and the busiest NVIDIA GPU when `nvidia-smi` is available. A dash means the reading is unavailable. Select a channel card to inspect its encoder bitrate and individual target states while keeping the current playout channel selected. The chart holds up to 30 minutes in memory, sampled about every two seconds plus connection changes, capped at 1,800 samples per channel. Restarting clears this history.

**Channel gear → Alert thresholds** sets the delay in seconds before reporting a black screen (default 5), frozen picture (15) or silence (10). Set any delay to zero to disable it. These warnings appear in Alerts, Multiview and the event log. They leave playback running. Detection samples programme brightness twice a second while on air and unpaused. Static slides or very dark scenes can trigger warnings, and moving graphics can mask an underlying freeze. The checks cover local output before encoding.

**Multiview → Open separate window** has a display picker. It prefers a secondary display when available. Click **Full screen** or press F11, then press Escape to exit.

Choose **Save daily report** in Monitoring or **Sections → Log**. Select a local date and save the printable HTML file. The report groups as-run records by log filename, using the date each entry started. It includes completed log entries, durations, playback errors and the day's event log. Today's report is a snapshot. Review media paths and event details before sharing.

## Phase 2 playout controls

Click the **gear** beside a channel preview to select that channel and open **Setup**. Unlock the channel first if its gear is disabled.

- **Preview to Programme** — Select one enabled file in Playout. When Preview has loaded, click **Take** and confirm the channel and output state. Programme starts at the clip’s saved trim point. Scrubbing Preview does not change it. Taking a clip replaces the current programme immediately and leaves the on-air switch unchanged.
- **Coming Up** — The three numbered positions below the monitors project the next starts, including selected clips, breaks and fixed switches. Hover for projected times. A live source without an end time has no predictable return. Operator actions, pauses and failures can change the forecast.
- **Countdown** — The Remaining label and color change for the final 30, 10 and 5 seconds. Paused and untimed live sources have separate labels.
- **Lock** — Select the channel, then click Lock in the top bar. The channel stays locked across restarts. Manual controls, edits and incoming editor drafts are blocked. Schedules continue, and other channels remain available. Click **Unlock** and confirm to regain control. This is an operator safeguard, not password protection.
- **Emergency standby** — In **Sections → Setup**, choose a local standby video with a duration. This is optional and configured separately for each channel. When a file cannot play, Hope Play logs the reason, starts standby and then tries the next playable item. Standby repeats if there is no next item and yields to scheduled cuts or manual commands. If standby itself fails, the engine skips it. Without standby, failed files are skipped. Check **Alerts** or **Sections → Log** for the failure. A disconnected live input still uses its own return settings.

### Relinking missing media

Right-click one file in the running order and choose **Relink source**. Alternatively use **Health → Scan → Relink** beside a missing or unreadable file. Browse to the replacement and choose whether to update just this entry or every matching file reference in this channel’s playlists and blocks. Changing a shared block affects all uses of that block.

Hope Play checks that the file can be probed, has a compatible type and fits the saved trims. It keeps the entry ID, title, timing, loop, caption and graphics settings. Captions are read beside the new media file. Relinking does not move files, interrupt an already open decoder or automatically replay a skipped clip. Use **Take** to start it now, or **Undo** to reverse the relink.

## Phase 1 playlist tools

The toolbar below **Add files** works on the main channel playlist in Playout, Compact and the Scheduling running order. A draft in the separate Playlist editor enters channel history when you send it.

| Control | What it does |
| --- | --- |
| Health | Choose the open playlist, its group or the whole channel. Click a result to select its row. |
| Daily coverage bar | Click for the start and end, uncovered intervals, cut-ins and overflow. Blue shows scheduled material, amber shows gaps and red marks interruptions or an overrun. |
| Auto-fill | Select a media folder, review the proposed count, trims and remaining time, then apply or cancel. |
| Undo and Redo | Use Ctrl+Z and Ctrl+Y or Ctrl+Shift+Z. The current session keeps 50 playlist and block edits per channel. |
| Copy and Paste | Select rows with Ctrl or Shift. Press Ctrl+C, choose the destination playlist or channel, then press Ctrl+V. Copies appear after the last focused row or at the end when there is no selection. |
| Backups | Choose a pre-edit version and a playlist. Recovery adds an independent, unscheduled copy with its referenced blocks. |

**Health checks** use FFprobe to read media metadata. They flag missing or unreadable files, invalid trims, duration changes, empty playlists, broken live or break references and missing or empty video captions. The scan excludes skipped rows and suppresses caption warnings for entries with captions explicitly disabled. It does not decode every frame or connect to live inputs.

**Coverage and auto-fill** use the playlist's start time through the same time the following day. Coverage counts enabled items once, including trims, images and block contents. Auto-fill inserts new clips before fixed starts and at the end. It reads supported files in filename order, using each once unless you tick repeat. The folder scan uses the same limits as Add files. A pass adds at most 2,000 entries. Review any time left over before airing. Resolve unknown durations, clip loops or hard cut-ins before filling. Trims only change playlist entries. The source media stays intact.

**Cross-channel copies** have new IDs. Referenced breaks are copied if needed. Unavailable live inputs are skipped and layer-specific graphic settings revert to the destination channel rules. Check the paste notification for these changes.

**History and recovery** leave encoding settings, credentials and media files alone. Undo does not reverse an external file save. Before playlist or block updates, Hope Play stores compressed snapshots under `%APPDATA%\\Hope Play\\playlist-backups` and retains 20 per channel. Recovery clears the automatic day and date assignment. Check the recovered order before scheduling it. Neither snapshots nor playlist files back up the underlying media.

## Operator workspaces

Use the workspace menu beside the Hope Play logo. Switching workspaces leaves the engines and outputs running. **Alt+1** through **Alt+9** select a channel in channel order when focus is outside a form field or dialog. Check the name above **Go on air** before operating it.

- **Playout** shows Programme and a separate Preview. Select one local clip to preview it. Preview starts muted, observes trim points during playback and falls back to a still for some unsupported formats. For files such as ProRes, DNxHR and Motion JPEG `.mov`, the sound plays normally and the picture updates about twice a second. On air they play smoothly. The programme monitor shows what the selected channel is playing.
- **Multiview** fits channels into a grid. Choose Auto, 2×2, 3×2, 3×3 or 4×4. Extra rows scroll. Click a tile to control that channel in Playout. **Open separate window** creates a read-only multiview for another display. It uses existing programme preview frames.
- **Scheduling** opens the monthly calendar. Click a scheduled playlist to edit its running order. **Calendar** returns to the month. Short and over indicators compare enabled items, fixed starts and breaks to the broadcast day. Short looping orders show that they repeat. The estimate excludes filler, unplanned live changes and separate channel events. Each playlist is measured independently.
- **Compact** reduces the space used by the monitor, channel strip and playlist rows.

Use **Layout** to hide the side panels or preview, save a named arrangement, or restore one. Drag either vertical divider, double-click to reset, or focus the divider and press Left or Right. Layout preferences are local to this PC. **Alerts** shows channel issues and recent warnings and errors from the current session. Click an entry to open that channel's log.

**Playlist groups and the 24/7 builder** — Choose **Build 24/7** and select a calendar month or an inclusive range of up to 366 days. Set the daily start time, then start empty or copy the open playlist into each day. Each date has an independent running order. January has 31 days. Choose January 1–30 for 30 playlists. Add programmes before playback and start the channel as usual. Short running orders loop when they have no fixed item times. Empty days do not take over. At the next daily boundary, playback switches to the next scheduled playlist or stops if none is available. When start times coincide, the last matching dated playlist in channel order takes priority.

**Save group** lets you select playlists and write one named `.mcgroup` file containing their schedules, running orders and referenced breaks. **Load group** appends fresh copies and enables their schedules after confirmation. Keep media at its original location. Channel outputs, live inputs and channel events are separate.

Search by playlist or group name, or use **View all** to browse in List, Table or Cards view. Clear the sidebar search to reorder playlists. Drag the vertical divider to resize the column, use the left and right arrow keys while it has focus, or double-click to reset. The app remembers your width and view.

**24-hour playlists:** in "Playlist settings", tick "Follow the PC clock" and set "Starts at" to the time the first item is planned for. Play then joins the programme that is due now, part-way through if needed. The same happens after an ad break, a live cut-in, a pause or a restart of the app. The playlist starts again from the top at that time each day. Clips you play by hand, skip or that are missing can still make it run early or late, until the next fixed start or the next day. Keep Windows set to synchronize its clock automatically.

**Graphics card:** Hope Play tests the PC when it opens and encodes on NVIDIA, AMD or Intel graphics, whichever works. NVIDIA works from driver 456.71 for H.264. Driver 570 or newer is better: it is needed for HEVC, and cards that stop at the 580 series (such as the Quadro P4000) can install it. Clips are decoded on the graphics card too when possible. If only the processor is left, the bottom bar shows "Encoding on the CPU". "Connection too slow" means the upload cannot keep up with the video bitrate, so viewers miss some video. The result of the test is at the top of the day's event log.

**Late pictures:** if a clip cannot be read or decoded in time, the last picture stays on screen without sound until the next one is ready. These count as lost frames in Monitoring, and the event log names the clip. About 1.6 seconds are kept ready for a 1080p channel at 25 fps. If it happens often, avoid making captions while on air and use 1080p copies of 4K files.

**Bitrate:** "Change bitrate" in Setup works on air. Targets stay connected and no picture or sound is lost. By default a channel also lowers its bitrate by itself when an RTMP connection cannot keep up, and raises it again in steps when it can. The bottom bar shows the lowered bitrate. All targets of a channel share one bitrate, so a recording gets the lower one too. Untick it in "Change bitrate" to keep the bitrate fixed. SRT drops late data by design, so it does not trigger this.

**Playlist editor:** the button at the top right opens a second window for preparing playlists. Media folders are on the left, a preview player on the right, and the draft in the middle with planned times, gaps and overlaps. Channels do not change until you click "Send to channel". The draft is kept when you close the window.

**Order:** drag programmes to rearrange them, or select several and drag them together. Files dropped from Windows land where the line shows. Playlists in the left column can be dragged too. Alt+Up and Alt+Down do the same from the keyboard.

**Clip controls** — Left-click a row to select it and preview the file. Ctrl-click adds individual rows and Shift-click selects a range. Right-click a selected row, or press Shift+F10, for these actions.

- **Play selected** starts immediately, plays the selection in playlist order, then continues after the last selected entry. **Enable and play selected** also restores skipped entries.
- **Skip selected** disables the entries until you enable them again. If one is playing, it advances immediately.
- **Loop clip** repeats one entry. **Loop selected together** repeats the selection as a group when playback reaches it. **Stop looping** clears that group. Fixed starts and channel schedules still apply.
- **Enable captions** uses the clip’s caption file even when the channel default is off. **Disable graphics** suppresses overlays. **Enable graphics** restores channel rules. **Choose graphics** forces individual layers on or off for that entry. **Use channel captions and graphics** clears both overrides.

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

1. `npm install`, `npm run ffmpeg` (the fixed FFmpeg version, chosen to work with older graphics cards), and put `ggml-large-v3-q5_0.bin` in `models`.
2. Unpack the NSIS 3 zip from https://nsis.sourceforge.io anywhere.
3. `node tools/build-installer.js <NSIS folder>` writes the setup file to `dist`.

The installer contains GPL builds of FFmpeg from https://www.gyan.dev/ffmpeg, with their licenses and READMEs: 8.0.1 for video, because later ones need a driver that older NVIDIA cards cannot install, 9.1 for making captions, and 4.4 to encode when the NVIDIA driver is older than 570. The setup file is not signed, so Windows warns about an unknown publisher.

## Building the macOS app

`npm install`, then `npm run ffmpeg:mac` once to fetch the FFmpeg build this bundles (a pinned, checked-by-hand static build from evermeet.cx, the same way `npm run ffmpeg` pins the Windows builds), then `npm run mac` writes two app/`.dmg` pairs to `dist`: "Hope Play (Apple Silicon)" and "Hope Play (Intel)", for arm64 and x64 Macs (Intel Macs are what most people mean by an older Mac). Pass `--arch=arm64`, `--arch=x64` or `--arch=all` to build just one or, explicitly, both; a single-arch build is named plainly, without the "(Apple Silicon)"/"(Intel)" suffix. Building for the chip the script isn't running on downloads that chip's official Electron build from GitHub and checks it against the release's own SHASUMS256.txt, and fetches the matching `@koromix/koffi-darwin-*` package, so it needs network access the first time. Either way the build renames and re-signs Electron's own build so the Dock, the menu bar and Spotlight all show "Hope Play" rather than "Electron". FFmpeg is bundled so the app works with no separate install, but that build has no Whisper support, so caption generation does not work in it (there is no public macOS build with Whisper enabled); encoding, recording and playback are unaffected. If FFmpeg is still missing at runtime (for instance running unpackaged with `npm start`), the app offers to install it with Homebrew, or points at Settings for a manual path. The app is ad-hoc signed, not notarized with an Apple Developer account, so Gatekeeper calls it "unidentified developer"; right-click it and choose Open the first time, the same way the Windows setup file is unsigned and triggers a similar warning there.

## Tests

- `npm test`: logic
- `npm run test:streams`: three channels into real RTMP, SRT and UDP receivers
- `node test/livekey.js`: live RTMP input with a stream key
- `node test/ndi.js`: NDI out and back in
- `node test/app.js`: drives the real app window
- `node test/targets.js`: checks the Sections menu, target management and graphic files in an isolated profile
- `node test/schedule.js`: timeline, repeat rule, copying to dates and templates
- `node test/update.js <NSIS folder>`: a packaged copy updates itself while on air, and survives a failed installer. It uses its own folder and settings. Add `--full` to time a full-size setup file
- `node test/late.js`: freezes the decoder of a clip on air and checks that the recording never goes black
- `node test/look.js`: themes and their contrast, sizes, channel colors and layouts, shortcuts and playlist numbers
- `node test/onair.js`: the time on air, and scrolling to the playing playlist and clip
- `node test/graphics.js`: titles, announcements, timed overlays, scheduled graphics and copying
- `node test/templates.js`: every graphic template in five picture sizes, and the gallery
- `node test/clip-graphics.js`: graphics placed on one clip by dragging, sliding and typing, and shown at their moment
- `node test/safety.js`: preflight, tomorrow's gaps, emergency graphics, and returning to air after a crash (records to a temporary folder)
- `node test/desk.js`: the playlist editor window, and sending to a channel
- `node test/trim.js`: the trim sheet, with real mouse drags
- `node test/endlist.js`: what happens at the end of a playlist
- `node test/five-monitor.js` checks five simultaneous local 320×180 recordings with moving video, black and static pictures.
- `node test/standby.js` verifies a missing file, standby and recovery using a local video recording.
- `node test/playlistfile.js` and `node test/sound.js`: playlist files, listening and the silence warning

| Folder | Contents |
| --- | --- |
| `src/engine` | Channel process: clip decoding, scheduling, graphics mixing, encoding, targets |
| `src/cg` | Draws graphics, shared by the editor and the on-air output |
| `src/main` | App process: settings, logs, file access |
| `assets` | Icon; edit the SVG files, then run `npm run icon` |
| `src/ui` | Control window and graphics editor |
| `tools` | Icon and installer builds |
