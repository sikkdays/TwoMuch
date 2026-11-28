# TWOmuch build spec

## Instructions for Claude Code

- Read [GLOSSARY.md](GLOSSARY.md), [ROADMAP.md](ROADMAP.md) and `adr/` first. Use glossary terms in code and on screen.
- Build one milestone at a time. Start with milestone 1 and stop when its checks pass.
- Do not add features, notifications, streaks, overdue counts or any display of missed work.
- If this spec is silent or contradicts itself, ask before choosing.
- Confirm the items under "Proposed defaults" before building the parts they affect.

## Purpose and audience

Capture everything, but keep today very small. Alpha is for one person on an Android phone (CalyxOS). No accounts.

## Technical shape

Decided:

- Plain HTML, CSS and JavaScript. No framework, no build step.
- Installable web app that works offline, served by GitHub Pages from a public repo.
- Data stays in browser storage, behind a storage module that can be replaced. Personal data never enters the repo, including in test fixtures.

Proposed implementation (change if there is a better fit):

- ES modules; IndexedDB for storage; call `navigator.storage.persist()`.
- Web app manifest with 192 px and 512 px icons; a service worker that caches the app files and updates cleanly.
- Relative URLs throughout, because a project Pages site is served from `/<repo>/`.
- Selection rules as pure functions that take the current time as an argument, tested with `node --test`.
- Mobile-first layout.
- A README note: browser settings that clear site data on exit will erase tasks.

## Data

Proposed shape. "unset" and "none" are different for deadlines.

| Record | Fields |
|---|---|
| Task | id, text, createdAt, status (open, done, archived), deadline (unset, none, date), energy (unset, low, medium, high, any), activityType (unset, physical, creative, focused, any), emotionWords[], lastSuggested, passedDeadlineAskedFor (date) |
| Emotion map entry | word (case-insensitive), root (sad, angry, scared, joyful, surprised, peaceful, or unmapped) |
| Day | date, picks (up to 2: task id, completed), work-day override, check-in answers |
| History entry | id, kind (task, recharge), item id, text at completion, completedAt, wasHeavy |
| Recharge item | id, name, energy, activityType, addedAt, lastDone |
| Settings | recharge days (3), Heavy run (2), review size (10), last export, last review |

Rules:

- A Day runs 4 a.m. to 4 a.m. local time. Derive its date from local clock time (before 4:00 counts as the previous date), so daylight saving changes do not shift it. Deadlines follow the same Day.
- A task is unclassified when it has no deadline date, energy, activity type or emotion word (see P3 under Proposed defaults).
- A task is Heavy when any emotion word maps to sad, angry or scared. Unmapped words do not count.
- When a Day ends, delete its check-in answers and clear its unfinished Picks without recording them.

## Milestone 1: Capture and today

### Opening screen

Show quick capture, the day's Picks and Also due today. Nothing blocks capture.

### Capture and classify

- Save on text alone. Then offer a non-blocking "Classify this?" prompt. Declining means "not now" and has no consequence.
- Classifying offers emotion words, energy, activity type, and a checkbox that reveals a deadline date. Any subset may be filled. Tasks can be edited later.
- Emotion words are free text with autocomplete from the emotion map. Several are allowed.
- For an unknown word, after saving ask which of the six roots is closest. The question can be skipped. Remember the answer. Let unmapped words and existing mappings be edited in settings.
- Seed the map with the six root words, plus `anger` (angry), `fear` (scared), `joy` (joyful), `surprise` (surprised), `anxious` (scared) and `guilty` (sad). It grows from the user's answers.

### Picks and due tasks

- Up to two Picks. Choosing one or none is fine, with no warning.
- Pick straight from the brain dump. Picks are swappable without penalty.
- Due tasks (deadline today or passed) claim open slots, oldest deadline first, then oldest capture. The rest show under Also due today.
- A due Pick can be swapped out; it moves to Also due today.
- A task that becomes due after both slots are filled goes to Also due today and bumps nothing.
- A completed Pick keeps its slot for the Day.
- When a Heavy task with an unset deadline is picked, ask once whether there is a real deadline. Store "none" for no. A date can still be added later.
- The first time the app is open after a deadline's Day has ended, ask once: keep, change, remove, or let the task go. If unanswered, the task stays due. A changed date can be asked about again when it passes.

### Done, History, archive

