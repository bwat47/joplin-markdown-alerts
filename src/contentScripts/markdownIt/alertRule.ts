import type MarkdownIt from 'markdown-it';

import { ALERT_ICONS } from '../codeMirror/alerts/alertIcons';
import { GITHUB_ALERT_TYPES, type GitHubAlertType } from '../codeMirror/alerts/alertParsing';

type AlertRuleOptions = {
    /** Called on every render, so setting changes apply on the next viewer render. */
    shouldShowBackground: () => boolean;
};

type AlertTitle = {
    type: GitHubAlertType;
    /** Title to display: the custom title, or the capitalized alert type. */
    text: string;
    /** Original Markdown of the title line, e.g. `[!NOTE] Custom title`. */
    source: string;
};

const ALERT_CLASS = 'markdown-alert';
const ALERT_TITLE_CLASS = `${ALERT_CLASS}-title`;
const ALERT_NO_BACKGROUND_CLASS = `${ALERT_CLASS}-no-bg`;

const ALERT_RULE = 'github_alert';
const ALERT_TITLE_TOKEN = 'github_alert_title';

/**
 * Matches an alert marker and optional title on the first line of a blockquote's text. A
 * backslash before the marker is accepted, since some formatters escape the opening bracket.
 *
 * Examples: `[!NOTE]`, `[!warning] Custom title`, `\[!TIP]`
 */
const ALERT_TITLE_PATTERN = new RegExp(`^\\\\?\\[!(${GITHUB_ALERT_TYPES.join('|')})\\]([^\\n\\r]*)`, 'i');

function parseAlertTitle(blockquoteText: string): AlertTitle | null {
    const match = ALERT_TITLE_PATTERN.exec(blockquoteText);
    if (!match) return null;

    const type = match[1]!.toLowerCase() as GitHubAlertType;
    const customTitle = match[2]!.trim();

    return {
        type,
        text: customTitle || type.charAt(0).toUpperCase() + type.slice(1),
        source: match[0].trimEnd(),
    };
}

/**
 * Renders the title with the metadata Joplin needs to restore its Markdown after a Rich Text Editor
 * edit. Joplin treats a `joplin-editable` element as a single uneditable unit, and converts it back
 * to the contents of its `joplin-source` child, wrapped in the `open` and `close` attributes. The
 * closing newline keeps the alert body off the title line.
 */
function renderAlertTitle({ type, text, source }: AlertTitle, escapeHtml: (text: string) => string): string {
    return (
        `<span class="joplin-editable ${ALERT_TITLE_CLASS}">` +
        '<span class="joplin-source" hidden data-joplin-source-open="" data-joplin-source-close="&#10;">' +
        `${escapeHtml(source)}</span>${ALERT_ICONS[type]}${escapeHtml(text)}</span>`
    );
}

/**
 * Renders blockquotes that start with an alert marker as GitHub-style alerts.
 *
 * Alerts stay `<blockquote>` elements, so the Rich Text Editor can edit the alert body and Joplin
 * converts it back to quoted Markdown. Only the title is protected from editing.
 */
export function alertRule(md: MarkdownIt, { shouldShowBackground }: AlertRuleOptions): void {
    md.core.ruler.after('block', ALERT_RULE, (state) => {
        state.tokens.forEach((blockquote, index) => {
            if (blockquote.type !== 'blockquote_open') return;

            // A blockquote's leading paragraph is always followed by its inline content.
            if (state.tokens[index + 1]?.type !== 'paragraph_open') return;
            const content = state.tokens[index + 2]!;

            const title = parseAlertTitle(content.content);
            if (!title) return;

            blockquote.attrJoin('class', `${ALERT_CLASS} ${ALERT_CLASS}-${title.type}`);
            if (!shouldShowBackground()) blockquote.attrJoin('class', ALERT_NO_BACKGROUND_CLASS);

            // The inline parser runs after this rule and appends to `children`, so the title ends
            // up before the parsed body text.
            const titleToken = new state.Token(ALERT_TITLE_TOKEN, '', 0);
            titleToken.meta = title;
            content.children = [titleToken];
            content.content = content.content.replace(ALERT_TITLE_PATTERN, '').trimStart();
        });
    });

    md.renderer.rules[ALERT_TITLE_TOKEN] = (tokens, index) =>
        renderAlertTitle(tokens[index]!.meta as AlertTitle, md.utils.escapeHtml);
}
