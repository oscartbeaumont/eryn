import "./styles.css";

import { DeployGuide } from "./deploy";
import { ThreadLanding } from "./thread";

/** The landing page. */
export function Landing() {
	return (
		<>
			<div class="min-h-screen font-sans">
				<ThreadLanding />
			</div>
			<DeployGuide />
		</>
	);
}

export default Landing;
