// Bounds a window form and the service's argument schema hold for the same
// field, so the form never accepts what the service refuses.

/** A vehicle's odometer reading. */
export const MILEAGE_MAX = 99_999_999;

/** The bank account documents print (Settings → Bank account). */
export const PAYMENT_ACCOUNT_MAX = { iban: 40, beneficiary: 70, bic: 11 } as const;

/** A record's notes, in the window's forms (NotesSection). */
export const NOTES_MAX = 2000;
