// "Notification sound ON/OFF" preference for D-CONNECT only (it never touches the phone's own sound settings). Default ON.
export const SOUND_KEY = "dc_notif_sound";
type Store = Pick<Storage, "getItem" | "setItem">;
export function readSoundPref(store?: Store | null): boolean {
  try { return store?.getItem(SOUND_KEY) !== "off"; } catch { return true; }   // storage blocked -> default ON
}
export function writeSoundPref(on: boolean, store?: Store | null): void {
  try { store?.setItem(SOUND_KEY, on ? "on" : "off"); } catch { /* preference simply is not saved */ }
}
