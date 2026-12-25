// The texts people read.
import { tldrawPlugin } from "./plugin.ts";

export const messages = tldrawPlugin.messages({
	en: {
		kindTitle: "tldraw board",
		view: "Board",
		tickLook: "Look",
		tickDraw: "Draw",
		tickScript: "Run code on the canvas",
		loading: "Opening the board…",
		appMissing: "tldraw office isn't installed on the Mac running Pi. Install it with: brew install --cask tldraw",
		appStopped: "tldraw office isn't running.",
		start: "Start tldraw office",
		notLive: "This board isn't live. This is its last picture.",
		otherLive: (name: string) => `“${name}” is live now. Only one board can be live at a time.`,
		makeLive: "Make live here",
		readOnly: "You can look at this board, not draw on it.",
		frameTitle: "tldraw board",
		pictureAlt: "Picture of the board",
		linkHelp:
			"If this keeps failing: in tldraw office choose Share, turn on Share over network, and paste the link here.",
		linkLabel: "Share link",
		useLink: "Use link",
		makeHint: "Leave empty for a new board, or give the full path of a .tldraw file.",
		makePath: "File",
		badPath: "Give the full path of an existing .tldraw file in the home folder.",
		noApp: "tldraw office isn't installed on the Mac running Pi.",
		noStart:
			"tldraw office didn't answer. macOS may be asking on the Mac's screen whether to open it: unlock the Mac, choose Open, then try again.",
		noOpen: "tldraw office didn't open the file. Check it still exists.",
		noShare: "Couldn't start sharing from Pi. tldraw office may have changed in an update.",
		noAddress: (port: string) =>
			`No Tailscale HTTPS address points to port ${port}. Run: tailscale serve --bg --https=10001 http://127.0.0.1:${port}`,
		badLink: "That isn't a share link for this board.",
		badScript: "A script's files must stay inside the board's script folder.",
		badRecipe: (name: string) => `tldraw office has no recipe “${name}”.`,
		failed: (why: string) => `tldraw office: ${why}`,
	},
});
