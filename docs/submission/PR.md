# Pull request for Apps2Samsung/tizen-community-packages

**Branch / file to add in your fork:** `packages/SuperSurferNow__invidious-tizen-tv.json`
(copy `docs/submission/invidious-tizen-tv.json`; change `repo` if the repository name differs)

**Title:** Add Invidious Tizen TV

**Body:**

Adds Invidious Tizen TV, a minimal anonymous YouTube search-and-watch client built on the Invidious API.

- Source: https://github.com/SuperSurferNow/invidious-tizen-tv (MIT)
- Category: streaming
- Distribution: versioned GitHub release (`v1.0.0`) with `InvidiousTV.wgt`
- No built-in content sources: it only talks to the Invidious instance the user picks. No accounts, no history.
- Targets Tizen 5.0+; plain ES5 so it should also run on older sets.
- Tested on: <TV model, Tizen version>
- Manifest validated against `packages.schema.json`.
