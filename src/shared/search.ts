/**
 * The form a text is searched in: letter case and accents folded away, so
 * "φιλτρο" finds "Φίλτρο" and "cafe" finds "Café". Every text search (the
 * service's list filters, record search, the tables, the pickers) compares
 * the searchKey of the query with the searchKey of the field.
 */
export const searchKey = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
