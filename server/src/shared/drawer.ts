// server/src/shared/drawer.ts — opens the cash drawer plugged into the receipt printer (DRAWER_DEVICE in .env).
// Only called by a sale: the drawer never opens by itself.
import fs from 'node:fs/promises';
import { config } from '../config/env';

/** ESC p 0 25 250: pulse on pin 2 (the usual drawer connector), then the same on pin 5 (some drawers). */
const KICK = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa, 0x1b, 0x70, 0x01, 0x19, 0xfa]);

export const serverDrawer = () => !!config.drawerDevice;

/** Sends the command without making the sale wait or fail (a printer that is off must not block the sale). */
export function openDrawer() {
    if (!config.drawerDevice) return;
    fs.writeFile(config.drawerDevice, KICK).catch((e) => console.error(`[drawer] could not open (${config.drawerDevice}): ${e?.message || e}`));
}
