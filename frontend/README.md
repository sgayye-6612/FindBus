# Frontend

Plain HTML and JavaScript. The only build step is `python frontend/build.py`.

1. Edit `app.html`, `core.js` or `planner.js`.
2. From the repository root, run `python frontend/build.py`.
3. Refresh http://localhost:8000. Restarting the server is only needed for server-side changes.

`core.js` and `planner.js` also run in Node for testing; they export their functions through `module.exports`.

## Timetable snapshot

`node frontend/tools/snapshot.cjs tgsrtc` downloads the TGSRTC timetable and the Hyderabad Metro timetable, joins them and writes `server/static/data/tgsrtc.json.gz`. The app loads this from the server first and falls back to the original timetable files when there is no server.
