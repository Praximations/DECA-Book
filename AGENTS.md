# For AI agents (Codex, Claude Code and any other)

This is a DECA written entry for Blis Farms, built as one HTML file per page and exported to PDF, PowerPoint and Canva.

**Read `CLAUDE.md` first.** Its rules apply to every agent, whatever tool you are. This file only tells you where to start.

## How to work

1. `npm install` once. Then `npm run sync -- pull` so you start from everyone's latest work.
2. `npm run book -- map` shows every page. `npm run book -- todo` shows what people asked an AI to do.
3. `npm run sync -- claim p07` for each page you will change, then edit `src/pages/*.html`.
4. `npm run all` must end with "No penalty risks found" and no overflow warnings.
5. `npm run sync -- "what changed"`, then `npm run sync -- release p07`.

## Never

- Never push to `main`, force-push or rewrite history. Only the live workspace writes `main`.
- Never invent a source, and never change a sample number without changing `docs/sample-data.md` and every page that uses it.
- Never touch `/home/user/blis` or the Blis repository. It is view only.
- Never put inline styles or new hex colours in a page. Use the classes in `src/styles/components.css`.

## More

`docs/AI.md` is the full guide: how the book is put together, how to find an element, how to do a prompt, and how to
make and place a picture.
