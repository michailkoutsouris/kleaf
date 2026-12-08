/** What an import file may hold: the wizard refuses more before sending, and the service's schema refuses it too. */
export const IMPORT_LIMITS = { bytes: 5 * 1024 * 1024, rows: 5_000, columns: 100 } as const;
