// @vitest-environment jsdom
import TurndownService from '@joplin/turndown';
import MarkdownIt from 'markdown-it';

import { SHOW_ALERT_BACKGROUND_SETTING } from '../../settingKeys';
import markdownItPlugin from './markdownItPlugin';

function renderHtml(markdown: string, settings: Record<string, unknown> = {}): string {
    const md = new MarkdownIt();
    const module = markdownItPlugin() as { plugin: (md: MarkdownIt, options: unknown) => void };
    module.plugin(md, { settingValue: (key: string) => settings[key] });
    return md.render(markdown);
}

function render(markdown: string, settings?: Record<string, unknown>): DocumentFragment {
    const template = document.createElement('template');
    template.innerHTML = renderHtml(markdown, settings);
    return template.content;
}

/** Text of the first alert title as displayed, without the hidden Markdown source. */
function getDisplayedTitle(fragment: DocumentFragment): string | undefined {
    const title = fragment.querySelector('.markdown-alert-title')?.cloneNode(true) as Element | undefined;
    title?.querySelector('.joplin-source')?.remove();
    return title?.textContent;
}

/** Converts Markdown to HTML and back, as Joplin does when a note is saved from the Rich Text Editor. */
function roundTrip(markdown: string, editHtml = (html: string) => html): string {
    const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
    return turndown.turndown(editHtml(renderHtml(markdown)));
}

describe('alert rendering', () => {
    test('renders an alert with its type as the default title', () => {
        const fragment = render('> [!NOTE]\n> Body **bold**');
        const alert = fragment.querySelector('.markdown-alert.markdown-alert-note');

        expect(getDisplayedTitle(fragment)).toBe('Note');
        expect(alert?.querySelector('.markdown-alert-title svg')).not.toBeNull();
        expect(alert?.querySelector('strong')?.textContent).toBe('bold');
    });

    test('renders a custom title and matches the type case-insensitively', () => {
        const fragment = render('> [!warning] Custom title\n> Body');

        expect(fragment.querySelector('.markdown-alert-warning')).not.toBeNull();
        expect(getDisplayedTitle(fragment)).toBe('Custom title');
    });

    test('escapes HTML in custom titles', () => {
        const fragment = render('> [!NOTE] <img src="x"> & more');

        expect(fragment.querySelector('img')).toBeNull();
        expect(getDisplayedTitle(fragment)).toBe('<img src="x"> & more');
    });

    test('renders an alert nested in another alert', () => {
        const fragment = render('> [!NOTE]\n> Outer\n>\n> > [!TIP]\n> > Inner');

        expect(fragment.querySelector('.markdown-alert-note > .markdown-alert-tip')).not.toBeNull();
    });

    test.each(['> Plain quote', '> [!UNKNOWN]\n> Body', '> Text\n> [!NOTE]', '[!NOTE]', '> - [!NOTE]', '>'])(
        'does not render an alert for %j',
        (markdown) => {
            expect(render(markdown).querySelector('.markdown-alert')).toBeNull();
        }
    );
});

describe('alert background setting', () => {
    const markdown = '> [!NOTE]\n> Body';

    test('shows the background by default', () => {
        expect(render(markdown).querySelector('.markdown-alert-no-bg')).toBeNull();
    });

    test('marks alerts with the no-background class when the setting is disabled', () => {
        const fragment = render(markdown, { [SHOW_ALERT_BACKGROUND_SETTING]: false });
        expect(fragment.querySelector('.markdown-alert.markdown-alert-no-bg')).not.toBeNull();
    });
});

describe('Rich Text Editor round trip', () => {
    test.each([
        ['default title', '> [!NOTE]\n> Body **bold**'],
        ['lowercase type', '> [!note]\n> Body'],
        ['custom title with special characters', '> [!WARNING] A *title* & [x] <b> "q"\n> Body'],
        ['title without a body', '> [!TIP] Only a title'],
        ['multiple paragraphs', '> [!NOTE]\n> One\n> \n> Two'],
        ['nested alert', '> [!NOTE]\n> Outer\n> \n> > [!TIP] Inner title\n> > Inner'],
        ['surrounding text', 'Before\n\n> [!NOTE]\n> Body\n\nAfter'],
        ['plain blockquote', '> Plain quote'],
    ])('preserves %s', (_name, markdown) => {
        expect(roundTrip(markdown)).toBe(markdown);
    });

    test('keeps the marker on its own line when the body starts with a list', () => {
        const converted = roundTrip('> [!NOTE]\n> - One');

        expect(converted).toMatch(/^> \[!NOTE\]\n> \n> - +One$/);
        expect(roundTrip(converted)).toBe(converted);
    });

    test('keeps edits made to the alert body', () => {
        const edited = roundTrip('> [!NOTE] Title\n> Body', (html) => html.replace('Body', 'Edited</p><p>Added'));
        expect(edited).toBe('> [!NOTE] Title\n> Edited\n> \n> Added');
    });
});
