# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Long-form novelists. Also screenwriters, planners and game masters (主持人).
They work at a desktop for long sessions: writing, building a world database, laying out a timeline, reading a relationship graph.
Primary language is Traditional Chinese. English is a secondary language, off by default.

## Product Purpose
One workbench to write, keep a world database, plan a timeline and explore relationships.
Word count only counts. There are no goals and no progress bars.

## Positioning
- Prose links into the database. A `{{mention}}` in a scene points at an entry, and the graph and timeline read the same data.
- A group shares one world across several projects. A project overrides single fields.

## Operating Context
- Desktop windows on Windows and Linux (WebKitGTK), shipped as a Tauri app. No phone or browser target.
- Narrow windows must work. As the window narrows, less important elements fold away, sidebars first. There is no single target width; the smallest usable width is decided with the author.
- Each project and each group is a local folder with a SQLite file and an assets folder. Nothing needs a network.

## Capabilities and Constraints
- Write: chapter tree, scene editor, focus and preview modes, mentions, scene snapshots with a history page.
- Database: types, entries, slots, relations and aliases, per-project field overrides, group inheritance.
- Timeline: calendars with rulesets, one timeline per calendar with a sync option, lanes, events, event links, scales from hour to year.
- Graph, overview, projects and groups, project and global settings.
- Product behavior that stays binding:
  - Every error and notice appears as one message at the right end of the status bar.
  - One primary action per view.
  - UI that cannot be operated is darkened and inert.
  - Settings never inherit. Only group-to-project inheritance exists, for database entries and timeline events.
  - Labels come in Traditional Chinese and English pairs. The secondary language is off by default.
- Motion is part of the redesign: the app gets animation. A user setting reduces motion, and every animation obeys it. The motion itself is designed later.
- Vocabulary is in `GLOSSARY.md`.
- Undecided: the smallest usable window width; whether accessibility rules (focus ring, reduced motion, semantic elements, aria labels) are binding. The author did not list them as constraints for the redesign.

## Brand Commitments
The bundled fonts stay: Noto Sans TC, Noto Serif TC and Departure Mono.
Nothing else in the current look is binding. Elements, alignment and overall design are open to replacement.

## Evidence on Hand
- `novelink-design/` holds the earlier design: `HANDOFF.md`, page mocks, screenshots, tokens and `bundle.css`. It is evidence of the old look, not a requirement.
- The app has about 8,900 frontend tests, 797 Rust tests and 16 real-window end-to-end tests.
- No user research, testimonials or metrics exist. Do not invent them.

## Product Principles
- Text and world data are one thing. Writing never leaves the database behind.
- One world, many projects. A project changes a field without copying the world.
- Say it once, in one place. Errors and notices never scatter.
- One main thing per screen.
- Traditional Chinese first.
