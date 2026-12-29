import { findBlockquoteMarkerOffsets, parseGitHubAlertTitleLine } from './alertParsing';

describe('parseGitHubAlertTitleLine', () => {
    test('returns null for non-alert lines', () => {
        expect(parseGitHubAlertTitleLine('[!NOTE] Title')).toBeNull();
        expect(parseGitHubAlertTitleLine('> [NOTE] Title')).toBeNull();
        expect(parseGitHubAlertTitleLine('> [!unknown] Title')).toBeNull();
    });

    test('parses new types', () => {
        expect(parseGitHubAlertTitleLine('> [!abstract]')).toMatchObject({ type: 'abstract' });
        expect(parseGitHubAlertTitleLine('> [!BUG] My bug')).toMatchObject({ type: 'bug', title: 'My bug' });
    });

    test('parses type-only title line', () => {
        const line = '> [!NOTE]';
        const parsed = parseGitHubAlertTitleLine(line);
        expect(parsed).toMatchObject({
            type: 'note',
            markerRange: { from: 2, to: 9 },
        });
        if (!parsed) throw new Error('Expected parsed result');
        expect(line.slice(parsed.markerRange.from, parsed.markerRange.to)).toBe('[!NOTE]');
    });

    test('parses nested blockquote type-only title line (compact)', () => {
        const line = '>> [!NOTE]';
        const parsed = parseGitHubAlertTitleLine(line);
        expect(parsed).toMatchObject({
            type: 'note',
        });
        if (!parsed) throw new Error('Expected parsed result');
        expect(line.slice(parsed.markerRange.from, parsed.markerRange.to)).toBe('[!NOTE]');
    });

    test('parses nested blockquote title line with custom title (spaced)', () => {
        const line = '> > [!warning] Optional title';
        const parsed = parseGitHubAlertTitleLine(line);

        if (!parsed || !('title' in parsed)) throw new Error('Expected a titled alert result');

        expect(parsed.type).toBe('warning');
        expect(parsed.title).toBe('Optional title');
        expect(line.slice(parsed.markerRange.from, parsed.markerRange.to)).toBe('[!warning]');
    });

    test('parses title line with custom title (case-insensitive type)', () => {
        const line = '> [!warning] Optional title';
        const parsed = parseGitHubAlertTitleLine(line);

        expect(parsed).not.toBeNull();
        expect(parsed && 'title' in parsed).toBe(true);

        if (!parsed || !('title' in parsed)) throw new Error('Expected a titled alert result');

        expect(parsed.type).toBe('warning');
        expect(parsed.title).toBe('Optional title');
        expect(line.slice(parsed.markerRange.from, parsed.markerRange.to)).toBe('[!warning]');
    });

    test('preserves marker length using original type casing', () => {
        const line = '> [!Tip] My title';
        const parsed = parseGitHubAlertTitleLine(line);

        if (!parsed || !('title' in parsed)) throw new Error('Expected a titled alert result');

        expect(parsed.type).toBe('tip');
        expect(parsed.title).toBe('My title');
        expect(line.slice(parsed.markerRange.from, parsed.markerRange.to)).toBe('[!Tip]');
    });

    test('trims the title and computes ranges with extra whitespace', () => {
        const line = '   >    [!NOTE]   Title  ';
        const parsed = parseGitHubAlertTitleLine(line);

        if (!parsed || !('title' in parsed)) throw new Error('Expected a titled alert result');

        expect(parsed.type).toBe('note');
        expect(parsed.title).toBe('Title');
        expect(line.slice(parsed.titleRange.from, parsed.titleRange.to)).toBe('Title');
        expect(line.slice(parsed.markerRange.from, parsed.markerRange.to)).toBe('[!NOTE]');
    });
});

describe('findBlockquoteMarkerOffsets', () => {
    test('returns offsets of each marker in the leading blockquote prefix', () => {
        expect(findBlockquoteMarkerOffsets('> text')).toEqual([0]);
        expect(findBlockquoteMarkerOffsets('  > > text')).toEqual([2, 4]);
        expect(findBlockquoteMarkerOffsets('>>text')).toEqual([0, 1]);
    });

    test('ignores markers inside the line content', () => {
        expect(findBlockquoteMarkerOffsets('> a > b')).toEqual([0]);
    });

    test('returns an empty array for non-blockquote lines', () => {
        expect(findBlockquoteMarkerOffsets('text > more')).toEqual([]);
        expect(findBlockquoteMarkerOffsets('')).toEqual([]);
    });
});
