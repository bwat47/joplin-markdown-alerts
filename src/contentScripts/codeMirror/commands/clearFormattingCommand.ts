import type { SelectionRange } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNode, SyntaxNodeRef } from '@lezer/common';
import { GFM, parser, Subscript, Superscript } from '@lezer/markdown';

import { BLOCKQUOTE_PREFIX_PATTERN, GITHUB_ALERT_TYPES, parseGitHubAlertTitleLine } from '../alerts/alertParsing';
import type { TextChange } from '../shared/commandRangeUtils';
import { dispatchChangesWithSelections, type ExplicitCursorSelection } from '../shared/commandSelectionUtils';

type PlaceholderStore = {
    create: (value: string) => string;
    restore: (text: string) => string;
};

const PLACEHOLDER_SENTINEL = '\u0000';
const PLACEHOLDER_LABEL = 'MDCLR';
const HEADING_PREFIX_REGEX = /^\s{0,3}#{1,6}[ \t]+/;
const LIST_MARKER_REGEX = /^\s*(?:[-+*]|\d+[.)])\s+/;
const TASK_LIST_MARKER_REGEX = /^\[[ xX]\]\s+/;
const PLAIN_ALERT_TITLE_LINE_REGEX = new RegExp(`^\\s*\\[!(${GITHUB_ALERT_TYPES.join('|')})\\](?:[ \\t]+(.*))?$`, 'i');
const HIGHLIGHT_FORMAT_REGEX = /==(?=\S)([^\n]*?\S)==/g;
const UNDERLINE_FORMAT_REGEX = /\+\+(?=\S)([^\n]*?\S)\+\+/g;
const HTML_FORMATTING_TAGS = ['sup', 'sub', 'u', 's', 'strong', 'b', 'em', 'i', 'mark', 'del', 'strike', 'ins', 'span'];
const HTML_FORMATTING_TAG_REGEXES = HTML_FORMATTING_TAGS.map(
    (tagName) => new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi')
);
const MAX_CLEARING_PASSES = 10;
const MARKDOWN_PARSER = parser.configure([GFM, Superscript, Subscript]);
const INLINE_MARK_NODE_NAMES = new Set(['EmphasisMark', 'StrikethroughMark', 'SuperscriptMark', 'SubscriptMark']);
const PROTECTED_NODE_NAMES = new Set(['Image', 'URL', 'LinkLabel']);
const SEMANTIC_NODE_NAMES = new Set(['FencedCode', 'InlineCode', 'HorizontalRule', ...PROTECTED_NODE_NAMES]);

