/// <reference types="@solidjs/vite-plugin/virtual-modules" />

/** Vite's ?raw import: the file's text, for serving a built bundle as-is. */
declare module "*?raw" {
	const source: string;
	export default source;
}
