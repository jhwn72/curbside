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

See the table in [CLAUDE.md](../CLAUDE.md). Short form: Jerry owns email and alerts (`packages/emails/`, `apps/api/src/alerts/`), John owns the rest of the app, and `packages/shared/` is shared and changes only in its own small PR.

## The contract between the halves

Jerry's email code needs data from John's side: the business profile, matched records and the "how this applies to you" text. Those shapes are defined in `packages/shared` (`BusinessProfile`, `LawsuitRecord`, `RuleChange`, `Applicability`, from the brief sections 3.1, 4 and 5.2). Agree on them first, merge them early, and both build against them. Until real data flows, Jerry can build templates against records produced by the real pipeline or fixture recordings, never hand-written lawsuits (brief, section 2).

## If you both use Claude Code

Each session reads `CLAUDE.md` automatically, which tells it to stay in its owner's folders and never push to `main`. Start each session by saying who you are ("I'm Jerry, working on the weekly email") so it knows which area is yours.

## If something goes wrong

- Merge conflict in your own file: fix it, `git add`, `git rebase --continue`.
- Conflict in the other person's file, or anything you're unsure about: `git rebase --abort` and message them.
- Broke main: revert the merge with a new PR (`git revert <commit>`). Never force-push main.
