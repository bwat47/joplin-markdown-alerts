import type MarkdownIt from 'markdown-it';

import type { MarkdownItContentScriptModule } from 'api/types';
import { SHOW_ALERT_BACKGROUND_SETTING } from '../../settingKeys';
import { alertRule } from './alertRule';

type AssetsItem = { name: string };

type MarkdownItPluginOptions = {
    settingValue?: (key: string) => unknown;
};

export default function (): MarkdownItContentScriptModule {
    return {
        plugin: function (md: MarkdownIt, pluginOptions: unknown) {
            const { settingValue } = (pluginOptions ?? {}) as MarkdownItPluginOptions;
            md.use(alertRule, {
                shouldShowBackground: () => settingValue?.(SHOW_ALERT_BACKGROUND_SETTING) !== false,
            });
        },

        assets: function (): AssetsItem[] {
            let rootElement = document.documentElement;
            try {
                const topWindow = window.top;
                if (topWindow) {
                    rootElement = topWindow.document.documentElement;
                }
            } catch {
                // In some Joplin contexts the renderer runs in a file:// frame and cannot access window.top.
                rootElement = document.documentElement;
            }

            const appearance = (() => {
                try {
                    return getComputedStyle(rootElement).getPropertyValue('--joplin-appearance').trim();
                } catch {
                    return '';
                }
            })();

            const themeAsset = appearance === 'dark' ? 'alerts-theme-dark.css' : 'alerts-theme-light.css';

            return [{ name: 'alerts.css' }, { name: themeAsset }];
        },
    };
}
