/**
 * The public legal pages.
 *
 * Discord asks for Terms of Service and Privacy Policy URLs when an
 * application is listed, and the web app links to the same pages. They are
 * static text served by the Worker; nothing here reads storage or talks to
 * another service.
 *
 * The structure and much of the wording are adapted from the 37signals
 * (Basecamp) policies, which are published under CC BY 4.0. The attribution
 * at the foot of each page is a condition of that licence, so keep it.
 *
 * Every factual claim about data here should match the code. When a feature
 * changes what Eryn stores, sends, or keeps, update the matching section and
 * the date.
 */

import { raw } from "./web/markup.ts";
import { publicShell } from "./web/pages.ts";

const CONTACT = "oscar@otbeaumont.me";

const UPDATED = "14 December 2026";
const UPDATED_ISO = "2026-12-14";

/**
 * A link inside the policy copy. External destinations are marked as such,
 * and `sr-only` text can extend a label that would be too short to stand on
 * its own in a list of links.
 */
function link(href: string, label: string, external = false): string {
	const rel = external ? ' rel="noopener noreferrer"' : "";
	return `<a href="${href}"${rel}>${label}</a>`;
}

const MAIL = link(`mailto:${CONTACT}`, CONTACT);

const ATTRIBUTION = `<p><em>Adapted from the ${link("https://github.com/basecamp/policies", "37signals policies", true)}, used under ${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0", true)}.</em></p>`;

function shell(title: string, description: string, body: string): Response {
	return publicShell({
		title,
		description,
		content: raw(
			'<article class="public-copy"><div class="public-eyebrow">Legal</div>' +
				`<h1>${title}</h1>` +
				`<p class="public-meta"><span class="public-meta-label">Last updated:</span><time class="public-meta-date" datetime="${UPDATED_ISO}">${UPDATED}</time></p>` +
				body +
				"</article>",
		),
		cacheControl: "public, max-age=3600",
	});
}