function escapeRegex(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createPlaceholderStore(sourceText: string): PlaceholderStore {
    const values: string[] = [];
    let nonce = 0;
    let placeholderPrefix = `${PLACEHOLDER_SENTINEL}${PLACEHOLDER_LABEL}${nonce}${PLACEHOLDER_SENTINEL}`;

    while (sourceText.includes(placeholderPrefix)) {
        nonce += 1;
        placeholderPrefix = `${PLACEHOLDER_SENTINEL}${PLACEHOLDER_LABEL}${nonce}${PLACEHOLDER_SENTINEL}`;
    }

    const placeholderPattern = new RegExp(
        `${escapeRegex(placeholderPrefix)}(\\d+)${escapeRegex(PLACEHOLDER_SENTINEL)}`,
        'g'
    );

    return {
        create: (value: string) => {
            const placeholder = `${placeholderPrefix}${values.length}${PLACEHOLDER_SENTINEL}`;
            values.push(value);
            return placeholder;
        },
        restore: (text: string) =>
            text.replace(placeholderPattern, (match, indexText) => {
                const index = Number(indexText);
                return Number.isInteger(index) && values[index] !== undefined ? values[index] : match;
            }),
    };
}

function getNodeText(text: string, node: SyntaxNode | SyntaxNodeRef): string {
    return text.slice(node.from, node.to);
}

function findChildNode(node: SyntaxNode, name: string): SyntaxNode | null {
    const cursor = node.cursor();
    if (!cursor.firstChild()) {
        return null;
    }

    do {
        if (cursor.name === name) {
            return cursor.node;
        }
    } while (cursor.nextSibling());

    return null;
}

function findChildNodes(node: SyntaxNode, name: string): SyntaxNode[] {
    const nodes: SyntaxNode[] = [];
    const cursor = node.cursor();
    if (!cursor.firstChild()) {
        return nodes;
    }

    do {
        if (cursor.name === name) {
            nodes.push(cursor.node);
        }
    } while (cursor.nextSibling());

    return nodes;
}

function getFencedCodeContent(text: string, node: SyntaxNode): string {
    const codeTextNode = findChildNode(node, 'CodeText');
    if (!codeTextNode) {
        return '';
    }

    return getNodeText(text, codeTextNode);
}

function getInlineCodeContent(text: string, node: SyntaxNode): string {
    const codeMarks = findChildNodes(node, 'CodeMark');
    const firstCodeMark = codeMarks[0];
    const lastCodeMark = codeMarks[codeMarks.length - 1];
    if (codeMarks.length >= 2 && firstCodeMark && lastCodeMark) {
        return text.slice(firstCodeMark.to, lastCodeMark.from);
    }

    return getNodeText(text, node);
}

function createSemanticNodeEdit(text: string, node: SyntaxNode, store: PlaceholderStore): TextChange | null {
    if (node.name === 'HorizontalRule') {
        return {
            from: node.from,
            to: node.to,
            insert: '',
        };
    }

    if (node.name === 'FencedCode') {
        return {
            from: node.from,
            to: node.to,
            insert: store.create(getFencedCodeContent(text, node)),
        };
    }

    if (node.name === 'InlineCode') {
        return {
            from: node.from,
            to: node.to,
            insert: store.create(getInlineCodeContent(text, node)),
        };
    }

    if (PROTECTED_NODE_NAMES.has(node.name)) {
        return {
            from: node.from,
            to: node.to,
            insert: store.create(getNodeText(text, node)),
        };
    }

    return null;
}

function applyTextEdits(text: string, edits: TextChange[]): string {
    let updatedText = text;

    // Edits come from disjoint AST nodes visited left-to-right, so applying in reverse keeps offsets valid.
    for (const edit of [...edits].reverse()) {
        updatedText = `${updatedText.slice(0, edit.from)}${edit.insert}${updatedText.slice(edit.to)}`;
    }

    return updatedText;
}

function applyLezerFormattingEdits(text: string, store: PlaceholderStore): string {
    const tree = MARKDOWN_PARSER.parse(text);
    const edits: TextChange[] = [];

    tree.iterate({
        enter: (node: SyntaxNodeRef) => {
            if (SEMANTIC_NODE_NAMES.has(node.name)) {
                const edit = createSemanticNodeEdit(text, node.node, store);
                if (edit) {
                    edits.push(edit);
                }
                return false;
            }

            if (INLINE_MARK_NODE_NAMES.has(node.name)) {
                edits.push({
                    from: node.from,
                    to: node.to,
                    insert: '',
                });
            }

            return true;
        },
    });

    return applyTextEdits(text, edits);
}

function clearAlertTitleLine(line: string): string | null {
    const parsedAlertLine = parseGitHubAlertTitleLine(line);
    if (parsedAlertLine) {
        return 'title' in parsedAlertLine ? parsedAlertLine.title : '';
    }

    const plainAlertMatch = PLAIN_ALERT_TITLE_LINE_REGEX.exec(line);
    if (!plainAlertMatch) {
        return null;
    }

    return plainAlertMatch[2]?.trim() ?? '';
}

function clearStructuralLineFormatting(line: string): string {
    const clearedAlertTitleLine = clearAlertTitleLine(line);
    if (clearedAlertTitleLine !== null) {
        return clearedAlertTitleLine;
    }

    let updatedLine = line.replace(BLOCKQUOTE_PREFIX_PATTERN, '').replace(HEADING_PREFIX_REGEX, '');
    let strippedListSyntax = false;

    while (true) {
        const withoutListMarker = updatedLine.replace(LIST_MARKER_REGEX, '');
        if (withoutListMarker !== updatedLine) {
            updatedLine = withoutListMarker;
            strippedListSyntax = true;
            continue;
        }

        const withoutTaskMarker = updatedLine.replace(TASK_LIST_MARKER_REGEX, '');
        if (withoutTaskMarker !== updatedLine) {
            updatedLine = withoutTaskMarker;
            strippedListSyntax = true;
            continue;
        }

        break;
    }

    return strippedListSyntax ? updatedLine.trimStart() : updatedLine;
}

function stripPairedHtmlFormattingTags(text: string): string {
    let updatedText = text;

    for (const regex of HTML_FORMATTING_TAG_REGEXES) {
        updatedText = updatedText.replace(regex, '$1');
    }

    return updatedText;
}

function stripMarkdownInlineFormatting(text: string): string {
    return text.replace(HIGHLIGHT_FORMAT_REGEX, '$1').replace(UNDERLINE_FORMAT_REGEX, '$1');
}

function createExplicitSelection(range: SelectionRange, updatedTextLength: number): ExplicitCursorSelection {
    const selectionStartsAtRangeStart = range.anchor <= range.head;

    return selectionStartsAtRangeStart
        ? {
              anchorBasePos: range.from,
              anchorOffset: 0,
              headBasePos: range.from,
              headOffset: updatedTextLength,
          }
        : {
              anchorBasePos: range.from,
              anchorOffset: updatedTextLength,
              headBasePos: range.from,
              headOffset: 0,
          };
}

function clearMarkdownFormattingSelectionText(text: string): string {
    const store = createPlaceholderStore(text);
    let updatedText = applyLezerFormattingEdits(text, store);
    updatedText = updatedText
        .split('\n')
        .map((line) => clearStructuralLineFormatting(line))
        .join('\n');

    for (let pass = 0; pass < MAX_CLEARING_PASSES; pass += 1) {
        const nextText = stripMarkdownInlineFormatting(stripPairedHtmlFormattingTags(updatedText));
        if (nextText === updatedText) {
            break;
        }
        updatedText = nextText;
    }

    return store.restore(updatedText);
}

export function createClearFormattingCommand(view: EditorView): () => boolean {
    return () => {
        const state = view.state;
        const changes: TextChange[] = [];
        const explicitSelectionsByIndex = new Map<number, ExplicitCursorSelection>();

        state.selection.ranges.forEach((range, index) => {
            if (range.empty) {
                return;
            }

            const selectedText = state.doc.sliceString(range.from, range.to);
            const updatedText = clearMarkdownFormattingSelectionText(selectedText);
            if (updatedText === selectedText) {
                return;
            }

            changes.push({
                from: range.from,
                to: range.to,
                insert: updatedText,
            });
            explicitSelectionsByIndex.set(index, createExplicitSelection(range, updatedText.length));
        });

        if (changes.length === 0) {
            return false;
        }

        dispatchChangesWithSelections(view, changes, explicitSelectionsByIndex);
        view.focus();
        return true;
    };
}
