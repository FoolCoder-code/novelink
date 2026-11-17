---
name: Novelink
description: A desktop writing workbench set like a record-label catalogue: flat, inked, square, with every entry on its line.
colors:
  bg-day: "#eceff2"
  panel-day: "#f6f7f9"
  ink-day: "#14161a"
  sub-day: "#5b626c"
  line-day: "#b9bfc7"
  line-soft-day: "#d5d9df"
  primary-day: "#d4382a"
  primary-hover-day: "#bf2f22"
  danger-day: "#b3261e"
  bg-catalogue: "#15171b"
  panel-catalogue: "#1a1d22"
  ink-catalogue: "#e8e8e6"
  sub-catalogue: "#a8adb5"
  line-catalogue: "#3a3f47"
  line-soft-catalogue: "#2a2e35"
  selected-day: "#f2e3dd"
  selected-ink-day: "#a8432a"
  selected-catalogue: "#35261f"
  selected-ink-catalogue: "#d97757"
  primary-catalogue: "#f2b134"
  primary-hover-catalogue: "#f6c25c"
  danger-catalogue: "#f2877f"
  lane-red: "#e8483a"
  lane-blue: "#3f7bf0"
  lane-amber: "#b87a00"
typography:
  body:
    fontFamily: "Noto Sans TC, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: "Noto Sans TC, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1
  title:
    fontFamily: "Noto Sans TC, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.3
  event-name:
    fontFamily: "Noto Sans TC, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
  axis-label:
    fontFamily: "Departure Mono, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.3
  date:
    fontFamily: "Departure Mono, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.3
rounded:
  sm: "2px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary-day}"
    textColor: "#ffffff"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover-day}"
  button-secondary:
    backgroundColor: "{colors.bg-day}"
    textColor: "{colors.ink-day}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "32px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-day}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "32px"
  icon-button:
    textColor: "{colors.ink-day}"
    rounded: "{rounded.sm}"
    size: "32px"
  input:
    backgroundColor: "{colors.panel-day}"
    textColor: "{colors.ink-day}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "32px"
  tab:
    textColor: "{colors.ink-day}"
    typography: "{typography.control}"
    padding: "0 16px"
    height: "30px"
  tab-selected:
    backgroundColor: "{colors.selected-day}"
    textColor: "{colors.selected-ink-day}"
  switch:
    backgroundColor: "{colors.panel-day}"
    rounded: "{rounded.sm}"
    width: "40px"
    height: "24px"
  marker:
    backgroundColor: "{colors.lane-red}"
    size: "12px"
---

# Design System: Novelink

## Overview

**Creative North Star: "The Catalogue"**

Novelink is set like a record-label catalogue for a novelist's world: a precisely indexed record in which every entry sits exactly on the line where it belongs. The system is flat, inked and square. Depth comes from one-pixel lines, tone and a soft accent tint, never from shadow. The voice is literary, quiet and a little self-important: it trusts alignment, grouping and order to speak, and does not decorate.

One design wears two themes. **Day** is a pale slate ground with black hairlines; **Catalogue** is a charcoal ground with soft-white hairlines. They share every token name and differ only in value, so a screen is designed once. The three bundled faces stay: Noto Sans TC for text and controls, Noto Serif TC for long reading, Departure Mono for data only.

The system refuses the generic template: the same-size card wall, the rounded pill under a coloured accent, the screen where nothing is grouped or ordered and nothing can be found quickly. Elements that are alike look alike; elements that differ in meaning differ in structure.

**Key Characteristics:**
- Flat by default: no shadows, 1px ink lines, a 2px corner.
- Two themes from one set of token names; colour is chosen by role, never hard-coded.
- Every event is a plain marker placed exactly on its date; only times are shown, never a number or index.
- Grouped, ordered and findable is the rule for every list.
- Motion is part of the design but is designed later, and a reduce-motion setting turns it down.

## Colors

A restrained palette of cool neutrals and one fill colour per theme; lane colours are data, not decoration.