- Any open task can be marked done. Done outside the Picks fills no slot.
- Completion can be undone until the Day ends, which removes the History entry and reopens the task.
- History lists completions only. No gaps, streaks or targets.
- Let go moves a task to the archive. Archived tasks can be restored. Nothing is let go automatically.

### Backup

- Export everything to a single versioned JSON file; import it back. Confirm before an import replaces existing data, and reject an invalid file without changing anything.
- After 14 days without an export (counted from first use if never exported), show a quiet in-app reminder.

## Milestone 2: Check-in and shortlist

### Check-in

- Three direct, individually skippable taps: energy (low, medium, high), activity type (physical, creative, focused, any), Mood (rough, okay, good).
- A skipped question applies no rule.
- Available at any time and re-runnable. A rerun never adds Pick slots or disturbs completed Picks.
- Weekdays default to work days, with a one-tap override.
- Due tasks, Picks and capture never require a check-in.

### Shortlist

About four tasks, offered when a slot is open.

Exclude:

- tasks needing more energy than reported (unset and any always match)
- Heavy tasks when Mood is rough, including those due soon

Order what remains:

1. deadline within the next three days
2. activity type matches (a preference, never a filter; unset and any match)
3. on work days, lower energy first
4. longest since last suggested

Limits: at most one Heavy task and one unclassified task. Nothing in a shortlist is pre-selected. Picking the unclassified task offers an optional classify prompt.

If few tasks qualify, show fewer and point to the brain dump. Never relax an exclusion. The user can ask for other suggestions or pick any task from the brain dump, regardless of the check-in.

Store `lastSuggested` for rotation only. Never display or count it.

Due tasks are not subject to these exclusions: they claim open slots as in milestone 1.

### Bonus items

Offered one at a time, only on request, when at least one Pick is completed, none is unfinished and no due task remains. A bonus item is a task (same exclusions as the shortlist) or a prompt to classify an unclassified task.

## Milestone 3: Recharge and tidying

### Recharge

- A recharge pool the user can add to, edit and remove from, starting with painting, meditation and journaling. Each item has an energy and an activity type.
- Items can be marked done at any time. Completions go into History.
- Show the recharge nudge, one item on its own optional line, outside the Picks, when any of these is true:
  - three days without a recharge completion (counted from when the item was added if never done)
  - two Heavy task completions in a row, across Days; a non-Heavy task or recharge completion resets the count
  - Mood is rough
- Choose an item within reported energy, preferring an activity type match, then the one done longest ago.
- Built-in low-energy item: "Look at what you've accomplished", which opens History.

### Review

- Prompt when there are 10 unclassified tasks captured since the last Review. For the first Review, count all of them.
- The Review covers every unclassified task. Each can be classified, kept or let go. Keeping has no consequence.

The recharge days, Heavy run and review size are adjustable in settings.

## Milestone 4: Home Pi and ring (not ready to build)

Design before building. Known facts:

- Target: Raspberry Pi 4 running DietPi, used for backups and a ring inbox. The phone remains the primary store.
- The Pebble app can send one webhook: an HTTPS POST, `multipart/form-data`, with custom headers, sending the recording, the transcription or both. A community receiver lists the fields `audio` (optional), `transcription` (optional), `recordedAt` (Unix ms) and `client`. Verify against the app's test event.
- Sources: https://help.repebble.com/en/articles/15724406-index-advanced-features-mcp-webhook and https://github.com/phoebejaffe/pebble-ring
- Open: HTTPS certificate, access away from home, authentication, how the app collects and de-duplicates inbox items.

## Proposed defaults

These came up while writing the spec and were not part of the design interview.

| # | Question | Proposed default |
|---|---|---|
| P1 | After you swap or remove a due Pick, can it or another due task immediately refill that slot? | No. Automatic claiming happens when a Day starts or a task becomes due, never in response to your own change. A swapped-out due task claims again the next Day. |
| P2 | What does a check-in rerun do to unfinished Picks? | They stay until you swap them; only the shortlist refreshes. |
| P3 | Does a deadline of "none" (answered, or removed) make an otherwise empty task classified? | No. "None" only records that there is no date to ask about. Removing a date sets "none". |
| P4 | Energy and activity type for the three starting recharge items? | All "any" until you set them. |
| P5 | Exact shortlist size? | Four. |
