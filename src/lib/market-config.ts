/**
 * Market listing bounds - shared by the listing form and the server action.
 *
 * The unit price cap keeps every total inside 32 bits (999 x 1,000,000 WL),
 * the range of the balance columns: an unbounded price overflowed and failed
 * with a database error instead of a message.
 */
export const MAX_LISTING_AMOUNT = 999;
export const MAX_UNIT_PRICE = 1_000_000;
