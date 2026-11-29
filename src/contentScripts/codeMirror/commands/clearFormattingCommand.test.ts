// @vitest-environment jsdom
import { EditorSelection } from '@codemirror/state';
import type { BlockContext, InlineContext, Line, MarkdownConfig } from '@lezer/markdown';

import { createEditorHarness } from '../shared/testUtils';
import { createClearFormattingCommand } from './clearFormattingCommand';

const RESOURCE_ID = ':/5622253ddc404beaa9becd86d48095c5';

function runCommand(input: string): string {
    const harness = createEditorHarness(input, { rawInput: true });

    try {
        harness.view.dispatch({
            selection: EditorSelection.range(0, input.length),
        });
        const command = createClearFormattingCommand(harness.view);
        command();
        return harness.getText();
    } finally {
        harness.destroy();
    }
}

function runCommandOnSubstring(
    doc: string,
    substring: string
): { changed: boolean; text: string; selectedText: string } {
    const from = doc.indexOf(substring);
    if (from === -1) {
        throw new Error(`Substring not found in document: ${substring}`);
    }

    const harness = createEditorHarness(doc, { rawInput: true });

    try {
        harness.view.dispatch({
            selection: EditorSelection.range(from, from + substring.length),
        });
        const command = createClearFormattingCommand(harness.view);
        const changed = command();
        const selection = harness.getSelection();
        const selectedText = harness.view.state.doc.sliceString(
            Math.min(selection.anchor, selection.head),
            Math.max(selection.anchor, selection.head)
        );
        return { changed, text: harness.getText(), selectedText };
    } finally {
        harness.destroy();
    }
}

const DOLLAR_SIGN_CHARCODE = 36;
const BACKSLASH_CHARCODE = 92;
// Matches a `$$` block-math opener, optionally inside a blockquote (`> $$`).
const MATH_BLOCK_START_REGEX = /^(?:\s*>\s*)?\$\$/;
// Matches a `$$` block-math closer at the end of a line.
const MATH_BLOCK_END_REGEX = /\$\$\s*$/;

/**
 * Joplin's editor marks `$...$` as `InlineMath` and `$$...$$` as `BlockMath`. That grammar is
 * app-internal, so tests approximate it here without the nested TeX parse.
 *
 * @see https://github.com/laurent22/joplin/blob/dev/packages/editor/CodeMirror/extensions/markdownMathExtension.ts
 */
const inlineMathConfig: MarkdownConfig = {
    defineNodes: [{ name: 'InlineMath' }],
    parseInline: [
        {
            name: 'InlineMath',
            after: 'InlineCode',
            parse(cx: InlineContext, current: number, pos: number): number {
                const prevCharCode = pos - 1 >= 0 ? cx.char(pos - 1) : -1;
                const nextCharCode = cx.char(pos + 1);
                if (
                    current !== DOLLAR_SIGN_CHARCODE ||
                    prevCharCode === DOLLAR_SIGN_CHARCODE ||
                    nextCharCode === DOLLAR_SIGN_CHARCODE ||
                    /\s/.test(String.fromCharCode(nextCharCode))
                ) {
                    return -1;
                }

                const start = pos;
                let escaped = false;
                for (pos++; pos < cx.end && (escaped || cx.char(pos) !== DOLLAR_SIGN_CHARCODE); pos++) {
                    escaped = !escaped && cx.char(pos) === BACKSLASH_CHARCODE;
                }

                if (pos === cx.end || /\s/.test(String.fromCharCode(cx.char(pos - 1)))) {
                    return -1;
                }

                return cx.addElement(cx.elt('InlineMath', start, pos + 1));
            },
        },
    ],
};

const blockMathConfig: MarkdownConfig = {
    defineNodes: [{ name: 'BlockMath', block: true }],
    parseBlock: [
        {
            name: 'BlockMath',
            before: 'Blockquote',
            parse(cx: BlockContext, line: Line): boolean {
                const startMatch = MATH_BLOCK_START_REGEX.exec(line.text);
                if (!startMatch) {
                    return false;
                }

                const from = cx.lineStart + startMatch[0].length - 2;
                let endsOnStartLine = MATH_BLOCK_END_REGEX.test(line.text.slice(startMatch[0].length));
                while (!endsOnStartLine && cx.nextLine()) {
                    endsOnStartLine = MATH_BLOCK_END_REGEX.test(line.text);
                }

                cx.addElement(cx.elt('BlockMath', from, cx.lineStart + line.text.length));
                cx.nextLine();
                return true;
            },
            endLeaf: (_cx, line) => MATH_BLOCK_START_REGEX.test(line.text),
        },
    ],
};