export function termsPage(): Response {
	return shell(
		"Terms of Service",
		"The terms that govern use of Eryn, the messaging agent.",
		`<p>Thank you for using Eryn. Eryn is a personal agent you can reach from Discord, iMessage, and the web, built and run by one person. We don't know every person who uses it, so these Terms of Service ("Terms") set out what you can expect from us and what we expect from you.</p>

<p>When we say "we", "our", or "us", we mean Oscar Beaumont, who operates Eryn. When we say "Eryn" or "the Service", we mean the hosted service at eryn.otbeaumont.me, including the web console, the Discord bot, iMessage connections, the machine plugin, and the MCP endpoints. When we say "you", we mean anyone who uses the Service: someone with an Eryn account, someone who adds Eryn to a Discord server or connects a phone number, and someone who messages Eryn in a conversation it is part of.</p>

<p>The Eryn source code is open source and covered by the licence in its ${link("https://github.com/oscartbeaumont/eryn", 'repository<span class="sr-only"> (the Eryn source code)</span>', true)}. These Terms cover only the hosted Service. If you use a copy of Eryn that someone else runs, ask that person about their terms.</p>

<p>By using Eryn you agree to the latest version of these Terms and to our ${link("/privacy", "Privacy Policy")}. If you do not agree, do not use Eryn. If we don't enforce a provision of these Terms at some point, that does not mean we have given up the right to. <strong>These Terms contain a limitation of our liability.</strong></p>

<p>If you break these Terms, we may suspend or end your access. That is a broad statement, and it means you have to trust us. We try to earn that trust by keeping the code open and by answering questions at ${MAIL}.</p>

<h2>Account terms</h2>
<ul>
<li>You are responsible for keeping access to your email account secure, since that is how you sign in to Eryn, and for the security of any computer you pair with Eryn. We cannot and will not be liable for any loss or damage from your failure to do so.</li>
<li>You are responsible for everything that happens in an Eryn server you own or administer. That includes what its members and the people allowed to message it do, the roles and permissions you give them, and the accounts, providers, and tools you connect to it.</li>
<li>If you set Eryn up for a group, such as a Discord server or a team, you confirm that you are allowed to do that for the group, and that the group's members are told Eryn is there and what it can see.</li>
<li>You must be at least 13 years old, and old enough in your country to agree to these Terms and to the processing described in the Privacy Policy. If you use Eryn through Discord, you must also meet Discord's minimum age.</li>
<li>You must be a human. Accounts created by bots or other automated methods are not permitted. Connecting your own agents through the MCP endpoints Eryn provides is fine.</li>
</ul>

<h2>It's free</h2>
<p>We do not charge for Eryn and do not ask for payment details. You choose the inference provider and model a server uses, and any MCP servers and plugins it connects. You pay those providers yourself, under their terms, and you are responsible for the charges your use of Eryn creates there.</p>

<h2>What Eryn does on your behalf</h2>
<p>Eryn is an agent: it reads messages, calls tools, and takes actions. Depending on how a server is configured, it can:</p>
<ul>
<li>reply in conversations, send files, and react to or manage messages;</li>
<li>read and write files in the server's workspace;</li>
<li>call tools on the MCP servers you link, which can act on the accounts behind them, such as sending email or changing records;</li>
<li>search the web and read web pages;</li>
<li>run scheduled automations when nobody is watching; and</li>
<li>run OpenCode on computers you pair with it (see <em>Your computers</em> below).</li>
</ul>
<p>Eryn asks for approval before many actions, but approvals and role rules are only as safe as the settings you choose. You are responsible for the actions Eryn takes in a server you configured or on instructions you gave it, and for checking that they are what you wanted.</p>
<p>Eryn uses language models, which can be wrong, incomplete, or unsafe. Its output is not professional advice. Check it before you rely on it. You are responsible for what you do with it.</p>

<h2>Your computers</h2>
<p>Pairing a computer lets Eryn send it work. The machine plugin runs OpenCode on that computer, so Eryn's requests can read and change files and run commands there, within the permissions that OpenCode is configured with. Pair only computers you are allowed to use this way, review OpenCode's permission settings, and revoke a machine from the console when you no longer want Eryn to reach it. We are not responsible for changes made to a paired computer, or data lost from it, as a result of work you or your server's members asked Eryn to do.</p>

<h2>Third-party services, plugins, and MCP servers</h2>
<p>Eryn depends on Cloudflare, Discord, SendBlue, and the inference providers, MCP servers, and plugins each server chooses. Those services have their own terms and privacy practices. Eryn is not affiliated with Discord, SendBlue, Apple, OpenCode, or any model or MCP provider. Plugins are third-party code that Eryn downloads and runs for your server; install only plugins you trust. We are not responsible for the availability, behaviour, output, or charges of any third-party service, plugin, or integration.</p>

<h2>Use restrictions</h2>
<p>You may not use Eryn, or let anyone in a server you administer use it, to:</p>
<ul>
<li>break the law, infringe someone's rights, or break Discord's terms or another service's terms;</li>
<li>harass, threaten, or harm another person, or monitor people without their knowledge;</li>
<li>distribute malware, attempt unauthorised access, or interfere with Eryn or another service;</li>
<li>send spam or run automated abuse;</li>
<li>make decisions with legal or similarly significant effects on people without human review;</li>
<li>connect credentials, accounts, or computers you are not authorised to use; or</li>
<li>resell or rebrand the hosted Service without our permission.</li>
</ul>

<h2>Ending your use, and termination</h2>
<ul>
<li>You can stop using Eryn at any time. A server owner can delete a server from the console, which deletes that server's settings, credentials, conversations, and workspace files. You can remove Eryn from a Discord server, disconnect a phone number, and revoke a paired computer at any time. To delete your account itself, email ${MAIL}; we do not yet offer this in the console. The ${link("/privacy", "Privacy Policy")} explains how long deleted data can remain in backups.</li>
<li>We may suspend or end access to Eryn, for a person or a server, at any time and for any reason. We will most likely do this if these Terms are broken, if a server creates a security or cost risk, or if the law requires it. Ending access can include deleting the server and its content.</li>
<li>Verbal, physical, written, or other abuse (including threats of abuse or retribution) aimed at the people who run Eryn will result in immediate termination.</li>
</ul>

<h2>Changes to the Service</h2>
<p>Eryn is a small, actively developed project. We may change, limit, or stop any part of it, temporarily or permanently, with or without notice. That includes features, supported surfaces, and which models, providers, or MCP servers work with it.</p>

<h2>Uptime, security, and privacy</h2>
<ul>
<li>You use Eryn at your own risk. We provide it on an "as is" and "as available" basis, without a service-level agreement or any promise of uninterrupted operation.</li>
<li>We may temporarily limit a server whose usage is far above normal, or that puts the Service or other servers at risk.</li>
<li>We protect your data with encryption in transit and by sealing stored credentials. See the ${link("/privacy", "Privacy Policy")} for details.</li>
<li>You agree that we may process your data as described in the Privacy Policy and for no other purpose. We as humans look at your content only to fix an error that stopped Eryn from working, to help with a support request you made, to investigate abuse or protect the Service, or when the law requires it.</li>
</ul>

<h2>Content ownership</h2>
<ul>
<li>What you send to Eryn, and what Eryn produces for you, is yours. You give us a limited licence to store, process, and transmit that content only so that we can run the Service for you.</li>
<li>We do not pre-screen content, but we may remove content or stop processing it when we believe it breaks these Terms.</li>
<li>The Eryn name, logo, and brand are ours. The source code is available under the licence in its repository; that licence, not these Terms, governs your use of the code.</li>
</ul>

<h2>Features and bugs</h2>
<p>We build Eryn with care, but there is no such thing as software that pleases everyone. We make no promise that Eryn will meet your particular needs. Like all software, it has bugs. We work through the ones reported to us, giving priority to security and privacy, but not every bug will get fixed and we don't promise that Eryn will be error-free.</p>

<h2>Liability</h2>
<p><strong>To the fullest extent the law allows, we will not be liable, in law or in equity, to you or to anyone else for any direct, indirect, incidental, special, consequential, punitive, or exemplary damages, including lost profits, goodwill, use, data, or other intangible losses, even if we were told they were possible. That applies to damages resulting from: (i) using or not being able to use Eryn; (ii) actions Eryn took on your instructions or on the instructions of people in a server you administer, including actions on connected accounts and paired computers; (iii) unauthorised access to or alteration of your transmissions or data; (iv) statements or conduct of any third party, including inference providers, MCP servers, and plugins; or (v) anything else relating to these Terms or the Service, whether in contract, tort (including negligence), or any other theory of liability.</strong></p>
<p>Nothing in these Terms excludes or limits any liability, guarantee, or right that the law where you live does not allow to be excluded or limited, such as consumer guarantees.</p>
<p>In other words, choosing Eryn means betting on a free service run by one person. If the bet does not work out, that is on you, not us. We try hard to be a safe bet.</p>

<h2>Changes to these Terms</h2>
<p>We may update these Terms. You can see every change in the ${link("https://github.com/oscartbeaumont/eryn/commits/main/src/legal.ts", "project's history on GitHub", true)}. When we make a significant change, we will update the date at the top of this page and take other reasonable steps to let people know. If you keep using Eryn after a change, you accept the updated Terms.</p>

<h2>Contact</h2>
<p>If you have a question about these Terms, email ${MAIL}.</p>

${ATTRIBUTION}`,
	);
}

