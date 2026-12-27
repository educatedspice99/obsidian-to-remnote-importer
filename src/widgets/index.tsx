import { declareIndexPlugin, WidgetLocation, type ReactRNPlugin } from '@remnote/plugin-sdk';
import '../sdk-compat';

async function onActivate(plugin: ReactRNPlugin) {
  await plugin.app.registerWidget('migration', WidgetLocation.Popup, {
    dimensions: { height: 640, width: 760 },
  });
  let opening = false;
  await plugin.app.registerCommand({
    id: 'open-obsidian-migration',
    name: 'Import from Obsidian',
    action: async () => {
      if (opening) return;
      opening = true;
      try { await plugin.widget.openPopup('migration'); }
      finally { opening = false; }
    },
  });
}

async function onDeactivate(_plugin: ReactRNPlugin) {}
declareIndexPlugin(onActivate, onDeactivate);
