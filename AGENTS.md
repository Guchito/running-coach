<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Worktree setup

If the working directory is under `.claude/worktrees/`, before doing anything else:
1. If `node_modules` is missing, run `npm install`.
2. If `.env.local` is missing, copy it from the main repo root (`../../..` from the worktree).
3. Start the dev server in the background with `npm run dev -- -p <port>`, using a free port from 3001 upward (port 3000 is reserved for the main checkout). Tell the user the URL.

# Playwright

When testing in the browser with Playwright, never use real credentials. Pick the account by what you're testing:
- **Read-only checks** (viewing pages, layout): click "Explore the demo" on the sign-in page. Demo sessions can't write (`proxy.ts` blocks writes).
- **Anything that saves data:** sign in through the normal form with `TEST_USER_EMAIL` / `TEST_USER_PASSWORD` from `.env.local`. This is a throwaway account. Before testing with it, reset it to a known state with a slice of demo data:
  `NODE_OPTIONS=--no-warnings node --env-file=.env.local scripts/reset-test-account.mts`
