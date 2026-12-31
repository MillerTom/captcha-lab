# patches

Local changes to third-party extension sources, listed per target in `patches` (paths relative to this folder).

- Format: `git diff` output with `a/` and `b/` prefixes, paths relative to the source root.
- Applied in order with `git apply` to a temporary copy, before any build. The fetched source is not modified.
- A patch belongs to the entry's pinned commit. Check it again whenever the commit changes.
