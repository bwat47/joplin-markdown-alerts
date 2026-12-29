import type { TextRange } from '../shared/commandRangeUtils';

export const GITHUB_ALERT_TYPES = [
    'note',
    'tip',
    'important',
    'warning',
    'caution',
    'abstract',
    'info',
    'todo',
    'success',
    'question',
    'failure',
    'danger',
    'bug',
    'example',
    'quote',
] as const;

export type GitHubAlertType = (typeof GITHUB_ALERT_TYPES)[number];

type ParsedGitHubAlertTitleLine =
    | {
          type: GitHubAlertType;
          /**
           * Character range (0-based, within the original line text) that corresponds
           * to the alert marker `[!TYPE]`.
           */
          markerRange: TextRange;
      }
    | {
          type: GitHubAlertType;
          title: string;
          /** Character range (0-based, within the original line text) of the trimmed title. */
          titleRange: TextRange;
          /**
           * Character range (0-based, within the original line text) that corresponds
           * to the alert marker `[!TYPE]`.
           */
          markerRange: TextRange;
      };

/**
 * Parses a GitHub alert title line.
 *
 * Examples:
 * - `> [!NOTE]`
 * - `> [!warning] Optional title`
 * - `   >    [!Tip]`
 */
const ALERT_TITLE_LINE_PATTERN = new RegExp(
    // Match one-or-more blockquote markers (`>`), allowing optional whitespace after each.
    // This supports nested blockquotes like `>> [!NOTE]` and `> > [!NOTE]`.
    `^(\\s*(?:>\\s*)+)\\[!(${GITHUB_ALERT_TYPES.join('|')})\\](?:[ \\t]+(.*))?$`,
    'i'
);

/**
 * Matches the leading blockquote prefix of a line, including nested markers.
 *
 * Examples: `> text` → `> `, `  > > text` → `  > > `, `>>text` → `>>`
 */
export const BLOCKQUOTE_PREFIX_PATTERN = /^\s*(?:>\s*)+/;

const BLOCKQUOTE_MARKER = '>';
const ALERT_MARKER_OPEN = '[!';
const ALERT_MARKER_CLOSE = ']';

/**
 * Returns the 0-based offsets of every `>` marker in the line's leading blockquote prefix.
 * Characters after the prefix (e.g. a `>` inside the line's content) are ignored.
 */
export function findBlockquoteMarkerOffsets(lineText: string): number[] {
    const prefix = BLOCKQUOTE_PREFIX_PATTERN.exec(lineText)?.[0] ?? '';
    const offsets: number[] = [];

    for (let i = 0; i < prefix.length; i++) {
        if (prefix[i] === BLOCKQUOTE_MARKER) offsets.push(i);
    }

    return offsets;
}

/**
 * Returns the range of the alert type inside a `[!TYPE]` marker range, e.g. `NOTE` in `[!NOTE]`.
 */
export function getAlertTypeRange(markerRange: TextRange): TextRange {
    return {
        from: markerRange.from + ALERT_MARKER_OPEN.length,
        to: markerRange.to - ALERT_MARKER_CLOSE.length,
    };
}

export function parseGitHubAlertTitleLine(lineText: string): ParsedGitHubAlertTitleLine | null {
    const match = ALERT_TITLE_LINE_PATTERN.exec(lineText);

    if (!match) return null;

    // A successful match always includes the required prefix and alert-type groups.
    const prefix = match[1]!;
    const typeText = match[2]!;
    const type = typeText.toLowerCase() as GitHubAlertType;

    const title = match[3]?.trim();

    const markerLength = `[!${typeText}]`.length;
    const markerRange: TextRange = {
        from: prefix.length,
        to: prefix.length + markerLength,
    };

    if (!title) return { type, markerRange };

    // Only whitespace separates the marker from the title, so the first match is the title itself.
    const titleFrom = lineText.indexOf(title, markerRange.to);

    return { type, title, titleRange: { from: titleFrom, to: titleFrom + title.length }, markerRange };
}