export function privacyPage(): Response {
	return shell(
		"Privacy Policy",
		"What Eryn collects and why, who it shares data with, and your rights.",
		`<p>Your data is yours, not ours. This policy explains what Eryn collects and why, when it is shared or accessed, how long we keep it, and your rights. We do not sell your data, and we never will.</p>

<p>Eryn is run by Oscar Beaumont, who is responsible for the data described here and can be reached at ${MAIL}. This policy covers the hosted Service at eryn.otbeaumont.me. It applies to people with an Eryn account, to people who join a server, to people who message a conversation Eryn takes part in (even if they have no account), and to people who visit the website.</p>

<p>If someone added Eryn to a Discord server or connected a phone number you message, that person decided Eryn should be in the conversation and chose the provider and tools it uses. You can ask them about their setup, or contact us directly.</p>

<h2>What we collect and why</h2>
<p>Our rule is to collect only what Eryn needs to work.</p>

<p><strong>Identity and access.</strong> When you sign in, we store your email address and send you a one-time code by email. Codes expire after 10 minutes and are then deleted. Once you sign in, we set one cookie, <code>eryn_session</code>, which keeps you signed in for up to 30 days, and we record your browser's user agent with that session so you can recognise it. If you link a Discord account, Discord gives us your Discord user ID and username; we don't request your Discord email address. We also store which servers you belong to and your role in each. Other members of a server can see the email addresses of its members.</p>

<p><strong>Conversations.</strong> In Discord, Eryn starts following a channel or thread when someone mentions it there. From then on, it receives every message in that conversation from people the server allows to use Eryn, not only messages that mention it. With each message we receive the author's Discord ID, username, nickname, and roles, the channel name, the people mentioned, and any attachments. With iMessage, we receive messages sent to the connected number, the sender's phone number, and attachments. Raw incoming messages are kept for 7 days so that a conversation can be replayed after a restart. The agent's conversation history, its replies and tool activity, and files saved to the server's workspace are kept until the server is deleted or you ask us to delete them, so that a conversation can continue. That history can outlive the Discord thread or message it came from.</p>

<p><strong>Server configuration and credentials.</strong> We store the settings for each server: its inference provider and model, API keys or OAuth credentials for that provider, the URLs, tokens, and OAuth data of linked MCP servers, SendBlue credentials, roles and permission rules, automations, and installed plugins. Credentials are encrypted before they are stored.</p>

<p><strong>Your computers.</strong> When you pair a computer, we store its name, hostname, operating system, OpenCode and plugin versions, its working directory, and when it was last online. We store its access token only in a hashed form. Work sent to a paired computer, including its prompt, any files, progress, and result, is stored so that it can be delivered and checked later. We keep the 200 most recent finished jobs for each account and delete older ones. Revoking a computer cancels its queued work. The computer itself keeps whatever OpenCode keeps locally.</p>

<p><strong>Shared files and plugins.</strong> When Eryn sends you a file, it uploads a copy and sends a private link. The link stops working after 24 hours, but the copy is kept so that the agent can refer to it later. It is not removed automatically, even when the server is deleted; ask us and we will delete it. When a server installs a plugin, we download it from npm (through esm.sh) or from the URL given, and store the code so it can run.</p>

<p><strong>Operational data.</strong> Cloudflare keeps request logs, errors, and traces for Eryn, which we use to run and debug the Service. We do not log message text on purpose, but an error report can include technical details about a failed request. These logs are kept for a short period, normally days, and then deleted.</p>

<p><strong>Website and product analytics.</strong> On the website we use ${link("https://posthog.com", "PostHog", true)} to count page views and clicks on links such as "Get started". It is set up without advertising cookies, session recording, autocapture, or surveys. It keeps an anonymous visitor ID in your browser's local storage, and receives your IP address, which it uses to estimate your approximate location. Inside the Service, we send PostHog coarse product events, such as a server being created, a sign-in, a turn finishing and how long it took, which provider and model ran it, and the size or type of a shared file. These events are tied to a random Eryn server or account ID, or to a keyed pseudonym, never to your name or contact details. They never include message text, prompts, replies, attachments, email addresses, phone numbers, usernames, channel names, URLs, tool arguments, or Discord IDs.</p>

<p><strong>Correspondence.</strong> If you email us, we keep the conversation so that we have the history if you get in touch again.</p>

<h2>When we access or share your information</h2>
<p><strong>To run Eryn.</strong> We use these service providers, and each receives only what it needs to do its job:</p>
<ul>
<li><strong>Cloudflare</strong> hosts Eryn and stores its data, sends sign-in emails, keeps logs, and runs small models (Workers AI) that Eryn uses to decide how to handle a message when those features are turned on.</li>
<li><strong>Discord</strong> delivers messages and interactions to and from the bot.</li>
<li><strong>SendBlue</strong> delivers iMessage and SMS messages to and from a connected number, through Apple's iMessage service or the carrier.</li>
<li><strong>PostHog</strong> receives the analytics described above. It processes data in the United States.</li>
</ul>

<p><strong>At your direction.</strong> A server's configuration decides where else conversation data goes:</p>
<ul>
<li>the <strong>inference provider</strong> a server chooses receives the messages, history, files, and tool results the agent needs to respond;</li>
<li><strong>MCP servers</strong> a server links receive the requests and arguments Eryn sends to their tools;</li>
<li><strong>plugins</strong> a server installs run with access to that server's agent;</li>
<li><strong>web search and websites</strong> receive the search queries and requests the agent makes;</li>
<li><strong>paired computers</strong> receive the work and files sent to them; and</li>
<li><strong>agents connected to an MCP endpoint</strong> a server creates can send messages into a conversation and read replies.</li>
</ul>
<p>Those services handle data under their own privacy policies.</p>

<p><strong>People.</strong> No human looks at your content except to fix an error that stopped Eryn from working, to help with a support request you made (we'll ask first), to investigate abuse or protect the Service, or when the law requires it.</p>

<p><strong>Aggregated and de-identified data.</strong> We may use aggregated or de-identified data, such as total usage counts, to understand and improve Eryn.</p>

<p><strong>When required by law.</strong> We disclose data only when legally compelled, or in an emergency to protect someone's safety. Unless we are prohibited from doing so, we will tell affected people before we disclose their data.</p>

<p>If Eryn is ever handed over to someone else to run, we will tell you before any of your personal data moves to them or becomes subject to a different policy.</p>

<h2>Your rights</h2>
<p>We give everyone the same rights, wherever they live:</p>
<ul>
<li><strong>Right to know and access.</strong> You can ask what data we hold about you and get a copy.</li>
<li><strong>Right to correction.</strong> You can ask us to correct inaccurate data.</li>
<li><strong>Right to erasure.</strong> You can ask us to delete your data. Deleting some data, such as your account, may stop Eryn from working for you.</li>
<li><strong>Right to restrict and object.</strong> You can ask us to limit or stop some processing.</li>
<li><strong>Right to portability.</strong> You can ask for your data in a portable format.</li>
<li><strong>Right to withdraw consent.</strong> Where processing relies on consent, such as a connected account, you can withdraw it by removing the connection or by asking us.</li>
<li><strong>Right to complain.</strong> You can complain to the data protection or privacy authority where you live.</li>
</ul>
<p>Server owners can remove provider credentials, MCP links, plugins, automations, members, and connections, or delete the whole server, from the ${link("/console", "console")}. Anyone can revoke a paired computer from their account page. For anything else, including deleting your account or data about you held in someone else's server, email ${MAIL}, with the Discord user ID, phone number, or email address involved. We may need to confirm that the data is yours before we act on a request.</p>

<h2>How we secure your data</h2>
<p>All traffic to Eryn is encrypted with TLS. Provider keys, OAuth tokens, SendBlue credentials, and MCP tokens are sealed with AES-GCM under a key held only by the deployment, and are never shown again after they are saved. Machine tokens are stored as hashes. Shared files are reached only through signed links that expire. Plugins run in separate sandboxed isolates. Data is stored in Cloudflare D1, Durable Objects, and R2, and only the person who runs Eryn can access it. No system is perfectly secure, so do not send Eryn secrets you would not want processed by the providers and tools you configured.</p>

<h2>Deletion and retention</h2>
<p>We keep data only as long as Eryn needs it, and then delete it:</p>
<ul>
<li>sign-in codes: 10 minutes;</li>
<li>browser sessions: until you sign out, or 30 days;</li>
<li>raw incoming messages: 7 days;</li>
<li>conversation history, workspace files, and server settings: until removed in the console, the server is deleted, or you ask us;</li>
<li>work sent to a paired computer: the 200 most recent finished jobs for each account;</li>
<li>shared files: the link lasts 24 hours, and the file is kept until you ask us to delete it;</li>
<li>logs: a short period, normally days;</li>
<li>your account and email address: until you ask us to delete them.</li>
</ul>
<p>Deleted data can remain in Cloudflare's point-in-time recovery for up to 30 days before it is gone for good. We may keep data longer when the law requires it or to deal with abuse.</p>

<h2>Where your data is</h2>
<p>Eryn runs on Cloudflare's global network. Its databases are stored in Cloudflare data centres, usually close to where a server or account was first created. PostHog processes analytics in the United States. The inference providers, MCP servers, and other services a server chooses may process data in other countries. Using Eryn means your data may be processed outside the country where you live.</p>

<h2>Children</h2>
<p>Eryn is not for children under 13, or under the minimum age to agree to data processing in their country, or under Discord's minimum age where Discord is involved. If you believe a child has given us data, email ${MAIL} and we will delete it.</p>

<h2>Changes and questions</h2>
<p>We may update this policy when Eryn changes or the law requires it. You can see every change in the ${link("https://github.com/oscartbeaumont/eryn/commits/main/src/legal.ts", "project's history on GitHub", true)}. When we make a significant change, we will update the date at the top of this page and take other reasonable steps to let people know.</p>
<p>If you have questions or concerns about this policy, your data, or your rights, email ${MAIL}.</p>

${ATTRIBUTION}`,
	);
}