function runCommandWithMath(input: string): string {
    const harness = createEditorHarness(input, {
        rawInput: true,
        markdownExtensions: [inlineMathConfig, blockMathConfig],
    });

    try {
        harness.view.dispatch({ selection: EditorSelection.range(0, input.length) });
        createClearFormattingCommand(harness.view)();
        return harness.getText();
    } finally {
        harness.destroy();
    }
}

describe('createClearFormattingCommand', () => {
    test.each([
        {
            name: 'removes supported inline markdown formatting markers',
            input: '**_Bold Italic_** ~~Strike~~ ==Highlight== ++Underline++ ^Sup^ ~Sub~',
            expected: 'Bold Italic Strike Highlight Underline Sup Sub',
        },
        {
            name: 'leaves incomplete standard markdown delimiters to the parser instead of regex fallbacks',
            input: '**Bold and _italic',
            expected: '**Bold and _italic',
        },
        {
            name: 'preserves headings, blockquotes, and setext underlines while clearing inline formatting',
            input: ['> ## **Title**', 'Setext **Heading**', '=====', '| **A** | [B](https://example.com/path) |'].join(
                '\n'
            ),
            expected: ['> ## Title', 'Setext Heading', '=====', '| A | [B](https://example.com/path) |'].join('\n'),
        },
        {
            name: 'preserves numbered, nested, and task list markers while clearing inline formatting',
            input: ['1. **Item**', '  - - _Sub-item_', '- [ ] ~~Task~~', '  1. [x] ++Done++'].join('\n'),
            expected: ['1. Item', '  - - Sub-item', '- [ ] Task', '  1. [x] Done'].join('\n'),
        },
        {
            name: 'preserves markdown links, images, and html images as-is',
            input: [
                '[Joplin Cloud](https://joplinapp.org/plans/)',
                '![External](https://example.com/image.png)',
                '![**Alt**][external-image]',
                `![Resource](${RESOURCE_ID})`,
                '<img src="https://example.com/external.png" alt="External">',
                `<img src="${RESOURCE_ID}" alt="Resource">`,
            ].join('\n'),
            expected: [
                '[Joplin Cloud](https://joplinapp.org/plans/)',
                '![External](https://example.com/image.png)',
                '![**Alt**][external-image]',
                `![Resource](${RESOURCE_ID})`,
                '<img src="https://example.com/external.png" alt="External">',
                `<img src="${RESOURCE_ID}" alt="Resource">`,
            ].join('\n'),
        },
        {
            name: 'clears formatting around and inside link labels while preserving destinations and titles',
            input: [
                '**[Label](https://example.com/a_(b) "title")**',
                '[**Bold** ==Mark==](https://example.com/++foo++_bar_)',
                '[**Case Test**][++UpPeR++]',
            ].join('\n'),
            expected: [
                '[Label](https://example.com/a_(b) "title")',
                '[Bold Mark](https://example.com/++foo++_bar_)',
                '[Case Test][++UpPeR++]',
            ].join('\n'),
        },
        {
            name: 'preserves reference links, reference definitions, bare URLs, and footnotes',
            input: [
                'Link to [Case Test][UpPeR] and ref [^1] and [^2]',
                'Visit https://example.com/++foo++ and approx ~10 to ~20',
                '[^1]: Footnote1',
                '[UpPeR]: https://example.com/++reference++',
            ].join('\n'),
            expected: [
                'Link to [Case Test][UpPeR] and ref [^1] and [^2]',
                'Visit https://example.com/++foo++ and approx ~10 to ~20',
                '[^1]: Footnote1',
                '[UpPeR]: https://example.com/++reference++',
            ].join('\n'),
        },
        {
            name: 'preserves table structure while clearing inline cell formatting',
            input: [
                '| **Name** | [Site](https://example.com/a_(b)) |',
                '| --- | --- |',
                '| `**Literal**` | ~~Done~~ |',
            ].join('\n'),
            expected: ['| Name | [Site](https://example.com/a_(b)) |', '| --- | --- |', '| **Literal** | Done |'].join(
                '\n'
            ),
        },
        {
            name: 'removes inline code markers while preserving fenced and indented code blocks untouched',
            input: [
                '`**bold**` and `[link](https://example.com) and ~~strike~~`',
                '```ts',
                '> not a quote',
                '**literal** and ==mark== and <strong>tag</strong>',
                '```',
                '~~~',
                '++under++ and ==mark==',
                '~~~',
                '',
                '    const x = ++value++; // **comment**',
            ].join('\n'),
            expected: [
                '**bold** and [link](https://example.com) and ~~strike~~',
                '```ts',
                '> not a quote',
                '**literal** and ==mark== and <strong>tag</strong>',
                '```',
                '~~~',
                '++under++ and ==mark==',
                '~~~',
                '',
                '    const x = ++value++; // **comment**',
            ].join('\n'),
        },
        {
            name: 'removes supported html formatting tags including nested tags and formatted attributes',
            input: '<sup>Sup</sup> <sub>Sub</sub> <strong>Bold</strong> <em>Italic</em> <span><span>Nested</span></span> <span data-x="==y==">==Text==</span>',
            expected: 'Sup Sub Bold Italic Nested Text',
        },
        {
            name: 'preserves GitHub alert markers while clearing inline formatting in alert content',
            input: ['> [!NOTE]', '> body', '> [!WARNING] **Custom** title', '> **bold** body'].join('\n'),
            expected: ['> [!NOTE]', '> body', '> [!WARNING] Custom title', '> bold body'].join('\n'),
        },
        {
            name: 'preserves thematic break lines',
            input: ['***', '* * *', '---', '- - -', '___', '_ _ _', '> ---', '> * * *'].join('\n'),
            expected: ['***', '* * *', '---', '- - -', '___', '_ _ _', '> ---', '> * * *'].join('\n'),
        },
        {
            name: 'leaves backslash-escaped highlight, underline, superscript, and subscript delimiters untouched',
            input: '\\==a== \\++b++ \\^c^ \\~d~ ==e\\== ^f\\^',
            expected: '\\==a== \\++b++ \\^c^ \\~d~ ==e\\== ^f\\^',
        },
    ])('$name', ({ input, expected }) => {
        expect(runCommand(input)).toBe(expected);
    });

    test('returns false for a cursor-only selection', () => {
        const harness = createEditorHarness('|**Bold**');

        try {
            const command = createClearFormattingCommand(harness.view);

            expect(command()).toBe(false);
            expect(harness.getText()).toBe('**Bold**');
        } finally {
            harness.destroy();
        }
    });

    test('clears multiple non-empty selections independently', () => {
        const harness = createEditorHarness(['**Bold**', '', '> ## **[Label](https://example.com)**'].join('\n'));

        try {
            const line1 = harness.view.state.doc.line(1);
            const line3 = harness.view.state.doc.line(3);

            harness.view.dispatch({
                selection: EditorSelection.create([
                    EditorSelection.range(line1.from, line1.to),
                    EditorSelection.range(line3.from, line3.to),
                ]),
            });

            const command = createClearFormattingCommand(harness.view);

            expect(command()).toBe(true);
            expect(harness.getText()).toBe(['Bold', '', '> ## [Label](https://example.com)'].join('\n'));
            expect(
                harness.view.state.selection.ranges.map((range) =>
                    harness.view.state.doc.sliceString(range.from, range.to)
                )
            ).toEqual(['Bold', '> ## [Label](https://example.com)']);
        } finally {
            harness.destroy();
        }
    });

    test('preserves reversed selection direction after replacing selected text', () => {
        const harness = createEditorHarness('**Bold**', { rawInput: true });

        try {
            harness.view.dispatch({
                selection: EditorSelection.create([EditorSelection.range(8, 0)]),
            });

            const command = createClearFormattingCommand(harness.view);

            expect(command()).toBe(true);
            expect(harness.getText()).toBe('Bold');
            expect(harness.getSelection()).toEqual({ anchor: 4, head: 0 });
        } finally {
            harness.destroy();
        }
    });

    describe('partial selections using the live syntax tree', () => {
        test('preserves selections inside a fenced code block', () => {
            const doc = ['```ts', 'const a = **literal**;', 'const b = ==mark==;', '```'].join('\n');
            const selected = ['const a = **literal**;', 'const b = ==mark==;'].join('\n');

            const result = runCommandOnSubstring(doc, selected);

            expect(result.changed).toBe(false);
            expect(result.text).toBe(doc);
        });

        test('clears prose before a fenced code block while protecting selected lines inside it', () => {
            const doc = ['**Before** text', '```ts', 'const a = **literal**;', '```'].join('\n');
            const selected = ['**Before** text', '```ts', 'const a = **literal**;'].join('\n');

            const result = runCommandOnSubstring(doc, selected);

            expect(result.changed).toBe(true);
            expect(result.text).toBe(['Before text', '```ts', 'const a = **literal**;', '```'].join('\n'));
        });

        test('preserves selections inside an indented code block', () => {
            const doc = ['Intro', '', '    const x = ++value++; // **bold**'].join('\n');

            const result = runCommandOnSubstring(doc, '++value++; // **bold**');

            expect(result.changed).toBe(false);
            expect(result.text).toBe(doc);
        });

        test('preserves selections inside URLs and images', () => {
            const linkDoc = 'See [Label](https://example.com/++foo++_bar_^2^~a~)';
            const linkResult = runCommandOnSubstring(linkDoc, '++foo++_bar_^2^~a~');
            expect(linkResult.changed).toBe(false);
            expect(linkResult.text).toBe(linkDoc);

            const bareUrlDoc = 'Visit https://example.com/++foo++_bar_';
            const bareUrlResult = runCommandOnSubstring(bareUrlDoc, '++foo++_bar_');
            expect(bareUrlResult.changed).toBe(false);
            expect(bareUrlResult.text).toBe(bareUrlDoc);

            const imageDoc = '![**Alt**](https://example.com/image.png)';
            const imageResult = runCommandOnSubstring(imageDoc, '**Alt**');
            expect(imageResult.changed).toBe(false);
            expect(imageResult.text).toBe(imageDoc);
        });

        test('removes surrounding inline code backticks while preserving literal code content on partial selections', () => {
            const doc = 'Use `foo **bar** ==baz== ^2^ ~x~` here';

            const insideResult = runCommandOnSubstring(doc, '**bar** ==baz== ^2^ ~x~');
            expect(insideResult.changed).toBe(true);
            expect(insideResult.text).toBe('Use foo **bar** ==baz== ^2^ ~x~ here');
            expect(insideResult.selectedText).toBe('**bar** ==baz== ^2^ ~x~');

            const straddlingResult = runCommandOnSubstring(doc, '`foo **bar**');
            expect(straddlingResult.changed).toBe(true);
            expect(straddlingResult.text).toBe('Use foo **bar** ==baz== ^2^ ~x~ here');
            expect(straddlingResult.selectedText).toBe('foo **bar**');
        });

        test('extends and clears bold, strike, highlight, and html spans overlapped by a partial selection', () => {
            const boldDoc = '**hello world**';

            const insideBold = runCommandOnSubstring(boldDoc, 'hello');
            expect(insideBold.changed).toBe(true);
            expect(insideBold.text).toBe('hello world');
            expect(insideBold.selectedText).toBe('hello');

            const openingSlice = runCommandOnSubstring(boldDoc, '**hello');
            expect(openingSlice.changed).toBe(true);
            expect(openingSlice.text).toBe('hello world');
            expect(openingSlice.selectedText).toBe('hello');

            const closingSlice = runCommandOnSubstring(boldDoc, 'world**');
            expect(closingSlice.changed).toBe(true);
            expect(closingSlice.text).toBe('hello world');
            expect(closingSlice.selectedText).toBe('world');

            const strikeDoc = 'Test ~~ABC~~';
            const strikeSlice = runCommandOnSubstring(strikeDoc, 'Test ~~AB');
            expect(strikeSlice.changed).toBe(true);
            expect(strikeSlice.text).toBe('Test ABC');
            expect(strikeSlice.selectedText).toBe('Test AB');

            const highlightDoc = 'open `==` and ==source== note';
            const highlightSlice = runCommandOnSubstring(highlightDoc, 'source');
            expect(highlightSlice.changed).toBe(true);
            expect(highlightSlice.text).toBe('open `==` and source note');
            expect(highlightSlice.selectedText).toBe('source');

            const htmlDoc = 'open <strong>source</strong> note';
            const htmlSlice = runCommandOnSubstring(htmlDoc, 'source');
            expect(htmlSlice.changed).toBe(true);
            expect(htmlSlice.text).toBe('open source note');
            expect(htmlSlice.selectedText).toBe('source');
        });

        test('clears only overlapped spans in nested formatting without clearing untouched inner siblings', () => {
            const nestedInnerResult = runCommandOnSubstring('**hello _world_**', '_world_');
            expect(nestedInnerResult.changed).toBe(true);
            expect(nestedInnerResult.text).toBe('hello world');
            expect(nestedInnerResult.selectedText).toBe('world');

            const outerOnlyBoldResult = runCommandOnSubstring('**hello _world_ foo**', 'hello');
            expect(outerOnlyBoldResult.changed).toBe(true);
            expect(outerOnlyBoldResult.text).toBe('hello _world_ foo');
            expect(outerOnlyBoldResult.selectedText).toBe('hello');

            const outerOnlyHighlightResult = runCommandOnSubstring('==foo **bar** baz==', 'foo');
            expect(outerOnlyHighlightResult.changed).toBe(true);
            expect(outerOnlyHighlightResult.text).toBe('foo **bar** baz');
            expect(outerOnlyHighlightResult.selectedText).toBe('foo');
        });

        test('deduplicates deletions when multiple selections overlap the same formatted span', () => {
            const doc = '**hello world**';
            const harness = createEditorHarness(doc, { rawInput: true });

            try {
                harness.view.dispatch({
                    selection: EditorSelection.create([EditorSelection.range(2, 7), EditorSelection.range(8, 13)]),
                });

                const command = createClearFormattingCommand(harness.view);

                expect(command()).toBe(true);
                expect(harness.getText()).toBe('hello world');
                expect(
                    harness.view.state.selection.ranges.map((range) =>
                        harness.view.state.doc.sliceString(range.from, range.to)
                    )
                ).toEqual(['hello', 'world']);
            } finally {
                harness.destroy();
            }
        });

        test('clears a span whose closing delimiter is far beyond the initially parsed region', () => {
            const filler = 'filler\n\n'.repeat(5000);
            const doc = `${filler}foo **bar\n${'word\n'.repeat(2000)}qux** end`;
            const result = runCommandOnSubstring(doc, 'bar');

            expect(result.changed).toBe(true);
            expect(result.text).toBe(`${filler}foo bar\n${'word\n'.repeat(2000)}qux end`);
        });
    });

    describe('spans across lines and blocks', () => {
        test.each([
            {
                name: 'clears highlight and underline spans that cross soft line breaks in a paragraph',
                input: ['==foo', 'bar== and ++baz', 'qux++'].join('\n'),
                expected: ['foo', 'bar and baz', 'qux'].join('\n'),
            },
            {
                name: 'clears multi-line highlight spans inside blockquotes and list items',
                input: ['> ==foo', '> bar==', '', '- ==baz', '  qux=='].join('\n'),
                expected: ['> foo', '> bar', '', '- baz', '  qux'].join('\n'),
            },
            {
                name: 'does not pair highlight delimiters across separate paragraphs',
                input: ['Some ==text', '', 'more== here'].join('\n'),
                expected: ['Some ==text', '', 'more== here'].join('\n'),
            },
            {
                name: 'does not pair delimiters between a heading and the following paragraph',
                input: ['# Heading ==a', 'body== text ++b', 'c++'].join('\n'),
                expected: ['# Heading ==a', 'body== text b', 'c'].join('\n'),
            },
            {
                name: 'does not pair html tags across separate paragraphs',
                input: ['<b>one', '', 'two</b>'].join('\n'),
                expected: ['<b>one', '', 'two</b>'].join('\n'),
            },
            {
                name: 'clears regex spans inside table cells without pairing across cells',
                input: ['| ==a== | ==b | c== |', '| --- | --- | --- |'].join('\n'),
                expected: ['| a | ==b | c== |', '| --- | --- | --- |'].join('\n'),
            },
        ])('$name', ({ input, expected }) => {
            expect(runCommand(input)).toBe(expected);
        });

        test('clears a multi-line highlight span when only its second line is selected', () => {
            const result = runCommandOnSubstring(['Intro ==foo', 'bar== end'].join('\n'), 'bar');

            expect(result.changed).toBe(true);
            expect(result.text).toBe(['Intro foo', 'bar end'].join('\n'));
            expect(result.selectedText).toBe('bar');
        });
    });

    describe('math', () => {
        test.each([
            {
                name: 'preserves superscript and subscript syntax inside inline math',
                input: '$x^2^ = y~i~$ and ^sup^ ~sub~',
                expected: '$x^2^ = y~i~$ and sup sub',
            },
            {
                name: 'preserves emphasis, highlight, and html-like syntax inside inline math',
                input: '**bold** $a*b*c + ==d== + <b>e</b>$ ==hi==',
                expected: 'bold $a*b*c + ==d== + <b>e</b>$ hi',
            },
            {
                name: 'preserves block math content while clearing surrounding prose',
                input: ['**Before**', '', '$$', 'x^2^ + y~i~ + a*b*c', '$$', '', '==After=='].join('\n'),
                expected: ['Before', '', '$$', 'x^2^ + y~i~ + a*b*c', '$$', '', 'After'].join('\n'),
            },
            {
                name: 'preserves single-line block math',
                input: '$$ x^2^ + y~i~ $$',
                expected: '$$ x^2^ + y~i~ $$',
            },
        ])('$name', ({ input, expected }) => {
            expect(runCommandWithMath(input)).toBe(expected);
        });
    });
});
