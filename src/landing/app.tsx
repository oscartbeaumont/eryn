import "./styles.css";

import { Switcher } from "./switcher";
import { BlueprintVariant } from "./variants/blueprint";
import { ChatVariant } from "./variants/chat";
import { AnnotatedVariant } from "./variants/hybrid-annotated";
import { DossierVariant } from "./variants/hybrid-dossier";
import { ThreadVariant } from "./variants/hybrid-thread";
import { ConsoleVariant } from "./variants/console";
import { PaperVariant } from "./variants/paper";
import { SilverVariant } from "./variants/silver";

/**
 * The landing page, in eight candidate styles. Each variant is a complete page
 * built from the same copy (`content.ts`) and the console's tokens; the
 * switcher at the bottom picks one. Once a direction is chosen the others and
 * the switcher go away.
 */
export function Landing() {
	return (
		<div class="min-h-screen font-sans">
			<div class="variant" data-v="1">
				<ConsoleVariant />
			</div>
			<div class="variant" data-v="2">
				<SilverVariant />
			</div>
			<div class="variant" data-v="3">
				<ChatVariant />
			</div>
			<div class="variant" data-v="4">
				<BlueprintVariant />
			</div>
			<div class="variant" data-v="5">
				<PaperVariant />
			</div>
			<div class="variant" data-v="6">
				<ThreadVariant />
			</div>
			<div class="variant" data-v="7">
				<DossierVariant />
			</div>
			<div class="variant" data-v="8">
				<AnnotatedVariant />
			</div>

			<Switcher />
		</div>
	);
}

export default Landing;