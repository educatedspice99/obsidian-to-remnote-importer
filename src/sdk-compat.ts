import { PowerupSlotCodeMap } from '@remnote/plugin-sdk';

// SDK 0.0.46 predates the document's Hide Bullets slot. The installed RemNote
// client defines it as o.h. Extend the SDK's public name-to-code table so the
// normal, permission-checked set/getPowerupProperty calls can address it.
const documentSlots = PowerupSlotCodeMap.o as Record<string, string>;
documentSlots.HideBullets = 'h';
