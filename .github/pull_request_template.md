Closes #<!-- issue number (use "Part of #N" if the tracking issue stays open) -->

## What and why

<!-- One or two sentences: what changes for the user, and why. -->

## Changes

-

## Verified

- [ ] Format, lint, type check, unit tests and the production build pass locally
- [ ] End-to-end tests pass on the built extension, including the coexistence tests
- [ ] Loaded the build in a real browser and exercised the change on the real site

## Coexistence

- [ ] Everything drawn stays inside the extension's own host element; nothing is added to page elements
- [ ] The page is only read: no new click, key handler, media control or request interception
- [ ] A missing or rearranged page element makes the feature go quiet, not fail
- [ ] Nothing runs in a hidden tab, and nothing polls faster than once a second

## Privacy and permissions

- [ ] No new permission, host or web-accessible resource (or: approved, and listed above)
- [ ] No network request added
- [ ] Nothing new is stored beyond settings, mood and counters; no titles, channel or repository names

## Screenshots

<!-- For anything the user sees: screenshots or a short recording from the fixture pages only.
     No real accounts, channels, chats or private repositories. Delete this section otherwise. -->

## Metadata

- [ ] Title is a Conventional Commit (`feat(scope): …`, `fix(scope): …`)
- [ ] Milestone set; `type:` and `area:` labels applied (added automatically when missing)
