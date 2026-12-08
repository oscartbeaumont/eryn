import { spawn } from "node:child_process";

/**
 * Opens the verification URL in the person's browser. This is a convenience:
 * the URL is already on stderr, so a headless machine just never opens one.
 */
export function openBrowser(url: string, platform: string = process.platform): void {
	const command = platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
	const args = platform === "win32" ? ["/c", "start", "", url] : [url];
	try {
		const child = spawn(command, args, { detached: true, stdio: "ignore" });
		child.on("error", () => undefined);
		child.unref();
	} catch {
		// Logged by the caller; failing to open a browser must not stop pairing.
	}
}
