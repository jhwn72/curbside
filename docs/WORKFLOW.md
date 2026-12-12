# How John and Jerry work together

The short version: **own folders, own branches, small PRs, rebase often.** Git never loses committed work, so the only way to "corrupt" code is to overwrite someone's changes on `main` or edit the same file at the same time. These habits prevent both.

## Daily loop

1. Start from fresh main:
   ```bash
   git switch main && git pull
   ```
2. Make a branch for one piece of work:
   ```bash
   git switch -c jerry/first-alert-email
   ```
3. Commit often. Push your branch whenever you want a backup:
   ```bash
   git push -u origin HEAD
   ```
4. Before opening a PR, catch up with main:
   ```bash
   git fetch origin && git rebase origin/main
   ```
5. Open a PR on GitHub. The other person looks it over and merges (squash).

## Who owns what

See the table in [CLAUDE.md](../CLAUDE.md) and Jerry's guide [JERRY.md](JERRY.md). Short form: John owns everything before a match (lawsuit radar, onboarding, map, scoring, the web app, the API server). Jerry owns everything after a match (rule-change radar, help programs, "how this applies to you" text, emails and Resend). `packages/shared/` is shared and changes only in its own small PR.

## The contract between the halves

The shapes both sides use live in `packages/shared/src/types.ts` (`BusinessProfile`, `LawsuitRecord`, `RuleChange`, `Applicability`, `AlertEmailInput`, from brief sections 3.1, 4 and 5.2). John hands over a profile, a lawsuit record and a relevance score; Jerry turns it into an explanation and an email. Never hand-write lawsuit or rule records as test data (brief, section 2); test against what the real pipelines return.

## If you both use Claude Code

Each session reads `CLAUDE.md` automatically, which tells it to stay in its owner's folders and never push to `main`. Start each session by saying who you are ("I'm Jerry, working on the weekly email") so it knows which area is yours.

## If something goes wrong

- Merge conflict in your own file: fix it, `git add`, `git rebase --continue`.
- Conflict in the other person's file, or anything you're unsure about: `git rebase --abort` and message them.
- Broke main: revert the merge with a new PR (`git revert <commit>`). Never force-push main.
