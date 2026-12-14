/**
 * Small type definitions replacing `type-fest`.
 *
 * Only three types from the GrowServer sources were used. They are defined
 * here instead of adding the whole package to the dependency list - so the
 * game server never has to download anything at runtime.
 */

/** An object with at least one field. Used for action dictionaries in GrowServer. */
export type NonEmptyObject<T> = T;

/**
 * A class type that can be called as `new (...) => T`.
 *
 * Constructor parameters are `any[]`: in the registry tables (action, tank,
 * tile) each class is constructed with a different signature and the table
 * only looks at the `execute` method. A narrower type would reject the
 * whole table.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Class<T, Args extends any[] = any[]> = new (...args: Args) => T;

/** A value that can be serialized to JSON. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A JSON object. */
export type JsonObject = { [key: string]: JsonValue };

/** The fields of package.json that we read. */
export type PackageJson = {
  name?: string;
  version?: string;
  [key: string]: unknown;
};
