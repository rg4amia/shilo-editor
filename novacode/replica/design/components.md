# Components — NovaCode

## ToolbarIconButton
- variants: history, settings, new
- sizes: 32px default, 36px roomy
- states: default, hover, active, focus-visible, disabled
- tokens: transparent bg, text-muted/icon, accent ring, radius sm
- a11y: real `<button>`, `aria-label`, focus ring visible, no emoji
- used on: S01

## ConversationRow
- variants: normal, pinned, archived, active
- sizes: one-line row, two-line with meta
- states: default, hover, active, focus-visible, unread
- tokens: surface/card bg, text/text-muted, border separators, radius md
- a11y: whole row clickable, title first in reading order, keyboard focus preserved
- used on: S01, S02

## ShowAllLink
- variants: inline, compact
- sizes: text-sized link
- states: default, hover, focus-visible, disabled
- tokens: text-muted to text, no filled background, underline on hover
- a11y: real `<button>` or `<a>`, visible focus, descriptive label with count
- used on: S01

## EnvironmentBanner
- variants: local, warning
- sizes: single-line banner
- states: info, hover, focus-visible
- tokens: successBg or border-accent strip, text-muted, radius md
- a11y: announced as status, concise copy, no decorative icon dependency
- used on: S01, S03

## Composer
- variants: empty, typing, streaming, disabled
- sizes: multiline input + action bar
- states: default, focus, error, disabled, loading
- tokens: surface/card bg, border-input, text, accent ring, radius lg
- a11y: label present, Enter sends when enabled, Esc cancels stream, helper text for shortcuts
- used on: S01, S03

## AccessSelector
- variants: ask, plan, full
- sizes: compact text trigger
- states: closed, open, hover, focus-visible, disabled
- tokens: accent text for the active mode, border-input, radius pill
- a11y: button with menu semantics, selection announced, no color-only meaning
- used on: S01, S03

## EffortSelector
- variants: low, medium, high, very_high
- sizes: compact text trigger
- states: closed, open, hover, focus-visible, disabled
- tokens: text-muted, accent on selected item, radius pill
- a11y: menu item selection announced, `very_high` hidden when unsupported
- used on: S01, S03

## ModelSelector
- variants: single deployment, multiple deployments
- sizes: compact text trigger
- states: closed, open, hover, focus-visible, disabled
- tokens: surface bg, border-input, text, accent ring
- a11y: hidden when only one deployment exists; selection read back when changed
- used on: S01, S03

## SendButton
- variants: send, stop
- sizes: round 40px, 44px touch target
- states: disabled, active, loading, focus-visible
- tokens: accent bg, onAccent icon/text, pill radius, shadow ring on focus
- a11y: label changes with state, stop reachable via keyboard, no icon-only ambiguity
- used on: S01, S03

## HistorySearch
- variants: idle, focused, filtered
- sizes: full-width field
- states: default, focus, empty, disabled
- tokens: surface bg, border-input, text, muted placeholder
- a11y: label tied to input, clear action available, results update announced politely
- used on: S02

## EmptyWatermark
- variants: centered logo watermark
- sizes: responsive
- states: empty only
- tokens: text-dim at low opacity, no interactive affordance
- a11y: decorative, hidden from assistive tech
- used on: S01 empty state
