# 0040 — The factory gets its own Sanity project; it holds no key to the Society's

Status: Accepted (Parker, 2026-12-26, Discord: "yes to all relayed"; answer to Q-20261226-183710-3541). Updates decision 0012.

## Context

The website's content (the `production` dataset) turned out to live in the Sanity project made for the factory's testing, obs-platform-dev. The factory server held a read-only key and an Editor key to it, which went against decisions 0012 and 0036.

## Decision

- **obs-platform-dev is the Society's project**, on the paid Growth plan (decision 0035). Parker may rename it "Ozark Blues Society" (display name only). The website keeps its own Viewer key.
- **The factory uses a new free project, obs-factory-test**, with a `development` dataset and CORS for `http://localhost:3000` with credentials. Its made-up content is the only content the factory touches.
- **The factory holds no key to the Society's project.** Parker removes the factory's keys and the localhost CORS entry from it. Only Parker's own account, and the website's Viewer key, reach the Society's content.
- Parker puts the new project's ID and keys (Viewer, Editor) in the factory server's secrets file himself. They never go in the repository or on Discord.

## Consequences

- obs-factory-test starts empty. The factory seeds its `development` dataset with made-up fixtures and runs schema checks against it.
- Until the new keys are in place, the factory doesn't write to any Sanity dataset.