### Primary
- **Catalogue Red** (#d4382a): the one filled action on a Day screen, with white text (4.77:1). Pressed form **Catalogue Red, Pressed** (#bf2f22).
- **Pressing Amber** (#f2b134): the one filled action on a Catalogue screen, with Night Press Charcoal text. Lit form **Pressing Amber, Lit** (#f6c25c).

### Secondary (the chosen state and lane defaults)
- **Selected Clay** (#f2e3dd) with **Clay Ink** (#a8432a) in Day, and **Selected Embers** (#35261f) with **Embers Ink** (#d97757) in Catalogue: the old warm accent, as a soft tint with accent text. It marks whatever is chosen, open or pressed: a tab, a list row, a segmented option. It is deliberately not a black and white inversion.
- **Lane Red** (#e8483a), **Lane Blue** (#3f7bf0), **Lane Amber** (#b87a00): the default colours of the first three lanes. They are identical in both themes, so a lane looks like the same lane in either, and each stands out at 3:1 or more against the ground and the panel of both. They are palette entries, not fixed: a lane's colour and shape belong to the user, and markers, swatches and pulse lines read the lane's colour.

### Tertiary
- **Fault Red** (#b3261e, Day) and **Fault Rose** (#f2877f, Catalogue): an invalid field's border and the conflict dot on a marker.

### Neutral
- **Pale Slate Ground** (#eceff2) and **Night Press Charcoal** (#15171b): the page ground of each theme.
- **Sleeve White** (#f6f7f9) and **Sleeve Charcoal** (#1a1d22): fields and panels, one step off the ground.
- **Pressing Ink** (#14161a) and **Soft Paper White** (#e8e8e6): text, 1px borders and the axis rule.
- **Quiet Slate** (#5b626c) and **Dim Slate** (#a8adb5): secondary text and placeholders (at least 4.5:1 on ground and panel).
- **Hairline Grey** (#b9bfc7), **Soft Hairline** (#d5d9df), **Hairline Iron** (#3a3f47), **Soft Hairline Iron** (#2a2e35): dividers and disabled borders.


### Named Rules
**The One Fill Rule.** The primary fill appears once per view. Everything else is outlined or ghost.

**The Role Not Hex Rule.** Components use a token by role and never a hard-coded colour; a test scans for hex values in component code.

**The User Owns The Lane Rule.** Lane colour and shape are data. No component may assume red, blue and amber.

**The Same Lane Rule.** A lane colour has one value in both themes and reads at 3:1 or more on every ground. A colour that fails on one ground is darkened until it does not; it is never given a second value per theme.

## Typography

**Display Font:** none yet; the system has no display voice.
**Body Font:** Noto Sans TC (with sans-serif)
**Reading Font:** Noto Serif TC, bundled, for long reading; not yet used by a shared component.
**Label/Mono Font:** Departure Mono (with monospace)

**Character:** A plain, workmanlike sans carries every control and name. A pixel mono carries only data: dates and axis labels, which is where it earns its place.

### Hierarchy
- **Title** (700, 16px, 1.3): a panel or section heading.
- **Body** (400, 14px, 1.5): text and field values.
- **Control** (500, 14px, 1): button, tab and select labels; one line, never wrapped.
- **Event name** (600, 12px, 1.3): the name under a marker.
- **Axis label** (400, 12px mono, 1.3): tick labels on the time axis.
- **Date** (400, 11px mono, 1.3): the date under an event name.

### Named Rules
**The Data In Mono Rule.** Departure Mono is for data and measurement, never as a costume for "technical".

**The Times Only Rule.** The interface shows times and names. It never shows a sequence number, index or catalogue number.

## Layout

**Built so far: the timeline.** An axis, then one row per lane. Spacing is a 4px base: 4, 8, 12, 16, 24, 32. Controls are 32px high. The lane head is 110px wide and the axis is offset by it, so a marker's x is its date's x on the axis. When events are close, names move to the next 34px tier instead of overlapping.

**Decided, not yet built** (tickets 05 and 11): a shell of a left rail, an index and a main area; the index groups events by lane and sorts them by date; a plot and a list are alternatives, never stacked, and the list view is the full table; as the window narrows, less important elements fold away, sidebars first, and the smallest usable width is still to be decided.

## Elevation & Depth

Flat by default. The system uses no shadows. Depth is a 1px ink border, a tone step (ground, then panel), a soft accent tint for the selected or pressed state, and a 2px focus ring offset by 2px. The only inset line is the 2px bar under a selected tab.

### Named Rules
**The Flat Rule.** A surface has no shadow at rest or in any state. State is shown by the soft accent tint, a bar or a ring.

## Shapes

Square and inked. Controls have a 2px corner and a 1px ink border; the switch and the tabs are rectangles; the marker is a 12px square by default. A lane may give its markers another form: circle, diamond, triangle or hexagon. Icons come from one set drawn at a single 1.5 stroke.

## Components

### Buttons
- **Shape:** 32px high, 2px corner, 1px border, a 16px side padding, one line.
- **Primary:** Catalogue Red fill with white text (Day), Pressing Amber with charcoal text (Catalogue).
- **Secondary:** ground fill with an ink border. **Ghost:** no fill, no border until hovered.
- **Hover / Pressed / Focus:** hover shifts to Soft Hairline (primary: its pressed colour); pressed takes the selected tint; focus is a 2px ring offset 2px. Disabled drops to Quiet Slate on a hairline border. Loading shows a loader icon and is busy for assistive tech.

### Inputs / Fields
- **Style:** 32px high, a panel fill, a 1px ink border, a 2px corner, a 12px side padding. A select adds a drawn chevron and keeps the native control. A slider is a 2px track with a 14px square thumb.
- **Focus:** the 2px ring. **Invalid:** a Fault border and `aria-invalid`, never an inline error line (errors go to the status bar). **Disabled:** Quiet Slate on a hairline border.

### Switch and Tabs
- **Switch:** a 40 by 24 rectangle; the thumb is a 16px square, left when off and right when on, filled when on.
- **Tabs:** a segmented control in one 1px frame; the selected tab is tinted, bold, and has a 2px bar in the accent so it never depends on colour alone. Arrow keys, Home and End move between tabs.

### Icon button
- A 32px square, ghost until hovered, named by its `aria-label`.

### Timeline (signature)
- **Axis:** a 44px band with a 2px ink rule; each tick is a 1px line with its label to the right in Departure Mono, the year on a second line at the first tick.
- **Marker:** a 12px shape on the lane's colour, centred on its date; selected adds a 2px ring and a tinted name; a conflict adds an 8px Fault dot on the marker.
- **Names:** a name and a date under each marker, hung from a hairline, in tiers when close.
- **Pulse line:** an optional layered line under each lane, off by default, with one peak under each marker; back layers fade.

## Do's and Don'ts

### Do:
- **Do** use a token by role; Day and Catalogue differ only in value.
- **Do** keep controls 32px high with a 2px corner and a 1px ink border.
- **Do** show the chosen state with the soft accent tint, and give it more than a colour: bold text, a bar or the 2px ring.
- **Do** place every marker exactly on its date; the runner measures its centre against the tick within 1px.
- **Do** group and order every list, and make a thing findable at a glance.
- **Do** declare an intentional overlap with `data-layered` and a panning window with `data-pannable`.

### Don't:
- **Don't** add a shadow, a gradient or a glass effect to a surface.
- **Don't** hard-code a colour in a component.
- **Don't** show a number, index or catalogue number in the interface.
- **Don't** stack a plot above a table, or show a conflict as a large panel.
- **Don't** use a character or emoji as an icon, or use the mono face for anything but data.
- **Don't** build the same-size card wall, or a screen with nothing grouped or ordered.
- **Don't** show an error inline; it goes to the status bar as one message.
