# Agent Note: Session tags in the workspace browser

Status: implemented

English | [中文](2026-12-10-session-tags-in-the-workspace-browser.zh.md)

## Problem

The sidebar groups Sessions by folder, which answers "where did this run" but not "what is this about". Work that belongs to one topic spreads across Workspaces, and a Workspace mixes unrelated Sessions. Search matches titles, Workspace names, and message text, but it is a transient query: a user cannot keep a classification on a Session and return to it later. Pins and archives already give browsing surfaces durable registry-global Session state, and tags need the same durability.

## Decision

A Session carries free-form tags, and the browser filters every list and search by one exact tag. The tags live in the workspace registry's global state as one `{ sessionId, tags }` entry per tagged Session, beside the archive and pin sets: they are browsing metadata, not transcript content, so they stay out of the Session log and reach no model request. `setSessionTags` replaces one Session's complete set; `normalizeSessionTags` trims, drops exact duplicates, and bounds a tag to 32 Unicode code points and a Session to ten tags. The Host publishes the complete assignment set in the `workspace/follow` baseline and in a `tags` increment, and the Client model installs the newest consistent set with the same request-generation rule as pins.

The row menu's tag action opens one dialog seeded with the assignment and the tags other Sessions already use; Save writes the complete set and closes only on acceptance. The list header renders one chip per tag in use whenever any assignment exists. Picking a chip narrows the grouped, flat, and search surfaces to Sessions carrying that exact tag and drops Workspace groups left without a match; picking the active chip clears the filter. The filter is browser view state saved with grouping and ordering, not Host state, because each reader chooses what to look at. The selected New Session placeholder stays visible under a filter, since starting a Session is not tag-scoped. Assigned tags render in the Session hover card and in search-result meta, keeping the 32px row a single line.

## Alternatives considered

**A tag event in the Session log.** Tags would travel with a Session and survive export, but every tag change would rewrite a Session log, other Sessions could not read the assignment, and browsing metadata would become transcript data the model sees.

**A separate tag registry with stable ids, names, and colors.** It would let one tag be renamed once and give tags visual identity, but it needs a management surface, an id migration when a tag is merged, and a second store to keep consistent with assignments. Exact display strings are enough for the first step.

**Browser-local tag storage.** It needs no Host write, but tags would not survive another browser or profile, which is the durability the pin and archive sets already provide.

**A `#tag` query in the search field.** It would reuse existing search input, but it conflicts with content search syntax and hides the available tags: a user must remember the tag string, and a session titled `#1` would be ambiguous.

## Consequences

A tag assignment outlives the Session it names, like an archive or pin entry; readers project tags only for Sessions they still list. The complete assignment set grows with the number of tagged Sessions, so every tag mutation and baseline carries all assignments rather than one. Tag identity is the exact display string: `Bug` and `bug` are distinct tags, and case-insensitive matching is a deliberate non-goal. The active filter lives in one browser's view store, so two readers can filter differently, and a stored filter survives a reload even if no Session carries it; the bar keeps showing that tag so it stays clearable. Archived Sessions keep their tags and match the filter only where archived rows are visible.
