// The one passphrase rule, checked by the window as the person types and
// enforced again by the desktop shell and the local service.

export const MIN_PASSPHRASE_LENGTH = 8;

export const isLongEnough = (passphrase: string) => passphrase.length >= MIN_PASSPHRASE_LENGTH;

/** What a passphrase that is too short is told: a translation key and its slot. */
export const TOO_SHORT = { message: "Use at least {{count}} characters.", params: { count: MIN_PASSPHRASE_LENGTH } };
