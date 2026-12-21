// shared/utils/drawer.ts — cash drawer (plugged into the receipt printer). It opens on every sale and never by itself.
// The choice belongs to each computer (localStorage):
//   off    → no drawer
//   server → the server opens it (DRAWER_DEVICE in .env: the server runs on this computer, with the printer)
//   serial → the browser sends the command to the printer's port (Chrome / Edge, Web Serial: USB-serial or COM printers)
const MODE_KEY = 'gaveta-modo';
const BAUD_KEY = 'gaveta-baud';

export type DrawerMode = 'off' | 'server' | 'serial';
export const drawerMode = (): DrawerMode => {
    try { const v = localStorage.getItem(MODE_KEY); return v === 'server' || v === 'serial' ? v : 'off'; } catch { return 'off'; }
};
export const setDrawerMode = (m: DrawerMode) => { try { localStorage.setItem(MODE_KEY, m); } catch { /* */ } };
export const drawerBaud = () => { try { return Number(localStorage.getItem(BAUD_KEY)) || 9600; } catch { return 9600; } };
export const setDrawerBaud = (n: number) => { try { localStorage.setItem(BAUD_KEY, String(n)); } catch { /* */ } };

/** ESC p 0 25 250 (pin 2) and ESC p 1 25 250 (pin 5). */
const KICK = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa, 0x1b, 0x70, 0x01, 0x19, 0xfa]);

const serial = () => (navigator as any).serial as any | undefined;
export const serialSupported = () => !!serial() && window.isSecureContext;

/** Asks once which port is the printer (the browser remembers the permission). */
export async function chooseSerialPort() {
    if (!serialSupported()) throw new Error('Este navegador não liga a portas série. Use o Chrome ou o Edge, em https ou localhost.');
    await serial().requestPort();
}
export async function hasSerialPort() {
    if (!serialSupported()) return false;
    return (await serial().getPorts()).length > 0;
}

async function kickSerial() {
    const [port] = await serial().getPorts();
    if (!port) throw new Error('Escolha a porta da impressora (Caixa → Gaveta).');
    await port.open({ baudRate: drawerBaud() });
    try {
        const w = port.writable.getWriter();
        try { await w.write(KICK); } finally { w.releaseLock(); }
    } finally { await port.close().catch(() => undefined); }
}

/** After a sale: opens the drawer if this computer sends the command itself (in "server" mode the sale request does it). */
export async function openDrawerForSale() {
    if (drawerMode() !== 'serial' || !serialSupported()) return;
    try { await kickSerial(); } catch (e) { console.warn('[gaveta]', e); }
}

/** "Test" button in the settings (opens the drawer once, by hand). */
export async function testDrawer() {
    await kickSerial();
}
