# TWOmuch

A to-do app based on mood and energy level. Capture everything, but keep today very small.

Plain HTML, CSS and JavaScript with no build step. It is an installable web app that works offline. See [docs/SPEC.md](docs/SPEC.md) for the build spec and [docs/ROADMAP.md](docs/ROADMAP.md) for milestones. Milestone 1 (capture and today) is built.

## Your data

Tasks are stored in your browser on your device. There are no accounts and nothing is sent anywhere.

- **Back up regularly.** Settings → Export saves a JSON file; Import restores it.
- If your browser is set to clear site data on exit, it will erase your tasks.

## Run it

Serve the folder over HTTP (service workers need `localhost` or HTTPS):

    python3 -m http.server 8000

Then open http://localhost:8000/. Run the tests with `npm test` (Node 20 or later, no dependencies).

## Publish

In the repository's Settings → Pages, deploy from the `main` branch root. All URLs are relative, so it works from `/<repo>/`. Open the Pages URL on the phone and use "Install app" or "Add to Home screen".
