// The one passphrase rule, checked by the window as the person types and
// enforced again by the desktop shell and the local service.

export const MIN_PASSPHRASE_LENGTH = 8;

export const isLongEnough = (passphrase: string) => passphrase.length >= MIN_PASSPHRASE_LENGTH;
