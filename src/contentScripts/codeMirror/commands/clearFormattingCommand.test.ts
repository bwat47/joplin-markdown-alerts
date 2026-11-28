// @vitest-environment jsdom
import { EditorSelection } from '@codemirror/state';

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

function runCommandOnSubstring(doc: string, substring: string): { changed: boolean; text: string } {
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
        return { changed, text: harness.getText() };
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
            name: 'does not rewrite literal text that matches the old printable placeholder format',
            input: '@@MDCLR0@@ `code` [Link](https://example.com)',
            expected: '@@MDCLR0@@ code [Link](https://example.com)',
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
            name: 'removes supported html formatting tags',
            input: '<sup>Sup</sup> <sub>Sub</sub> <strong>Bold</strong> <em>Italic</em>',
            expected: 'Sup Sub Bold Italic',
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

        test('preserves selections inside inline code without including the backticks', () => {
            const doc = 'Use `foo **bar** ==baz== ^2^ ~x~` here';

            const insideResult = runCommandOnSubstring(doc, '**bar** ==baz== ^2^ ~x~');
            expect(insideResult.changed).toBe(false);
            expect(insideResult.text).toBe(doc);

            const straddlingResult = runCommandOnSubstring(doc, '`foo **bar**');
            expect(straddlingResult.changed).toBe(false);
            expect(straddlingResult.text).toBe(doc);
        });

        test('preserves selections inside URLs', () => {
            const linkDoc = 'See [Label](https://example.com/++foo++_bar_^2^~a~)';
            const linkResult = runCommandOnSubstring(linkDoc, '++foo++_bar_^2^~a~');
            expect(linkResult.changed).toBe(false);
            expect(linkResult.text).toBe(linkDoc);

            const bareUrlDoc = 'Visit https://example.com/++foo++_bar_';
            const bareUrlResult = runCommandOnSubstring(bareUrlDoc, '++foo++_bar_');
            expect(bareUrlResult.changed).toBe(false);
            expect(bareUrlResult.text).toBe(bareUrlDoc);
        });

        test('does not strip opening or closing markers when a selection straddles a bold or strike span', () => {
            const boldDoc = '**hello world**';

            const openingSlice = runCommandOnSubstring(boldDoc, '**hello');
            expect(openingSlice.changed).toBe(false);
            expect(openingSlice.text).toBe(boldDoc);

            const closingSlice = runCommandOnSubstring(boldDoc, 'world**');
            expect(closingSlice.changed).toBe(false);
            expect(closingSlice.text).toBe(boldDoc);

            const strikeDoc = '~~hello~~';
            const strikeOpeningSlice = runCommandOnSubstring(strikeDoc, '~~hello~');
            expect(strikeOpeningSlice.changed).toBe(false);
            expect(strikeOpeningSlice.text).toBe(strikeDoc);

            const strikeClosingSlice = runCommandOnSubstring(strikeDoc, '~hello~~');
            expect(strikeClosingSlice.changed).toBe(false);
            expect(strikeClosingSlice.text).toBe(strikeDoc);
        });

        test('clears a fully selected inner italic span inside a surrounding bold span', () => {
            const doc = '**hello _world_**';

            const result = runCommandOnSubstring(doc, '_world_');

            expect(result.changed).toBe(true);
            expect(result.text).toBe('**hello world**');
        });
    });
});
