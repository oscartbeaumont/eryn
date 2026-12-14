import { HydrationScript } from "@solidjs/web";
import type { JSX } from "@solidjs/web";

import { BRAND, DEFAULT_PUBLIC_ORIGIN } from "../public";
import { analyticsScript } from "./analytics";
import { motionHeadScript, motionScript } from "./motion";

const ORIGIN = DEFAULT_PUBLIC_ORIGIN.replace(/\/$/, "");

export default function Document(props: { children: JSX.Element }) {
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
				<meta name="text-scale" content="scale" />
				<meta name="application-name" content="Eryn" />
				<meta name="mobile-web-app-capable" content="yes" />
				<meta name="apple-mobile-web-app-capable" content="yes" />
				<meta name="apple-mobile-web-app-title" content="Eryn" />
				<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
				<title>Eryn — your personal agent</title>
				<meta
					name="description"
					content="A hosted OpenCode agent you can reach from Discord and iMessage, with your own inference, workspace, MCP servers, and plugins."
				/>
				<meta name="color-scheme" content="dark" />
				<meta name="theme-color" content="#10100f" />
				<link rel="icon" href={BRAND.favicon} sizes="any" />
				<link rel="icon" type="image/png" href={BRAND.icon} sizes="64x64" />
				<link rel="apple-touch-icon" href={BRAND.appleIcon} sizes="180x180" />
				<link rel="manifest" href={BRAND.manifest} />
				<meta property="og:type" content="website" />
				<meta property="og:site_name" content="Eryn" />
				<meta property="og:title" content="Eryn — your personal agent" />
				<meta
					property="og:description"
					content="A hosted OpenCode agent you can reach from Discord and iMessage, with your own inference, workspace, MCP servers, and plugins."
				/>
				<meta property="og:url" content={`${ORIGIN}/`} />
				<meta property="og:image" content={`${ORIGIN}${BRAND.banner}`} />
				<meta
					property="og:image:alt"
					content="The Eryn mark: a brushed silver ring around a stylised E"
				/>
				<meta property="og:image:width" content="1600" />
				<meta property="og:image:height" content="564" />
				<meta name="twitter:card" content="summary_large_image" />
				<meta name="twitter:image" content={`${ORIGIN}${BRAND.banner}`} />
				<script innerHTML={motionHeadScript()} />
				<HydrationScript />
			</head>
			<body>
				{props.children}
				<script innerHTML={motionScript()} />
				<script innerHTML={analyticsScript()} />
			</body>
		</html>
	);
}