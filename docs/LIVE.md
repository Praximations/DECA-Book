# The live workspace

One shared copy of the book that the whole team edits at the same time, in the same Canva-style
editor. It runs on the host's laptop: when the host starts it, everyone can get in; when the
laptop is off, the workspace is offline and nothing is lost, because every change is already on
GitHub.

## For the host (one-time setup on the Windows laptop)

1. Install **Node.js** (the LTS version) from https://nodejs.org and **Git** from
   https://git-scm.com/download/win. The default options are fine for both.
2. Get the project. Open **Command Prompt**, go to the folder you want it in, and run:

```bash
git clone https://github.com/Praximations/DECA-Book
```

   A GitHub sign-in window may open. Sign in with the account that owns the project.
   If you already have the folder, get the newest version instead: open Command Prompt in it and
   run `git pull`.
3. On GitHub, add each teammate under **Settings → Collaborators** so their Claude sessions can
   send work.

## Starting it

1. Open the `DECA-Book` folder and double-click **Start Live Workspace.cmd**.
   - The first start installs what the book needs (about a minute) and the free Cloudflare
     tunnel tool that gives your team a link to your laptop.
   - If Windows asks whether to allow Node.js through the firewall, choose **Allow**.
2. The window prints three things:
   - **the link for your team** (it looks like `https://something.trycloudflare.com`)
   - **the team passcode**
   - **the host key**, which is only for you
3. Send your team the link and the passcode. The link is new every time you start; the
   passcode stays the same.
4. Leave the window open and keep the laptop awake. To stop, press **Ctrl+C** or close the window.

The very first start brings the `main` branch on GitHub up to this version: `main` is the live
copy from then on. After that, on GitHub go to **Settings → General → Default branch** and switch
it to `main`, so new Claude sessions start from the live book.

To choose your own passcode, start it once from Command Prompt:

```bash
npm run live -- --passcode your-own-passcode
```

On a Mac, the start is `npm install` once and then `npm run live` in Terminal, and the team link
needs `brew install cloudflared`.

## For everyone on the team

1. Open the link, type your name and the passcode.
2. Click anything on a page to select it. **Double-click text** to type in it; **Enter** saves.
   The panels on the left add text, cards, photos, charts and pages; the bar above the page
   changes what you selected. Ctrl+Z takes back your own last change.
3. When you save, everyone else's screen updates within about a second.
4. The **circles at the top** are the people who are here. Click one to jump to the page that
   person is on.
5. A **coloured outline with a name** on the page is a teammate: a solid line is what they have
   selected, a dashed line means they are typing there right now. You can't type in a text, or
   delete it, until they finish.
6. The **Team** panel (in the left bar) has three tabs:
   - **Pages**: every page with its status and who has it. Click a page to go to it, its circle
     to change the status (not started, in progress, ready for review, done), and its bubble to
     put your name on it.
   - **Team**: who is here and where, what Claude sessions are doing, anything that was not
     merged, recent activity, and the history of the page you're on with a **Restore this
     version** button.
   - **Chat**: short messages to the team. A red number on the Team button means new messages.

## Inside VS Code (optional)

The project comes with a small add-on, **DECA Live**, that puts the Team panel in VS Code's side
bar and the book editor in a tab, next to the files. It shows the workspace's own pages, so it
always matches what the link shows in a browser.

**Install it once** (nothing to download: it is in the project folder):

1. Open the **DECA-Book** folder in VS Code (File → Open Folder). VS Code 1.89 or newer.
2. If VS Code asks "Do you trust the authors of the files in this folder?", choose **Yes, I
   trust the authors**.
3. Open the **Extensions** view (Ctrl+Shift+X) and type `@recommended` in its search box. Under
   **Workspace Recommendations** you'll see **DECA Live**. Click **Install Workspace Extension**.

**Connect:** click the **DECA Live** icon in the left bar, then **Connect**.

- On the host's laptop, with the workspace running, it only asks for your name.
- On a teammate's computer it finds the current link through GitHub, then asks once for your
  name and the team passcode. If it can't find the link, paste the one the host sent.
- After that it connects by itself whenever you open the folder, and reconnects when the host
  restarts the workspace.

**Using it:**

- The side panel is the Team panel (Pages, Team, Chat). A number on the DECA Live icon means
  new chat messages.
