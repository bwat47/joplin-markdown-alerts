# Markdown Alerts and Formatting Commands

A Joplin plugin that adds the following functionality to the Markdown editor:

- renders GitHub-style alerts in the Markdown viewer and Markdown editor
- adds Markdown editor commands for alerts, blockquotes, and inline formatting (strikethrough/highlight/insert/superscript/subscript)
- provides auto-complete dropdown for github alert syntax

> [!NOTE]
> This plugin was created entirely with AI tools.

> [!CAUTION]
> This plugin is designed for the Markdown editor, and Rich Text Editor support is limited. Existing alerts are preserved, and their custom titles and body text can be edited, but alert types can't be changed there, custom titles can't be added to alerts without one, and the editor commands only work in the Markdown editor (the Rich Text Editor already includes most of them anyway).

## 1. GitHub Alert Rendering

The plugin supports GitHub-style alert syntax:

- Markdown viewer: alerts render as styled callouts
- Markdown editor: alerts are decorated as styled block quotes, with a title line showing the alert type (or custom title) and svg icon based on alert type (similar to the styling in the viewer)

Custom titles can contain inline Markdown, such as `> [!NOTE] An *italic* title`. In the Markdown editor, it is rendered if Joplin's "Markdown editor: Render markup in editor" setting is enabled.

Custom titles have the same Markdown conversion limitations as ordinary text in Joplin’s Rich Text Editor.

Supported alert types:

```
> [!NOTE]
> Useful information that users should know, even when skimming content.

> [!TIP]
> Helpful advice for doing things better or more easily.

> [!IMPORTANT]
> Key information users need to know to achieve their goal.

> [!WARNING]
> Urgent info that needs immediate user attention to avoid problems.

> [!CAUTION]
> Advises about risks or negative outcomes of certain actions.

> [!ABSTRACT]
> A summary or overview of the content that follows.

> [!INFO]
> Additional context or background information on a topic.

> [!TODO]
> A task or action item that still needs to be completed.

> [!SUCCESS]
> Confirms that an action or process completed successfully.

> [!QUESTION]
> A question or point requiring clarification or further thought.

> [!FAILURE]
> Indicates something that did not work or a known limitation.

> [!DANGER]
> Critical warning about something that could cause serious harm.

> [!BUG]
> Documents a known issue, defect, or unexpected behavior.

> [!EXAMPLE]
> Illustrates a concept with a concrete example or sample.

> [!QUOTE]
> A notable quotation or reference from an external source.
```

Examples:

![alert examples in markdown editor](./images/screenshot1.png)

---

![alert examples in markdown viewer](./images/screenshot2.png)

## 2. Codemirror auto-complete for markdown alerts

Typing `>!` or `> [!` at the beginning of an empty line will trigger an auto-completion dropdown to finish the alert syntax from the supported alert types.

![examples showing auto-completion of alerts](./images/autocomplete_examples.gif)

## 3. Markdown Editor Commands For Block Structures

The plugin adds toolbar buttons and Edit menu commands for:

- Insert or Toggle alert
- Insert or Toggle blockquote

### Insert or Toggle alert

Default shortcut: `Ctrl + Shift + A`

Behavior:

- On an empty line, insert `> [!NOTE] ` highlight the "NOTE" text so the user can enter the desired alert type.
- If the cursor is inside an existing alert, cycle the alert type
- If the cursor is inside a regular blockquote, convert it into an alert
- With no selection, convert the current paragraph or line into an alert
- With a selection, convert the selected paragraphs or lines into an alert

When an alert type is selected (e.g. `NOTE` in `> [!NOTE]`), press `Tab` to keep that type and move the cursor to the end of the alert title line.

### Insert or Toggle blockquote

Default shortcut: `Ctrl + Shift + .`

Behavior:

- On an empty line, insert `> ` and place the cursor after the marker
- With no selection, convert the current paragraph or line into a blockquote
- With a selection, convert the selected paragraphs or lines into blockquotes

![block formatting commands example](./images/block_commands.gif)

## 3. Inline Formatting Commands

Joplin supports various inline Markdown extensions, but the Markdown editor does not provide built-in commands for all of them. This plugin adds commands, toolbar buttons, and Edit menu entries for:

- Highlight: `==text==`
- Strikethrough: `~~text~~`
- Underline: `++text++`
- Superscript: `<sup>text</sup>` by default, optionally `^text^`
- Subscript: `<sub>text</sub>` by default, optionally `~text~`

Default shortcuts:

- Highlight: `CmdOrCtrl + Shift + Y`
- Strikethrough: `CmdOrCtrl + Shift + ~`
- Underline: `CmdOrCtrl + Shift + U`
- Superscript: no default shortcut
- Subscript: no default shortcut

### Command behavior

The commands behave similarly to joplin's standard inline formatting commands, and support multiple cursors/selections:

- No active selection: insert the delimiter pair and place the cursor between them
    - If cursor is inside (or adjacent to) existing markdown formatted text:
        - cursor immediately before opening formatting tokens: move cursor inside
        - cursor immediately before ending formatting tokens: move cursor after
        - cursor otherwise inside formatting: remove formatting and select text
- Selected text already fully wrapped in the target format: remove the outer formatting
- Selection contains one or more inner spans already using the target format: remove only that target formatting
- Selection contains no target formatting: wrap the selection

For full-line selections, the inline formatting commands are line-aware instead of blindly wrapping the whole block (preserving blank lines, code blocks, block markers, etc...):

### Clear inline formatting in selection

Default shortcut: none

Behavior:

- Works on the current non-empty selection ranges
- Formatting spans that overlap the selection are removed entirely, including delimiters outside the selection
- Removes inline Markdown formatting (`**bold**`, `*italic*`, `~~strike~~`, `==highlight==`, `++underline++`, `^sup^`, `~sub~`, `` `code` ``) and paired inline HTML formatting tags
- Clears inline formatting inside link labels while preserving links, reference links, images, and footnotes
- Leaves document structure (headings, blockquotes, alerts, lists, task lists, tables, horizontal rules), code blocks, and math (`$...$`, `$$...$$`) untouched

![inline formatting commands example](./images/inline_commands.gif)

## Settings

### Auto-completion

Enable/Disable alert type autocomplete in the markdown editor (default enabled).

### Syntax

Separate syntax settings for the superscript and subscript commands. Both default to inline HTML because Joplin (v3.6 and newer) renders that syntax in both the editor and the viewer.

### Alert Styling

Enable/Disable alert title rendering and alert background color.

Example with background disabled:

![inline formatting commands example](./images/alerts_nobg.png)

Example with both settings disabled:

![inline formatting commands example](./images/alerts_nobg_notitle.png)

### Toolbar buttons

The plugin includes settings to enable or disable each editor toolbar button independently. Available toolbar visibility settings:

- Alert
- Blockquote
- Clear Formatting
- Highlight
- Strikethrough
- Underline
- Superscript
- Subscript

All toolbar buttons are enabled by default.

These settings only affect the editor toolbar buttons. The commands themselves, menu items, and shortcuts still remain available.

Changing a toolbar visibility setting currently requires restarting the plugin to take effect.
Changing the superscript or subscript syntax setting applies to commands immediately and does not require a restart.

## Building from source

Requires Node 22 or later.

```sh
npm ci
npm run dist
```

The build creates the installable plugin at `publish/com.bwat47.joplin-markdown-alerts.jpl`.
