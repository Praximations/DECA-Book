# The live workspace

One shared copy of the book that the whole team edits at the same time. It runs on the host's
Windows laptop: when the host starts it, everyone can get in; when the laptop is off, the
workspace is offline and nothing is lost, because every change is already on GitHub.

## For the host (one-time setup on the Windows laptop)

1. Install **Node.js** (the LTS version) from https://nodejs.org and **Git** from
   https://git-scm.com/download/win. The default options are fine for both.
2. Get the project. Open **Command Prompt**, go to the folder you want it in, and run:

```bash
git clone https://github.com/Praximations/DECA-Book
```

   A GitHub sign-in window may open. Sign in with the account that owns the project.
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

The very first start also creates a `main` branch on GitHub: the live copy. After that, on
GitHub go to **Settings → General → Default branch** and switch it to `main`, so new Claude
sessions start from the live book.

To choose your own passcode, start it once from Command Prompt:

```bash
npm run live -- --passcode your-own-passcode
```

## For everyone on the team

1. Open the link, type your name and the passcode.
2. Click anything on a page to select it. **Double-click text** to edit it; **Enter** saves.
3. When you save, everyone else's screen updates within about a second.
4. A **blue outline** means a teammate is editing that text right now. You can't edit it until
   they finish.
5. The **Team** tab shows who is here, what Claude sessions are working on, recent activity, and
   the history of the page you're on, with a **Restore this version** button.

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

## What stops people and sessions overwriting each other

- **One editor per piece of text.** While someone is typing in a text, nobody else can open it.
- **Stale-copy check.** A save only goes through if the text being replaced is still the text
  that person saw. Otherwise it's refused and nothing is overwritten.
- **Merge, or refuse.** A session's changes are merged in. If they touch the same lines as a
  newer change, the send is refused, and the session has to pull and redo it on top.
- **Page claims.** While a session holds a page, another session's changes to that page are
  refused. Claims end after two hours or when released. People in the browser can always edit.
- **Code changes wait for the host.** A session can freely change the book's content (`src/`,
  `docs/`, `book.config.json`). Anything else, such as the scripts that run on the host's
  laptop, waits in the Team tab until the host approves it with the host key.
- **Full history.** Every save is a commit on GitHub with the person's name. Any page can be
  restored to an earlier version from the Team tab.
- **Only plain formatting.** Text typed in the browser keeps bold, italic and line breaks.
  Scripts and anything else are stripped.

## Good to know

- **Changes appear on save**, not letter by letter.
- **Exports** (PDF, PowerPoint) from the Export tab run on the host laptop and need one extra
  install there: `npm i -D playwright` then `npx playwright install chromium`. Or ask a Claude
  session to export; that works without any setup.
- **School Wi-Fi** may block the tunnel. If the team link doesn't open, try a phone hotspot.
  People on the same Wi-Fi as the host can also use the "same Wi-Fi" address the window prints.
- **Security.** Anyone with the link and the passcode can edit the book, so share them only
  with the team. They cannot reach anything else on the laptop.
- **If GitHub is unreachable**, the workspace keeps working and uploads when it's back. The
  Team tab shows the GitHub status.

## Checking that it works

```bash
npm run test:live
```

This runs the whole thing against a pretend GitHub in a temp folder: two people editing at
once, two Claude sessions sending work, refused overwrites, claims, held code changes, history,
and the workspace going offline and coming back. The same test runs on Windows, macOS and Linux
on GitHub every time the workspace's code changes (see the **Actions** tab).
