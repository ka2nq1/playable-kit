---
name: push
description: Commit all changes in the current repo (including untracked and renames) and push to the remote, retrying the push on failure. Use when the user says /push, "закоміть і запуш", "запуш все".
---

# Commit everything and push

Do it in as few tool calls as possible; no builds, tests, lint or re-checks.

1. `git status --short` and `git diff --stat` (one call) to see what changed. If there is nothing to
   commit, skip to step 3 (there may still be unpushed commits).
2. `git add -A` and commit. Message: one short English line summarising the changes (in the style of
   recent `git log --oneline -5`), from the diff stat and file names — don't read whole diffs.
   If the user passed text as an argument, use it as the message. End with the attribution lines
   from the system reminder, if any. Pass the message via heredoc (`git commit -F - <<'EOF'`).
3. Push the current branch with retries (git hosting auth fails intermittently):
   ```bash
   b=$(git branch --show-current)
   for i in 1 2 3 4 5; do git push -u origin "$b" && echo PUSH_OK && break; echo "attempt $i failed"; sleep $((i*3)); done
   ```
   Use a 300000 ms timeout. If all 5 fail, show the last error and stop — never force-push.
   If the push is rejected as non-fast-forward, tell the user and ask before pulling/rebasing.
4. Reply in Ukrainian in one or two lines: commit hash + message, and whether the push went through
   (and on which attempt).
