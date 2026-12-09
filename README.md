# Yoga Journey

My yoga practice tracker: log sessions, run the strength and range-of-motion timers, step up pose goal ladders, and earn XP, levels and badges on the Foundations quest. It's the same app as my Google AI Studio build, made into a phone app the way my Study app is.

It runs in the browser, works offline, and installs on my phone from **https://ey3three.github.io/Tracker/**.

## Install it on my phone

Open https://ey3three.github.io/Tracker/ in Safari (iPhone) or Chrome (Android), then choose **Share → Add to Home Screen** (iPhone) or **Install app** (Android). It opens full screen and works offline.

## Where my data lives

1. **On the device.** Every log, goal step-up and rest token saves on the phone first, so it works without signal.
2. **In a private gist.** With a GitHub token in the app (tap **Set up sync** on Today), the app syncs through one private gist, `yoga-journey.json`, the same way Study syncs. Phone and laptop see the same data. It syncs when the app opens, when it comes back to the screen, and after each change.
3. **In Notion, once a day.** The **Sync with Notion** action copies the gist into my Yoga Journey databases (Practice Logs, Pose Goals, Stats, Quests, Badges) and brings back anything I changed in Notion. Whichever side changed a log or goal last wins. Deleting in the app moves the Notion page to Trash, where I can restore it. XP, level, rest tokens, quest progress and badges are worked out with the app's own engine and written to Notion.

The first Notion sync also brings my whole practice history from Notion into the gist, so the app fills in after that run.

## One-time setup

1. **Turn on GitHub Pages.** In this repo: **Settings → Pages → Source → GitHub Actions**. Then **Actions → Test and deploy to GitHub Pages → Run workflow** (or push to `main`).
2. **Make the default branch `main`.** **Settings → General → Default branch**, so the daily Notion sync runs from `main`.
3. **GitHub token for the gist.** A classic token with only the **gist** scope. The token my Study app uses works. Put it in the app (Today → Set up sync; the app offers to reuse Study's token on the same device), and add it here as a repository secret named `GIST_TOKEN` (**Settings → Secrets and variables → Actions → New repository secret**).
4. **Notion integration.** In Notion, **Settings → Connections → Develop or manage integrations → New integration**, internal to my workspace, with **Read content**, **Update content** and **Insert content**. Copy its secret into a repository secret named `NOTION_TOKEN`.
5. **Connect the integration to the databases.** Open my [Yoga Journey page](https://app.notion.com/p/173da0eb6b0e81af8b9ad117ab202af5) in Notion, then **••• → Connections → Connect to** and pick the integration. Pages and databases under it inherit the connection. If Stats, Quests or Badges live elsewhere, connect the integration to those too.
6. **Run the first sync.** **Actions → Sync with Notion → Run workflow.** Its log lists every log and goal it created, updated or moved to Trash. If Notion refuses a database, the log says which one to connect.

## Run it on my laptop

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Tests the merge rules (newest change wins, deletions stick) |
| `npm run lint` | Type-checks the app and the sync |
| `npm run build` | Builds the app into `dist/` |
| `NOTION_TOKEN=… GIST_TOKEN=… npm run notion:sync -- --dry-run` | Shows what the Notion sync would change, without writing |

## Where the code comes from

`src/` is the AI Studio export (screens, timers, engine) with the Firebase storage replaced by `src/sync/`: device storage, the gist sync and the merge rules. `scripts/notion-sync.ts` is the daily Notion sync. When I change the app in AI Studio, export the ZIP and copy the changed screens over `src/components`, `src/engine.ts` and `src/constants.ts`.
