// The signed-out page's paste box, as plain script: no plugin code runs on a page without a sign-in.
//
// Only a sign-in link's path and token are taken from what is pasted, never its host: the page stays on its own
// origin, so the token goes to this Pi alone and the sign-in lands in this app's own storage. The link's own page
// does the signing in. Styles are set through the CSSOM, since the page's CSP refuses inline style attributes.
export const SIGNED_OUT_SCRIPT = String.raw`(() => {
"use strict";
const LINK = /\/_pi-roam\/sign-in\/(owner|link)\/#([A-Za-z0-9._~%-]+)/;
const make = (tag, props, style) => {
	const element = Object.assign(document.createElement(tag), props);
	Object.assign(element.style, style);
	return element;
};
const box = () => {
	const form = make("form", { id: "home-screen-sign-in", noValidate: true }, {
		display: "flex", flexDirection: "column", gap: "0.5rem", boxSizing: "border-box",
		inlineSize: "100%", maxInlineSize: "28rem", marginBlockStart: "1.5rem", textAlign: "start",
		font: "var(--semantic-typography-ui-primary)", color: "var(--semantic-color-text-primary)",
	});
	const label = make("label", { htmlFor: "home-screen-sign-in-link", textContent: "Paste sign-in link" });
	// 16px at least: iOS zooms the page into a smaller field.
	const input = make("input", {
		id: "home-screen-sign-in-link", type: "url", autocomplete: "off", autocapitalize: "none", spellcheck: false,
	}, {
		boxSizing: "border-box", inlineSize: "100%", minBlockSize: "48px", paddingInline: "0.75rem",
		fontFamily: "inherit", fontSize: "16px", color: "inherit", borderRadius: "var(--semantic-dimension-radius-small)",
		background: "var(--semantic-color-background-fill-secondary)",
		border: "1px solid var(--semantic-color-border-edge)",
	});
	const button = make("button", { type: "submit", textContent: "Sign in" }, {
		minBlockSize: "48px", border: "0", font: "inherit", cursor: "pointer",
		borderRadius: "var(--semantic-dimension-radius-small)",
		background: "var(--semantic-color-background-fill-primary)",
		color: "var(--semantic-color-text-on-primary-fill)",
	});
	const error = make("p", { id: "home-screen-sign-in-error" }, { margin: "0" });
	error.setAttribute("role", "alert");
	input.setAttribute("aria-describedby", error.id);
	form.append(label, input, button, error);
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		const link = LINK.exec(input.value);
		if (link === null) {
			error.textContent = "That isn't a sign-in link. In a signed-in browser, open Your settings, " +
				"Sign-ins and security, Sign in another device, then Copy.";
			return;
		}
		location.assign("/_pi-roam/sign-in/" + link[1] + "/#" + link[2]);
	});
	return form;
};
// Under the page's own words once they are drawn; at the end of the page if they never are as expected.
const place = () => {
	const title = document.querySelector(".pi-roam-signed-out h1");
	if (title === null) return false;
	title.parentElement.append(box());
	return true;
};
const watch = () => {
	if (place()) return;
	const observer = new MutationObserver(() => {
		if (!place()) return;
		observer.disconnect();
		clearTimeout(fallback);
	});
	const fallback = setTimeout(() => {
		observer.disconnect();
		document.body.append(box());
	}, 5000);
	observer.observe(document.body, { childList: true, subtree: true });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch, { once: true });
else watch();
})();`;
