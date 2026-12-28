# Hope Play development plan

The phases are ordered by operator workflow. Phase 1 prepares playlists before airtime. Phase 2 adds live controls and recovery. Phase 3 extends monitoring and reporting.

## Phase 1 — Playlist intelligence

Implemented. See the [operator guide](README.md#phase-1-playlist-tools).

| Feature | Operator workflow | Verification |
| --- | --- | --- |
| Playlist health check | Scan the open playlist or the channel for missing files, invalid media, bad trims, caption problems and missing dependencies. | Open a reported row directly. A scan leaves playback unchanged. |
| Daily coverage | Inspect a broadcast day from its configured start, including gaps, hard cuts and overruns. | A fixed start can show a gap even if the file durations add up to 24 hours. |
| Smart auto-fill | Choose a folder, review proposed additions, then fill gaps and the end of the day. | Preserve existing items, skip bad files and trim only new playlist entries. |
| Undo and redo | Reverse or reapply playlist edits per channel. | Preserve other channels, encoding settings and playback controls. |
| Copy and paste | Transfer selected clips between playlists or channels. | Give copies independent IDs and flag unavailable channel resources. |
| Automatic playlist backups | Browse earlier versions and recover an individual playlist as an unscheduled copy. | Survive restarts without overwriting the original or exporting channel secrets. |

## Phase 2 — Professional playout controls

Implemented in the main dashboard. See the [operator guide](README.md#phase-2-playout-controls) for setup and recovery.

- **Preview to Programme** adds an explicit Take action to the existing independent preview. Confirm the selected output before switching.
- **Coming Up** shows the next three items, including queued clips and scheduled breaks.
- **Countdown warnings** distinguish 30, 10 and 5 seconds remaining using text and color.
- **Channel lock** protects live controls and playlist changes until an operator unlocks the channel.
- **Emergency fallback** plays a configured standby video after playback failure and records the reason.

- **Relink source** repairs missing or moved media after checking the replacement and saved trims. It supports individual entries and matching references within a channel.

Verification covers a local recording through a missing source, standby and return to programme, scheduled breaks, fixed switches, operator overrides, channel isolation and relinking.

## Phase 3 — Advanced monitoring

Implemented. See the [monitoring guide](README.md#phase-3-monitoring-and-reports) for controls, retention and hardware support.

- Combine CPU, GPU, memory and disk usage with channel health in one dashboard.
- Retain per-channel bitrate and connection history.
- Add frozen-frame and black-screen detection alongside existing silence alerts, with configurable thresholds.
- Extend the separate multiview window with full-screen operation on a second display.
- Turn existing as-run and event logs into downloadable daily reports.

Verified with five simultaneous local 320×180 recording targets, moving test patterns, static and black samples, and report comparisons against as-run and event logs. Full-screen entry and exit were tested in the detached window. Physical placement on a second display and production-resolution capacity need confirmation on the broadcast workstation.

## Phase 4 — Media Library Intelligence

Implemented in the playlist editor and the channel Intelligence panel. See the [media library guide](README.md#phase-4-media-library).

- Watch the open media folder and refresh all saved folders and subfolders while the library is open.
- Search by file path, category, duration, resolution and last playback date. Identify unused files and repeated playlist entries.
- Compare same-size files by content and group exact duplicates without deleting anything.
- Preview videos using thumbnails and a six-frame filmstrip.
- Preview and apply compatible folder replacements in a draft or one channel, with one-step undo.

The editor and dashboard tests cover folder arrivals, exact copies with different names, filmstrips, metadata filtering, partial relinking, undo and isolation between channels.

## Phase 5 — Playlist Builder 2.0

Implemented in the main dashboard. See the [scheduling guide](README.md#phase-5-daily-scheduling).

- Arrange a day on an hourly timeline by dragging, with buttons or from the keyboard.
- Save a day as a template and use it again on chosen weekdays, every week or every few weeks.
- Set how far apart repeats of the same file must be. Timeline and Intelligence mark closer repeats, and Auto-fill avoids them.
- Copy the open playlist to selected dates. Existing programmes are kept unless the operator chooses to replace them.

Unit tests cover date patterns, repeats within and across days, takeovers, spacing in auto-fill, and copies. `test/schedule.js` drives the timeline, dates and templates in the real window.

## Phase 6 — Broadcast safety

Implemented. See the [safety guide](README.md#phase-6-broadcast-safety).

- Check targets, upcoming media, open time, safety settings and the encoder before a channel goes on air. The operator can always continue.
- Warn about time with nothing to play until the end of tomorrow, using the same planner that runs the channel.
- Offer to return to air after a crash or power cut, or do it unattended for chosen channels.
- Show an emergency graphic during standby or when there is no picture.

Unit tests cover the forecast, interrupted sessions and preflight rules. `test/safety.js` ends the real app abruptly while it records to a file, then checks each way back to air. A real power cut and preflight against a real streaming service have not been tested.

## Phase 7 — Graphics and branding

Implemented. See the [graphics guide](README.md#phase-7-graphics-and-branding).

- Use one lower third for a list of names, and copy graphics to other channels.
- Announce the next programme, or list the coming ones, with titles and times from the planner.
- Repeat an overlay within a time window on chosen days and dates.
- Choose a title and a length for a graphic shown by a scheduled event.
- Choose from a gallery of lower thirds, information graphics, full-screen cards, clocks and tickers, in the channel's color.
- Place graphics on one clip in its Edit sheet: drag them onto its timeline, slide them, and stretch them.

Unit tests cover the timing rules, title changes, removed titles and copies. `test/graphics.js` checks the picture and the drawn text in the real app.

## Phase 8 — Dashboard customization

Implemented. See the [customization guide](README.md#phase-8-dashboard-customization).

- Choose one of four themes, including high contrast and light, for every window.
- Make the dashboard more compact, or use larger text and buttons.
- Give each channel a color and its own saved layout.
- Choose keyboard shortcuts that respect channel locks and unavailable buttons.
- Number the playlists in the sidebar and in View all.

Unit tests cover the theme colors and the shortcut rules. `test/look.js` measures text contrast in each theme (at least 3:1), and tries the shortcuts, sizes, colors and layouts in the real app.

## Update and return to air

Implemented. See the [update guide](README.md#update-hope-play).

- Install a new version from inside the app, then put the same channels back on air without asking.
- Continue by the clock, as if the playlists had kept running.
- Stay on air if the update cannot start, and return in the old version if the installer reports a failure.

Unit tests cover where playlists continue. `test/update.js` updates a real packaged copy with two channels recording to files. Streaming services may take longer to accept the stream again, which has not been tested.

## Proposed next phases

Not started. Phase 9 comes first. The later two depend on need.

| Phase | Focus | Planned work |
| --- | --- | --- |
| 9 | Administration in the app | Operator and administrator roles, an administrator PIN with a safe way to reset it, permissions, named operators, a history of changes, and backup and restore of the whole setup |
| 10 | Remote monitoring | A view-only web page on the local network with channel status, alerts and reports. Remote control needs sign-in and encryption, and is planned separately |
| 11 | Central administration | User accounts, shared schedules and management of several Hope Play PCs from one server |

Playback and scheduled programmes must never wait for a PIN, and operators can always use the emergency graphic. The PIN prevents mistakes and casual changes. It does not protect against someone with full access to the Windows account.
