# Architecture overview

## Purpose

Markdown Alerts extends Joplin with GitHub-style alerts in the Markdown viewer and editor. It also provides Markdown editing commands for alerts, blockquotes, inline formatting, and clearing formatting.

The note's Markdown text is the source of truth. Viewer rendering and editor decorations provide two presentations of that text; editing commands change the text itself.

## Main components

The plugin integrates with Joplin through a main entry point and two content scripts:

| Component          | Responsibility                                                                                                                                          | Location                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Main plugin        | Registers settings, commands, menus, toolbar buttons, and content scripts. Bridges Joplin's APIs and the editor integration.                            | `src/index.ts`, `src/settings.ts`, `src/joplinCommandRegistration.ts` |
| Viewer integration | Extends Joplin's Markdown rendering pipeline with alert HTML and theme-aware CSS.                                                                       | `src/contentScripts/markdownIt/`                                      |
| Editor integration | Extends CodeMirror 6 with alert decorations, title widgets, autocomplete, Tab navigation past a selected alert type, and commands that modify Markdown. | `src/contentScripts/codeMirror/`                                      |

The viewer and editor process the same note independently. Neither depends on the other's rendered output. They share alert types and icons to keep their presentation consistent.

## Interaction between components

At startup, the main plugin registers settings and user-facing commands, then loads the viewer and editor content scripts through Joplin.

When a user invokes a command through a menu, shortcut, or toolbar button, the main plugin forwards it to the active Markdown editor. The editor integration applies the change using the current document and selection. Command logic stays separate from alert rendering and autocomplete.

Joplin's Rich Text Editor edits the viewer's rendered HTML and converts it back to Markdown when saving. To survive that conversion, alerts are rendered as real blockquotes, and only the marker (the icon, plus the alert type when there is no custom title) is wrapped in Joplin's `joplin-editable`/`joplin-source` markup, which stores its original Markdown. Custom titles and the alert body stay editable and are converted like any other text. A custom title is therefore rendered as Markdown. A line break, rather than a new paragraph, separates it from the body, so that saving doesn't add a blank quoted line.

The Markdown editor replaces only the marker of a custom title with a widget. The title stays regular editor text, so Joplin's own in-editor rendering handles its Markdown.

Settings are owned by the main plugin. The editor requests its settings through Joplin's content-script messaging API and holds them locally for its extensions. The viewer reads the relevant setting through Joplin's rendering API. Shared command definitions keep the main plugin's registrations aligned with the editor's implementations.

Editor decorations that reveal Markdown syntax under the cursor share a mouse-gesture tracker (`src/contentScripts/codeMirror/shared/mouseSelectionGesture.ts`). While the primary mouse button is held, they keep using the selection from before the click, so syntax is revealed only after the mouse is released. This matches Joplin's Markdown live preview.

## Architectural boundaries

- **Joplin integration belongs in the main plugin.** Application-level registration and settings access are separate from document editing.
- **Rendering belongs to each host surface.** The viewer uses Markdown-it and CSS; the editor uses CodeMirror decorations and inline widgets while keeping the Markdown editable.
- **Document changes belong in editor commands.** Commands operate on Markdown and selections without depending on the viewer.
- **Editor support targets CodeMirror 6.** The editor content script skips installation when CodeMirror 6 is unavailable.

## Build and packaging

`npm run dist` typechecks, then delegates bundling and packaging to the shared `@bwat47/joplin-plugin-scripts` dev dependency, which uses esbuild to produce `dist/` and the `.jpl` in `publish/`. Build behavior lives in that package rather than in local scripts.

`plugin.config.json` registers the Markdown-it and CodeMirror content scripts as `extraScripts`. Content scripts keep Joplin's CodeMirror and Lezer libraries external, and the viewer CSS is copied as-is.
