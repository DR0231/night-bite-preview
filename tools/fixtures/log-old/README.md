# Old Log formats, from the git history of js/log.js

Found with `git log --all -p -- js/log.js` (23 commits, 17 distinct versions, Sep 4 to Dec 8, 2026).
Each file is a real shape the Log once wrote. The trip text inside is made up for the test; the fields and their
layout copy what that version wrote. `tools/check-log-oldformats.cjs` loads each one and opens each one as a backup.

| File | Where it came from | Shape |
|---|---|---|
| stored-6120e708-samples-and-user.json | 6120e708, Sep 4, 2026 | Stored `nightbite-log-v1`: plain list. Six seeded `sample:true` trips (sample-1 to sample-6) plus user trips `user-<time>`. No `lake` field. |
| stored-7203c15d-one-sample-and-user.json | 7203c15d, Sep 8, 2026 | Stored list. One seeded sample (sample-1) plus user trips. No `lake`. |
| stored-524b67f6-user-no-lake.json | 524b67f6, Oct 22, 2026 | Stored list. Samples are no longer seeded or shown (filtered on read). User trips have no `lake`. |
| stored-32edfa9b-user-with-lake.json | 32edfa9b, Oct 24, 2026 | Stored list. User trips carry `lake`. Old trips without `lake` may sit beside them. |
| stored-trip-without-id.json | no version in the history | A stored trip with no `id` field. No version's form wrote a trip without an id, so this can only come from hand-edited or other outside data, but no version's loader rejected such rows. It is included for coverage, not because the history shows it. |
| backup-f33a2b2d-wrapped-v1.json | f33a2b2d, Nov 3, 2026 (first backup) | Backup file `{app, kind, version: 1, exported, entries}`. The first backups could still list sample trips. |
| backup-154acfab-with-trash.json | 154acfab, Dec 8, 2026 (step 3) | Backup file with a top-level `trash` list; trash trips carry `trashedAt`. |

No other field names for a trip appear in the history: every version wrote `id, sample, [lake,] date, location, bait,
species, disposition, notes`.
