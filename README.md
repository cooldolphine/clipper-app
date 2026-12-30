# Clip Desk (clipper-app)

The **phone app and upload scheduler** for [`auto-clipper`](../auto-clipper). One small public repo that gives you:

- **Clip Desk**, a phone web app (GitHub Pages): paste a link, press Create, watch plain-language progress, review the best clips first, fix a clip with a tap, and schedule uploads in batches.
- A **scheduler** (GitHub Actions) that uploads queued clips to YouTube **at most once**, scheduled to the exact minute, with a pause switch and a daily limit.
- A **performance tracker** that records your results, relative to your own channel, so the AI can learn what works.

> Clips and keys are never stored in this repo. Only the schedule (titles, descriptions, tags, times) and public statistics are, and this repo is public.

---

## Contents

1. [The screens](#the-screens)
2. [Repository structure](#repository-structure)
3. [Setup](#setup)
4. [YouTube sign-in setup](#youtube-sign-in-setup)
5. [Secrets](#secrets)
6. [How scheduling works](#how-scheduling-works)
7. [Safety: pause, limit, at most once](#safety-pause-limit-at-most-once)
8. [Performance learning](#performance-learning)
9. [Security and privacy](#security-and-privacy)
10. [Tests and CI](#tests-and-ci)
11. [Troubleshooting](#troubleshooting)
12. [Updating](#updating)
13. [Changelog](#changelog)

---

## The screens

**Create.** Only what a person needs: a video link (or topics and channels), the output language, how many clips, and a preset: **Auto** (best quality), **Fast** (quick draft), **Custom**. Technical choices are not on this screen. *Custom* opens **Advanced settings** (layout, facecam, effects, captions, quality bar, sound, source quality, clip length). The app tells you how long runs usually take, from your own last runs.

**Runs.** Each working run shows six plain steps (*Downloading video, Finding strong moments, Checking context, Editing clips, Checking quality, Ready for review*), a percentage, an estimate, **Cancel run** and **Notify me when ready** (a browser notification, which works while the page stays open). Technical text is folded under *Technical details*. A failed run has *Open log* and a hint.

**Review.** Pick a finished run. Clips appear **best first**, each with a preview, a suggested title, the length, a **quality score**, and one line explaining it ("Strong reaction in the first 2 seconds"). Tap the big **▶ Play preview**: the app downloads a small copy of the clip (a few MB) and plays it right there. Three decisions: **Approve**, **Improve**, **Reject** (with Undo). **Download full quality** is a normal link: it opens GitHub (where you are signed in) and the browser saves the real clip. Any error is written on the card. *Why a link and not a button inside the app:* a web page is not allowed to download private release files from GitHub (the browser blocks it with "Failed to fetch"), so the small previews live on a `previews` branch that the app may read, and the full clip is fetched by the browser itself. If your clipper repo is **public**, the app plays and downloads the clip straight from its release link and no preview is needed. A bar at the bottom schedules all approved clips at once.

- **Improve** lists concrete fixes: start later or earlier, end earlier or later, wrong crop (whole frame, follow the face, face on top), captions are wrong, captions cover the subject, **edit the caption words yourself**, too slow, too many effects, remove the headline. It remakes just that clip from the original video; the first version stays in its run. Clips made by an older version have no saved recipe and cannot be improved.
- **Titles and descriptions** come from an AI that watched the finished clip: the first title is prefilled, the other four ideas (with the reason for each) are one tap away, the description already has the hook, credit, link and hashtags, and warnings (copyrighted music, strong language) show on the card and the sheet. The **pinned comment** has a Copy button (the app cannot post comments for you; pin it yourself after the upload).
- **Batch scheduling** suggests the next free slots from your posting times (Setup), keeps posts 90 minutes apart, warns about clashes, and lets you edit each title, description, tags and time before saving.

**Posts.** Everything scheduled, in plain states: *Waiting to upload, Uploading, Scheduled on YouTube, Published, Failed, Check YouTube Studio*, with views, likes, "how many times your usual" and average % watched when known. **Upload now, Edit, Retry, Remove.** A **Safety** card holds the pause switch and the daily limit.

**Setup.** Your GitHub connection, an optional **PIN** that encrypts the key and locks the app, your posting times and channels, and what is public.

---

## Repository structure

```
clipper-app/
├── .github/
│   ├── workflows/
│   │   ├── publish.yml        # every 15 min: upload due clips, then update performance numbers
│   │   └── ci.yml             # tests on every push
│   └── dependabot.yml
├── index.html                 # the app shell (strict content-security policy)
├── styles.css
├── js/
│   ├── main.js                # tabs, polling, actions, lock
│   ├── api.js                 # the one GitHub client
│   ├── store.js, crypto.js    # saved settings, migration, PIN-encrypted key
│   ├── manifest.js            # builds and validates the run manifest
│   ├── queue.js               # file formats, free slots, clashes, post states
│   ├── stages.js              # progress text -> six steps, estimates
│   ├── drafts.js, format.js, presets.js
│   ├── views/                 # create, advanced, runs, review, posts, setup
│   └── components/            # progress tracker, clip card, sheets
├── tests/                     # node tests (logic, screens, a walk through the app) and Python tests
├── package.json
├── privacy.html               # needed on Google's consent screen
├── publish.py                 # uploads queued clips
├── stats.py                   # performance collector
├── get_youtube_token.py       # optional helper to make the refresh token
└── README.md
```

If you also uploaded a `publish.yml` at the top level, delete it; only `.github/workflows/publish.yml` is used. The data files (`queue.json`, `status.json`, `control.json`, `performance.json`, `archive.json`) are **created automatically** the first time they are needed; you do not upload them.

---

## Setup

### 1. Repo and Pages
1. Create a **public** repo `clipper-app` and upload everything above.
2. *Settings → Pages → Deploy from a branch → `main` / `/ (root)`.* After a minute the app is at `https://<username>.github.io/clipper-app/`. Use *Add to home screen* on your phone.
3. *Settings → Actions → General → Workflow permissions → Read and write.*

### 2. The access key (one key for both repos)
*GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.* **Only select repositories:** `auto-clipper` and `clipper-app`. Permissions (apply to both):

| Permission | Level | Why |
|---|---|---|
| Actions | Read and write | Start and cancel runs, trigger the scheduler |
| Contents | **Read and write** | Read clips from releases; write `queue.json` and `control.json` |
| Commit statuses | **Read** | Live progress in the Runs tab (without it the app shows only which step the job is on) |

Set an expiry and note the date. Paste the key in **Setup**.

### 3. Connect
**Setup:** username, clipper repo (`auto-clipper`), branch (`main`), scheduler repo (`<username>/clipper-app`), the key, then **Save and test**. Optionally **protect the key with a PIN** (see [Security](#security-and-privacy)).

### 4. YouTube secrets
See the next two sections.

---

## YouTube sign-in setup

Once only. It lets the scheduler upload to **your** channel.

### A. Google Cloud
1. Create a project and enable **YouTube Data API v3**.
2. **Google Auth Platform → Branding:** app name, support and developer emails, home page `https://<username>.github.io/clipper-app/`, privacy link `https://<username>.github.io/clipper-app/privacy.html`, authorized domain `<username>.github.io` (domain only), no logo.
3. **Audience:** External, then **Publish app** so it shows **In production** (in *Testing*, tokens expire after 7 days).
4. **Clients → Create client → Web application** with redirect URI `https://developers.google.com/oauthplayground`. Save the client ID and secret.
5. **Credentials → API key**, restricted to YouTube Data API v3. This is `YT_API_KEY`.

### B. Refresh token
Open `developers.google.com/oauthplayground`, gear icon, **Use your own OAuth credentials**, scope `https://www.googleapis.com/auth/youtube.upload`, authorize with the channel's account ("Google hasn't verified this app": **Advanced → Go to ... → Allow**), **Exchange authorization code for tokens**, copy the **Refresh token** (starts with `1//`). Or run `python get_youtube_token.py` on a computer (needs a *Desktop app* client).

> The Playground shows your secret and tokens on screen: do not share screenshots, and rotate them if they leak.

### C. Optional: analytics (retention)
For average % viewed, shares and retention at 1, 3 and 10 seconds, make a **second** refresh token the same way with the scope `https://www.googleapis.com/auth/yt-analytics.readonly` and save it as `YT_ANALYTICS_REFRESH_TOKEN`. Without it, learning uses public view counts only and says so.

---

## Secrets

*Settings → Secrets and variables → Actions*, in **this** repo:

| Secret | Purpose |
|---|---|
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET` | OAuth client |
| `YT_REFRESH_TOKEN` | Upload permission |
| `CLIPPER_READ_TOKEN` | A **separate** fine-grained key: `auto-clipper` only, **Contents: Read-only**, to download clips |
| `YT_API_KEY` | Public view counts |
| `YT_ANALYTICS_REFRESH_TOKEN` | Optional, see above |

The clipper's own secrets (`YT_COOKIES`, AI keys) belong in `auto-clipper`.

---

## How scheduling works

1. Approving clips and **Schedule** writes items to `queue.json` (`{"schema_version": 2, "items": [...]}`) and starts the scheduler.
2. `publish.yml` runs **every 15 minutes** (and on **Upload now**), one run at a time.
3. `publish.py` downloads the clip from the release with `CLIPPER_READ_TOKEN` and uploads it:
   - a **future time**: uploaded as **private** with a `publishAt` time, so YouTube makes it public at that exact minute;
   - **no time** (or already past): public immediately.
4. The result goes to `status.json`. Failed items are tried up to 3 times; **Edit** or **Retry** starts fresh.
5. Finished items older than 60 days move to `archive.json`.

Vertical clips under 3 minutes become **Shorts** automatically. The release must still exist (the 10 newest runs are kept), so schedule soon after clipping.

---

## Safety: pause, limit, at most once

- **Pause all uploads** (Posts → Safety) writes `control.json`. While paused, nothing new uploads. Videos already uploaded and scheduled on YouTube **still publish at their time**; change those in YouTube Studio.
- **Most uploads per day** (0 = no limit) stops after N uploads in 24 hours; the rest wait.
- **At most once.** Before an upload starts, its item is marked *uploading* and saved to GitHub. If a run dies mid-way, the item becomes **Check YouTube Studio** after 15 minutes and is **never uploaded again automatically**; look in Studio, then tap *Retry anyway* only if the video is not there. Editing or retrying bumps the item's version, which is what allows a new upload.
- All data files are written **atomically** with a schema version. A corrupt file is set aside (`*.corrupt-<time>`) and the last backup is used, instead of crashing every run.

Automatic scheduling of clips without your approval, and hands-off posting, are **not built**. They stay locked until duplicate prevention, a kill switch and a supervised trial are proven.

---

## Performance learning

`stats.py` runs after each scheduler pass, at most every 3 hours, and writes `performance.json` (schema 2): views, likes, comments, **views per day**, **performance relative to your own median** (so a new and an old clip compare fairly), likes plus comments per 1,000 views, and, with analytics enabled, average % viewed, view duration, shares, subscribers gained and retention at 1, 3 and 10 s. Videos under a day old do not count toward your baseline. In `auto-clipper`, set the variable `PERF_URL` to the raw link of this file.

---

## Security and privacy

- **Where the key lives:** only in your phone's browser, never in a repo. Without a PIN it is plain text in that browser's storage. **With a PIN** it is encrypted (PBKDF2 + AES-GCM), exists in memory only after you unlock, and the app **locks after N minutes** unused. A PIN protects against someone picking up your phone; it does not protect a phone that is already compromised.
- **Strict content-security policy:** the app loads only its own scripts, talks only to `api.github.com`, and uses no third-party fonts or libraries.
- **Smallest permissions:** the access key covers two repos; the download key is read-only.
- **Public data:** this repo is public, so titles, descriptions, tags, times and video statistics are visible to anyone. Clips, keys and cookies never go here.
- **Remove everything:** Setup has *Remove key from this phone* and *Delete all app data*. To revoke access, delete the key at GitHub.
- Anyone with your access key can start runs and edit your repos. If a phone is lost, delete the key at GitHub.

---

## Tests and CI

```bash
npm test                                    # 49 tests: logic, every screen, and a walk through the real app
python -m unittest discover -s tests        # scheduler and statistics
```

The node tests cover: manifest rules, queue formats and free slots, progress steps, the settings migration, the PIN encryption, the GitHub client (including retries on conflict), draft titles, every screen's output and buttons, and a smoke test that loads the real `main.js` against a scripted GitHub and walks through *review → approve → schedule → queue written* and *Create → run started*. The Python tests cover at-most-once uploading (including a crash), pause, the daily limit, time conversion, migrations, atomic writes, corruption recovery and archive rotation. CI runs both.

---

## Troubleshooting

| Message or symptom | Cause and fix |
|---|---|
| `Resource not accessible by personal access token` | The key lacks permission: both repos, **Contents read and write**, **Actions read and write**. |
| `Not found. Check the repo names in Setup` | Wrong name, or the key does not include that repo. Use **Save and test**. |
| `GitHub rejected the key` | Expired or removed. Make a new one. |
| The app asks for a PIN | You set one. If you forgot it, use *Delete all app data* (the key is encrypted and cannot be recovered), then paste a new key. |
| `YouTube sign-in failed: Missing required parameter: refresh_token` | `YT_REFRESH_TOKEN` missing in **this** repo. |
| `invalid_grant` | The token expired (a *Testing* app lasts 7 days) or access was removed. Publish the app and make a new token. |
| Post says **Check YouTube Studio** | An upload was interrupted. Look in Studio; **Retry anyway** only if the video is not there. |
| Post stays *Waiting to upload* | Check the **Pause** switch and the daily limit; tap **Upload now**; read the "Publish scheduled clips" run in the Actions tab. |
| `Release run-N was not found` | Older than the 10 newest runs. Clip it again. |
| A run does not start | The app tells you which setting is invalid. Make sure both repos are updated together (the workflow inputs changed). |
| A clip will not play | Private repo: only clips from runs made **after the previews update** have a small preview (the run's `Publish previews for the app` step must be green; it creates the `previews` branch). Older clips show "No quick preview": use the download link. `Failed to fetch` means the browser blocked a direct release download; that is why previews exist. |
| Runs shows "Live progress is unavailable" | Add the permission **Commit statuses: Read** to your key (GitHub → Settings → Developer settings → Fine-grained tokens → your key → Edit). Setup → *Save and test* says "Live progress: OK" when it works. Also `auto-clipper`'s workflow needs `statuses: write` (present in the current `clip.yml`). |
| Posts shows "The scheduler failed on its last run" | Open its log and read the red line. A past cause: `Error: No file ... matched requirements.txt` from a `cache: pip` line in `publish.yml`; remove that line (the current file has none). Uploads only happen when that run is green. |
| Times are off | Times use your phone's clock and time zone. |

---

## Updating

Replace the app files (`index.html`, `styles.css`, `js/`, `package.json`, `tests/`), `publish.py`, `stats.py`, `.github/`, `privacy.html` and `README.md`. **Your existing `queue.json`, `status.json`, `performance.json`**: the update zip does not contain data files, so nothing is overwritten, and old formats are converted automatically. `control.json` is created by the app when you first save a safety setting. Then close and reopen the app. Your old settings are migrated: anything you had customised becomes the **Custom** preset. Update `auto-clipper` at the same time.

---

## Changelog

**Latest (publishing package)**
- Titles, description, tags and a pinned comment written by an AI that watched the finished clip, with alternative titles, warnings and Copy buttons.

**Previews that work in a browser**
- A web page cannot download private release files ("Failed to fetch"), so previews are read from a `previews` branch through the contents API; the full-quality clip is a normal GitHub link. A public repo plays and downloads directly.

**Product audit**
- New screens: simple Create, plain-language Runs, ranked Review with Approve / Improve / Reject, batch scheduling with suggested slots, Posts with safety controls.
- At-most-once uploads, Pause switch, daily limit, atomic versioned files, corruption recovery, archive rotation.
- Performance relative to your own median, optional analytics.
- Modular code, tests, CI, a PIN-encrypted key, a strict content-security policy, no third-party fonts.

**Before**
- Quality settings, scheduling to YouTube, performance tracker, live progress, edit and retry.
