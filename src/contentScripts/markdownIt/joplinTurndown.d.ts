/** Minimal types for Joplin's HTML-to-Markdown converter, which does not ship its own. */
declare module '@joplin/turndown' {
    export default class TurndownService {
        constructor(options?: Record<string, unknown>);
        turndown(html: string): string;
    }
}