- Click a page in the panel, or the book icon at the top of it, to open **the book editor in a
  tab**. It is the same editor as in the browser.
- Commands (Ctrl+Shift+P, then type "DECA Live"): **Connect**, **Open the Book Editor**,
  **Get Everyone's Latest Changes** and **Send My Changes** (for files you edited by hand in
  your own copy), **Start the Workspace on This Computer (host)** and **Sign Out**.

More detail is in `.vscode/extensions/deca-live/README.md`.

## For Claude sessions

A Claude session works in its own copy of the project, so it sends its work to the live book
with one command. Tell your session to read this section, or just say "use `npm run sync`".

| Command | What it does |
|---|---|
| `npm run sync -- pull` | Gets everyone's latest changes. Do this before editing. |
| `npm run sync -- claim p07 p08` | Tells everyone this session is working on those pages. |
| `npm run sync -- "what changed"` | Saves the session's changes and sends them to the live book. |
| `npm run sync -- release p07` | Gives a page back. |
| `npm run sync -- status` | Who is online, which pages are claimed, what happened to the last send. |
| `npm run sync -- name "Maya's Claude"` | The name the team sees for this session. |

The live workspace merges each send within seconds and everyone's screen updates. If the
workspace is offline, the work waits on GitHub and merges the next time the host starts it.

Sessions show up in the Team tab under **Claude sessions**, with what they last sent. A claim
marks the page "in progress" under the session's name in the page tracker, and a release marks
it "ready for review". Sessions don't see the chat.

## What stops people and sessions overwriting each other

- **One person per piece of text.** While someone is typing in a text, nobody else can open it
  or delete it.
- **Text that changed under you.** A save only goes through if the text being replaced is still
  the text that person opened. If a teammate only added or removed something above it, the save
  still lands on the right text. Otherwise it's refused, and what you typed is copied so you can
  paste it back in.
- **Layout changes on an out-of-date screen.** Moving, deleting, adding or restyling something
  is refused if someone else changed that page after your screen last refreshed. Your screen
  refreshes and you do it again.
- **Undo is your own.** Ctrl+Z only takes back your own change, and not one a teammate has
  already built on.
- **Merge, or refuse.** A session's changes are merged in. If they touch the same lines as a
  newer change, the send is refused, and the session has to pull and redo it on top.
- **Page claims.** While a session holds a page, another session's changes to that page are
  refused, and pages can't be added, moved or removed. Claims end after two hours or when
  released. People in the editor can always edit a claimed page's content.
- **Code changes wait for the host.** A session can freely change the book's content (`src/`,
  `docs/`, `book.config.json`). Anything else, such as the scripts that run on the host's
  laptop, waits in the Team tab until the host approves it with the host key.
- **Full history.** Every save is a commit on GitHub with the person's name. Any page can be
  restored to an earlier version from the Team tab.
- **Nothing that runs code.** Scripts, event code, frames and pictures from other websites are
  refused in anything typed or added.

## Good to know

- **Changes appear on save**, not letter by letter.
- **Exports** (PDF, PowerPoint) from the Download button run on the host laptop and need one
  extra install there: `npx playwright install chromium`. Or ask a Claude session to export;
  that works without any setup.
- **School Wi-Fi** may block the tunnel. If the team link doesn't open, try a phone hotspot.
  People on the same Wi-Fi as the host can also use the "same Wi-Fi" address the window prints.
- **Security.** Anyone with the link and the passcode can edit the book, so share them only
  with the team. They cannot reach anything else on the laptop.
- **Chat stays on the host's laptop** (`.live/chat.jsonl`). It is not sent to GitHub.
- **If GitHub is unreachable**, the workspace keeps working and uploads when it's back. The
  Team tab shows the GitHub status.
- **Working alone?** `npm run studio` opens the same editor for one person on their own
  computer, with no sign-in and nothing sent anywhere.

## Checking that it works

```bash
npm run test:live
```

This runs the whole thing against a pretend GitHub in a temp folder: two people editing at
once, refused overwrites, per-person undo, the page tracker and chat, two Claude sessions
sending work, claims, held code changes, history, and the workspace going offline and coming
back. The same test runs on Windows, macOS and Linux on GitHub every time the workspace's code
changes (see the **Actions** tab).
