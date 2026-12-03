<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Worktree setup

If the working directory is under `.claude/worktrees/`, before doing anything else:
1. If `node_modules` is missing, run `npm install`.
2. If `.env.local` is missing, copy it from the main repo root (`../../..` from the worktree).
3. Never start the dev server on port 3000 (reserved for the main checkout). Use `npm run dev -- -p <port>` with a free port from 3001 upward.
