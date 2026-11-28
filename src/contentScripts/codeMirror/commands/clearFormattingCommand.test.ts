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
                'Link to [Case Test][UpPeR] and ref [^1]',
                'Visit https://example.com/++foo++',
                '[^1]: Footnote1',
                '[UpPeR]: https://example.com/++reference++',
            ].join('\n'),
            expected: [
                'Link to [Case Test][UpPeR] and ref [^1]',
                'Visit https://example.com/++foo++',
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
});
