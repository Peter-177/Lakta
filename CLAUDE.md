# Start of every session

The file below says what is done, where work stopped and what comes next. It is loaded automatically.

@PROJECT_STATUS.md

- Before continuing work, compare it with `git log --oneline -10` and `git status`. If they disagree, git is right: say so and fix the file.
- At the end of a block of work (a commit, a finished checkpoint, or stopping to wait for the owner), update `PROJECT_STATUS.md`: its date, "Where work stopped", "Done" and "Open". Keep it short.

## Knowledge graph

`graphify-out/` (not committed) holds a graph of the app, the feature 009 documents and the status file. Older specs (001 to 008) are left out.

- For questions about how code or documents connect, run `graphify query "<question>"` from this folder. Check what matters in the files themselves: the graph can be behind.
- Git hooks (`graphify hook install`) rebuild the code part in the background after a commit, checkout, merge or rebase. Their log is `~/.cache/graphify-rebuild.log`. For uncommitted changes, run `graphify update .` (code only, no cost).
- The hooks do not read changed documents. After changing documents, run `/graphify . --update`.
