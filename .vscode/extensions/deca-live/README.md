# DECA Live

See your team working on the DECA book, live, inside VS Code.

- **Team panel** (the book icon with a signal above it, in the bar on the left): the page tracker, who is online,
  the Claude sessions, recent activity and the team chat. A number on the icon means new chat messages.
- **Book editor** tab: the same editor you get in the browser, next to your files.
- A **status bar** item (bottom left) shows whether you are connected. Click it to connect or to open the panel.

It shows the workspace's own pages, so it always looks the same as the link in your browser. It needs the host's
workspace to be running, like the browser does.

## Install (once)

The add-on comes with the project, in `.vscode/extensions/deca-live`. Nothing to download.

1. Open the **DECA-Book** folder in VS Code (File > Open Folder). VS Code 1.89 or newer.
2. Open the **Extensions** view (the four-squares icon on the left, or Ctrl+Shift+X / Cmd+Shift+X).
3. Type `@recommended` in its search box. Under **Workspace Recommendations** you will see **DECA Live**, marked
   "Workspace Extension". Click **Install Workspace Extension**.
4. If it asks **"Do you trust the authors of the files in this folder?"**, click **Trust Workspace & Install**.

The DECA Live icon appears in the bar on the left straight away. It is installed for this folder only, and it
stays installed when you close and reopen VS Code.

Two shortcuts you may see instead:

- A box at the bottom right asking **"Do you want to install the recommended 'DECA Live' extension from deca-book
  for this repository?"** Click **Install**. That is all.
- When you first open the folder, VS Code may ask **"Do you trust the authors of the files in this folder?"**
  (choose **Yes, I trust the authors**) or show a **Restricted Mode** bar at the top (click **Manage**, then
  **Trust**). The add-on only runs in a folder you trust.

## Connect

Click **DECA Live: offline** in the status bar (or the Connect button in the Team panel).

- **Teammates**: it finds the host's link by itself. The first time it asks for the name your team should see and the
  team passcode (ask the host). If it can't find the link, paste the one the host sent you.
- **Host**: once the workspace is running on your laptop it only asks for your name.

After that it connects by itself each time you open the folder, and reconnects when the host restarts.

## Commands (Ctrl+Shift+P / Cmd+Shift+P, then type "DECA Live")

| Command | What it does |
|---|---|
| DECA Live: Connect | Finds the workspace and signs you in. |
| DECA Live: Open the Book Editor | Opens the book editor in a tab. |
| DECA Live: Refresh / Reconnect | Reloads the panels (also the round-arrow button on the Team panel). |
| DECA Live: Get Everyone's Latest Changes | Updates the files in your folder (`node scripts/live-sync.mjs pull`). |
| DECA Live: Send My Changes | Asks what you changed, then sends your file changes to the live book. |
| DECA Live: Start the Workspace on This Computer (host) | For the host: starts the workspace in a terminal, then connects. |
| DECA Live: Sign Out | Forgets your sign-in and passcode on this computer. |

The two "changes" commands are for files you edit in VS Code. Edits made in the Book editor tab are saved straight
to the live book, like in the browser. They need Node.js and Git installed.

## Good to know

- Your passcode and sign-in are kept in your computer's password store, never in the project files.
- While you are typing inside the Team panel or the Book editor, VS Code shortcuts such as Ctrl+P don't work.
  Click anywhere outside the panel first.
- If the panel says the workspace is offline, the host's laptop is off or asleep. It reconnects by itself.

## For developers

- `extension.js`: the VS Code parts. `proxy.js`: a small helper server on 127.0.0.1 that adds your sign-in to each
  request (a frame in VS Code can't do that itself). `connect.js`: finding the link and signing in.
- `node test/proxy.test.mjs`: tests that need only Node.
- `VSCODE_EXECUTABLE=/path/to/code node test/run-vscode.mjs`: tests inside a real VS Code, against the pretend
  workspace in `test/stub-server.mjs` (on Linux without a screen, put `xvfb-run -a` in front).
