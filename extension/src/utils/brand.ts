/**
 * The same clipper is built for two apps: Corebrain (the Obsidian plugin) and
 * Quiet. `APP_BRAND` is set by webpack (`--env BRAND=quiet`); anywhere else,
 * tests included, it is Corebrain.
 */
declare const APP_BRAND: string | undefined;

export const isQuiet = typeof APP_BRAND !== 'undefined' && APP_BRAND === 'quiet';

/** The text of the app this build is for. */
export function porMarca<T>(corebrain: T, quiet: T): T {
	return isQuiet ? quiet : corebrain;
}
