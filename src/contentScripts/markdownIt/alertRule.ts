import type MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';

import { ALERT_ICONS } from '../codeMirror/alerts/alertIcons';
import { GITHUB_ALERT_TYPES, type GitHubAlertType } from '../codeMirror/alerts/alertParsing';

type AlertRuleOptions = {
    /** Called on every render, so setting changes apply on the next viewer render. */
    shouldShowBackground: () => boolean;
};

type ParsedAlert = {
    type: GitHubAlertType;
    /** Original Markdown of the marker, e.g. `[!NOTE]`. */
    marker: string;
    /** Markdown of the custom title, or an empty string if the alert has none. */
    title: string;
    /** Markdown of the rest of the paragraph that contains the marker. */
    body: string;
};

type AlertMarker = Pick<ParsedAlert, 'type' | 'marker'> & {
    /** Whether to show the alert type as the title, because there is no custom title. */
    showDefaultTitle: boolean;
};

const ALERT_CLASS = 'markdown-alert';
const ALERT_TITLE_CLASS = `${ALERT_CLASS}-title`;
const ALERT_MARKER_CLASS = `${ALERT_CLASS}-marker`;
const ALERT_NO_BACKGROUND_CLASS = `${ALERT_CLASS}-no-bg`;

const ALERT_RULE = 'github_alert';
const ALERT_TITLE_TOKEN = 'github_alert_title';
const ALERT_MARKER_TOKEN = 'github_alert_marker';

/**
 * Matches an alert marker and optional title on the first line of a blockquote's text. A
 * backslash before the marker is accepted, since some formatters escape the opening bracket.
 *
 * Examples: `[!NOTE]`, `[!warning] Custom title`, `\[!TIP]`
 */
const ALERT_TITLE_PATTERN = new RegExp(`^(\\\\?\\[!(${GITHUB_ALERT_TYPES.join('|')})\\])([^\\n\\r]*)`, 'i');

function parseAlert(blockquoteText: string): ParsedAlert | null {
    const match = ALERT_TITLE_PATTERN.exec(blockquoteText);
    if (!match) return null;

    return {
        type: match[2]!.toLowerCase() as GitHubAlertType,
        marker: match[1]!,
        title: match[3]!.trim(),
        body: blockquoteText.slice(match[0].length).trimStart(),
    };
}

/**
 * Renders the alert's icon, and its type if there is no custom title, with the metadata Joplin needs
 * to restore the marker's Markdown after a Rich Text Editor edit. Joplin treats a `joplin-editable`
 * element as a single uneditable unit, and converts it back to the contents of its `joplin-source`
 * child, wrapped in the `open` and `close` attributes. The closing whitespace separates the marker
 * from what follows it: the custom title on the same line, or the alert body on the next one.
 */
function renderAlertMarker(
    { type, marker, showDefaultTitle }: AlertMarker,
    escapeHtml: (text: string) => string
): string {
    const classes = `joplin-editable ${ALERT_MARKER_CLASS}${showDefaultTitle ? ` ${ALERT_TITLE_CLASS}` : ''}`;
    const sourceClose = showDefaultTitle ? '&#10;' : ' ';
    const defaultTitle = showDefaultTitle ? type.charAt(0).toUpperCase() + type.slice(1) : '';

    return (
        `<span class="${classes}">` +
        `<span class="joplin-source" hidden data-joplin-source-open="" data-joplin-source-close="${sourceClose}">` +
        `${escapeHtml(marker)}</span>${ALERT_ICONS[type]}${defaultTitle}</span>`
    );
}

function createAlertParagraph(TokenClass: typeof Token, alert: ParsedAlert, level: number): Token[] {
    const createInline = (content: string): Token => {
        const inline = new TokenClass('inline', '', 0);
        inline.content = content;
        inline.level = level;
        inline.children = [];
        return inline;
    };

    const { type, marker, title, body } = alert;
    const markerToken = new TokenClass(ALERT_MARKER_TOKEN, '', 0);
    markerToken.meta = { type, marker, showDefaultTitle: !title } satisfies AlertMarker;

    const paragraphContent = [markerToken];
    if (title) {
        const titleOpen = new TokenClass(`${ALERT_TITLE_TOKEN}_open`, 'span', 1);
        titleOpen.attrSet('class', ALERT_TITLE_CLASS);
        const titleClose = new TokenClass(`${ALERT_TITLE_TOKEN}_close`, 'span', -1);

        paragraphContent.unshift(titleOpen);
        paragraphContent.push(createInline(title), titleClose);
        // A line break, unlike a new paragraph, converts back to Markdown without a blank line.
        if (body) paragraphContent.push(new TokenClass('hardbreak', 'br', 0));
    }
    if (body) paragraphContent.push(createInline(body));

    return paragraphContent;
}

/**
 * Renders blockquotes that start with an alert marker as GitHub-style alerts.
 *
 * Alerts stay `<blockquote>` elements, so the Rich Text Editor can edit the alert body and Joplin
 * converts it back to quoted Markdown. Custom titles are regular text, which keeps them editable too.
 * Only the marker is protected from editing.
 */
export function alertRule(md: MarkdownIt, { shouldShowBackground }: AlertRuleOptions): void {
    md.core.ruler.after('block', ALERT_RULE, (state) => {
        // Tokens are only inserted after the current blockquote's opening token, so any nested alerts
        // are still visited.
        for (let index = 0; index < state.tokens.length; index++) {
            const blockquote = state.tokens[index]!;
            if (blockquote.type !== 'blockquote_open') continue;

            // A blockquote's leading paragraph is always followed by its inline content.
            if (state.tokens[index + 1]?.type !== 'paragraph_open') continue;
            const content = state.tokens[index + 2]!;

            const alert = parseAlert(content.content);
            if (!alert) continue;

            blockquote.attrJoin('class', `${ALERT_CLASS} ${ALERT_CLASS}-${alert.type}`);
            if (!shouldShowBackground()) blockquote.attrJoin('class', ALERT_NO_BACKGROUND_CLASS);

            const paragraphContent = createAlertParagraph(state.Token, alert, content.level);
            state.tokens.splice(index + 2, 1, ...paragraphContent);
        }
    });

    md.renderer.rules[ALERT_MARKER_TOKEN] = (tokens, index) =>
        renderAlertMarker(tokens[index]!.meta as AlertMarker, md.utils.escapeHtml);
}
