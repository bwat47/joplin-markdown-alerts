import type { EditorState, SelectionRange } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNode, SyntaxNodeRef, Tree } from '@lezer/common';

import { rangesOverlap, type TextChange, type TextRange } from '../shared/commandRangeUtils';
import { dispatchChangesWithSelections } from '../shared/commandSelectionUtils';
import { getSyntaxTree } from '../shared/syntaxTreeUtils';

type InlineRegexRule = {
    regex: RegExp;
    delimiterLength: number;
};

/** Block-relative ranges to mask before the HTML tag scan and the Markdown regex scan. */
type ScanExcludedRanges = {
    html: TextRange[];
    markdown: TextRange[];
};

const INLINE_CODE_NODE_NAME = 'InlineCode';
const CODE_MARK_NODE_NAME = 'CodeMark';
const MASK_CHAR = '\u0000';
const NON_NEWLINE_CHAR_REGEX = /[^\n]/g;

// Every rule skips backslash-escaped delimiters (`(?<!\\)`), so `\==text==` and `==text\==` are left untouched.
// Rules run on one inline block at a time, so `==` and `++` spans may cross soft line breaks
// (`==foo\nbar==`) without pairing delimiters from different paragraphs, headings, or table cells.
const INLINE_REGEX_RULES: readonly InlineRegexRule[] = [
    { regex: /(?<!\\)==(?=\S)([\s\S]*?\S)(?<!\\)==/g, delimiterLength: 2 },
    { regex: /(?<!\\)\+\+(?=\S)([\s\S]*?\S)(?<!\\)\+\+/g, delimiterLength: 2 },
    // Disallow whitespace and `[` before opening `^` so footnotes like `[^1] and [^2]` are never matched.
    { regex: /(?<![[\\])\^([^\s^]+)(?<!\\)\^/g, delimiterLength: 1 },
    // Require single `~` delimiters with no whitespace so `~~strike~~` and `~10 to ~20` are not matched.
    { regex: /(?<![~\\])~([^\s~]+)(?<!\\)~(?!~)/g, delimiterLength: 1 },
];

const HTML_FORMATTING_TAGS = ['sup', 'sub', 'u', 's', 'strong', 'b', 'em', 'i', 'mark', 'del', 'strike', 'ins', 'span'];
const HTML_FORMATTING_TAG_TOKEN_REGEX = new RegExp(`<(\\/?)(${HTML_FORMATTING_TAGS.join('|')})\\b[^>]*>`, 'gi');
const INLINE_FORMAT_CONTAINER_NAMES = new Set([
    'Emphasis',
    'StrongEmphasis',
    'Strikethrough',
    'Superscript',
    'Subscript',
]);
// Leaf block nodes whose content is inline Markdown; regex and HTML tag matching never crosses their boundaries.
const INLINE_BLOCK_NODE_NAMES = new Set([
    'Paragraph',
    'ATXHeading1',
    'ATXHeading2',
    'ATXHeading3',
    'ATXHeading4',
    'ATXHeading5',
    'ATXHeading6',
    'SetextHeading1',
    'SetextHeading2',
    'TableCell',
    // GFM task list items (`- [ ] text`) parse their content as `Task` instead of `Paragraph`.
    'Task',
]);
const INLINE_MARK_NODE_NAMES = new Set(['EmphasisMark', 'StrikethroughMark', 'SuperscriptMark', 'SubscriptMark']);
// `InlineMath` (`$...$`) and `BlockMath` (`$$...$$`) come from Joplin's editor grammar; their content is TeX, where `^`, `~`, and `*` are not formatting.
const PROTECTED_NODE_NAMES = new Set([
    'FencedCode',
    'CodeBlock',
    'HeaderMark',
    'Image',
    'URL',
    'LinkLabel',
    'InlineMath',
    'BlockMath',
]);
// Nodes masked out before scanning a block for paired HTML formatting tags.
const HTML_SCAN_EXCLUDED_NODES = new Set([INLINE_CODE_NODE_NAME, ...PROTECTED_NODE_NAMES]);
// Nodes masked out (in addition to `HTML_SCAN_EXCLUDED_NODES`) before scanning a block with `INLINE_REGEX_RULES`.
const MARKDOWN_SCAN_ONLY_EXCLUDED_NODES = new Set(['HTMLTag', 'HTMLBlock', 'QuoteMark']);

function findChildNodes(node: SyntaxNode, predicate: (name: string) => boolean): SyntaxNode[] {
    const nodes: SyntaxNode[] = [];
    const cursor = node.cursor();
    if (!cursor.firstChild()) {
        return nodes;
    }

    do {
        if (predicate(cursor.name)) {
            nodes.push(cursor.node);
        }
    } while (cursor.nextSibling());

    return nodes;
}

function collectInlineBlocks(tree: Tree, range: SelectionRange): TextRange[] {
    const blocks: TextRange[] = [];

    tree.iterate({
        from: range.from,
        to: range.to,
        enter: (node: SyntaxNodeRef) => {
            if (!rangesOverlap(node, range) || PROTECTED_NODE_NAMES.has(node.name)) {
                return false;
            }

            if (INLINE_BLOCK_NODE_NAMES.has(node.name)) {
                blocks.push({ from: node.from, to: node.to });
                return false;
            }

            return true;
        },
    });

    return blocks;
}

function toScopeRelativeRange(node: SyntaxNodeRef, scope: TextRange): TextRange | null {
    const from = Math.max(node.from, scope.from) - scope.from;
    const to = Math.min(node.to, scope.to) - scope.from;
    return from < to ? { from, to } : null;
}

/**
 * Collects scope-relative ranges to mask before each text scan, in a single tree pass.
 * Markdown-only exclusions keep descending so nested HTML-scan exclusions are still found.
 */
function collectScanExcludedRanges(tree: Tree, scope: TextRange): ScanExcludedRanges {
    const excluded: ScanExcludedRanges = { html: [], markdown: [] };

    tree.iterate({
        from: scope.from,
        to: scope.to,
        enter: (node: SyntaxNodeRef) => {
            if (node.to <= scope.from || node.from >= scope.to) {
                return false;
            }

            const excludedFromHtml = HTML_SCAN_EXCLUDED_NODES.has(node.name);
            if (!excludedFromHtml && !MARKDOWN_SCAN_ONLY_EXCLUDED_NODES.has(node.name)) {
                return true;
            }

            const range = toScopeRelativeRange(node, scope);
            if (range) {
                excluded.markdown.push(range);
                if (excludedFromHtml) {
                    excluded.html.push(range);
                }
            }
            return !excludedFromHtml;
        },
    });

    return excluded;
}

function maskRanges(text: string, ranges: readonly TextRange[]): string {
    if (ranges.length === 0) {
        return text;
    }

    const sortedRanges = [...ranges].sort((a, b) => a.from - b.from);
    const parts: string[] = [];
    let cursor = 0;

    for (const range of sortedRanges) {
        const from = Math.max(cursor, range.from);
        const to = Math.max(from, Math.min(text.length, range.to));
        if (from > cursor) {
            parts.push(text.slice(cursor, from));
        }
        if (to > from) {
            parts.push(text.slice(from, to).replace(NON_NEWLINE_CHAR_REGEX, MASK_CHAR));
        }
        cursor = to;
    }

    if (cursor < text.length) {
        parts.push(text.slice(cursor));
    }

    return parts.join('');
}

function collectSyntaxTreeDeletions(tree: Tree, range: SelectionRange, deletions: TextRange[]): void {
    tree.iterate({
        from: range.from,
        to: range.to,
        enter: (node: SyntaxNodeRef) => {
            if (node.to <= range.from || node.from >= range.to) {
                return false;
            }

            if (PROTECTED_NODE_NAMES.has(node.name)) {
                return false;
            }

            if (node.name === INLINE_CODE_NODE_NAME) {
                const codeMarks = findChildNodes(node.node, (name) => name === CODE_MARK_NODE_NAME);
                const firstMark = codeMarks[0];
                const lastMark = codeMarks[codeMarks.length - 1];
                if (codeMarks.length >= 2 && firstMark && lastMark) {
                    deletions.push({ from: firstMark.from, to: firstMark.to });
                    deletions.push({ from: lastMark.from, to: lastMark.to });
                }
                return false;
            }

            if (INLINE_FORMAT_CONTAINER_NAMES.has(node.name)) {
                const marks = findChildNodes(node.node, (name) => INLINE_MARK_NODE_NAMES.has(name));
                for (const mark of marks) {
                    deletions.push({ from: mark.from, to: mark.to });
                }
            }

            return true;
        },
    });
}

function pushOpenHtmlTag(openTagsByName: Map<string, TextRange[]>, tagName: string, tokenRange: TextRange): void {
    const stack = openTagsByName.get(tagName);
    if (stack) {
        stack.push(tokenRange);
        return;
    }

    openTagsByName.set(tagName, [tokenRange]);
}

function collectPairedHtmlTagDeletions(
    maskedText: string,
    scopeFrom: number,
    range: SelectionRange,
    deletions: TextRange[]
): void {
    const openTagsByName = new Map<string, TextRange[]>();

    for (const match of maskedText.matchAll(HTML_FORMATTING_TAG_TOKEN_REGEX)) {
        const tokenText = match[0];
        const tagName = match[2]?.toLowerCase();
        if (!tagName) {
            continue;
        }

        const tokenRange: TextRange = {
            from: scopeFrom + match.index,
            to: scopeFrom + match.index + tokenText.length,
        };

        if (match[1] !== '/') {
            if (!tokenText.endsWith('/>')) {
                pushOpenHtmlTag(openTagsByName, tagName, tokenRange);
            }
            continue;
        }

        const openRange = openTagsByName.get(tagName)?.pop();
        if (openRange && rangesOverlap({ from: openRange.from, to: tokenRange.to }, range)) {
            deletions.push(openRange, tokenRange);
        }
    }
}

function collectMarkdownRegexDeletions(
    maskedText: string,
    scopeFrom: number,
    range: SelectionRange,
    deletions: TextRange[]
): void {
    for (const { regex, delimiterLength } of INLINE_REGEX_RULES) {
        for (const match of maskedText.matchAll(regex)) {
            const spanFrom = scopeFrom + match.index;
            const spanTo = spanFrom + match[0].length;
            if (!rangesOverlap({ from: spanFrom, to: spanTo }, range)) {
                continue;
            }

            deletions.push(
                { from: spanFrom, to: spanFrom + delimiterLength },
                { from: spanTo - delimiterLength, to: spanTo }
            );
        }
    }
}

function collectInlineBlockDeletions(
    state: EditorState,
    tree: Tree,
    block: TextRange,
    range: SelectionRange,
    deletions: TextRange[]
): void {
    const blockText = state.doc.sliceString(block.from, block.to);
    const excluded = collectScanExcludedRanges(tree, block);

    collectPairedHtmlTagDeletions(maskRanges(blockText, excluded.html), block.from, range, deletions);
    collectMarkdownRegexDeletions(maskRanges(blockText, excluded.markdown), block.from, range, deletions);
}

function collectRangeDeletions(state: EditorState, tree: Tree, range: SelectionRange, deletions: TextRange[]): void {
    collectSyntaxTreeDeletions(tree, range, deletions);

    for (const block of collectInlineBlocks(tree, range)) {
        collectInlineBlockDeletions(state, tree, block, range, deletions);
    }
}

function deduplicateNonOverlappingDeletions(deletions: readonly TextRange[]): TextChange[] {
    const sorted = [...deletions].sort((a, b) => (a.from === b.from ? b.to - a.to : a.from - b.from));
    const changes: TextChange[] = [];
    let lastTo = -1;

    for (const deletion of sorted) {
        if (deletion.from >= deletion.to || deletion.from < lastTo) {
            continue;
        }

        changes.push({ from: deletion.from, to: deletion.to, insert: '' });
        lastTo = deletion.to;
    }

    return changes;
}

export function createClearFormattingCommand(view: EditorView): () => boolean {
    return () => {
        const state = view.state;
        const nonEmptyRanges = state.selection.ranges.filter((range) => !range.empty);
        if (nonEmptyRanges.length === 0) {
            return false;
        }

        const maxSelectionEnd = Math.max(...nonEmptyRanges.map((range) => range.to));
        const tree = getSyntaxTree(state, maxSelectionEnd);
        const deletions: TextRange[] = [];

        for (const range of nonEmptyRanges) {
            collectRangeDeletions(state, tree, range, deletions);
        }

        const changes = deduplicateNonOverlappingDeletions(deletions);
        if (changes.length === 0) {
            return false;
        }

        dispatchChangesWithSelections(view, changes);
        view.focus();
        return true;
    };
}
