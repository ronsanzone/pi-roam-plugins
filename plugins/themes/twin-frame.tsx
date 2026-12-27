// One of the studio's frames: a document of its own with the page's style sheets, so a theme, a look and an appearance
// hold in it as they do on a page, beside another. It shows a still copy of the page or the samples; nothing in it can
// be pressed or reached with the keyboard.

import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dress } from "./page-colors.ts";
import { type PageCopy, showCopy } from "./page-copy.ts";
import { Samples } from "./samples.tsx";
import styles from "./studio.module.css";
import type { ThemeData } from "./themes/theme.ts";
import { mapTheme } from "./tokens.ts";

/** How wide the page in a frame is, drawn smaller to fit: the least a desktop's sidebar and chat stand well in. */
const PAGE_WIDTH = 900;

export function TwinFrame(props: {
	readonly theme: ThemeData;
	/** `undefined`: the samples. */
	readonly copy: PageCopy | undefined;
	readonly title: string;
}) {
	const { theme, copy, title } = props;
	const frame = useRef<HTMLIFrameElement>(null);
	const [page, setPage] = useState<Document>();
	const [styled, setStyled] = useState<Document>();
	const tokens = useMemo(() => mapTheme(theme, true).tokens, [theme]);

	// A frame that is moved loads anew: each load is a new document to fill.
	const loaded = () => {
		const document = frame.current?.contentDocument;
		if (document) setPage(document);
	};
	useLayoutEffect(() => {
		if (page === undefined) return;
		const root = page.documentElement;
		for (const { name, value } of document.documentElement.attributes)
			if (name !== "style") root.setAttribute(name, value);
		page.body.inert = true;
		let current = true;
		const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(({ href }) => {
			const link = page.createElement("link");
			link.rel = "stylesheet";
			link.href = href;
			return link;
		});
		const settled = links.map(
			(link) => new Promise((resolve) => Object.assign(link, { onload: resolve, onerror: resolve })),
		);
		page.head.replaceChildren(...links);
		void Promise.all(settled).then(() => {
			if (current) setStyled(page);
		});
		return () => {
			current = false;
		};
	}, [page]);
	useLayoutEffect(() => {
		if (page === undefined) return;
		page.documentElement.dataset.colorScheme = theme.appearance;
		dress(page.documentElement, tokens, true);
	}, [page, tokens, theme.appearance]);
	// After the style sheets: a part scrolls only once it is laid out.
	useLayoutEffect(() => {
		if (styled !== undefined && copy !== undefined) return showCopy(copy, styled.body);
	}, [styled, copy]);

	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const element = box.current!;
		const observer = new ResizeObserver(() => {
			element.style.setProperty("--scale", String(element.clientWidth / PAGE_WIDTH));
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div className={styles.box} ref={box} style={{ background: theme.background }}>
			<iframe
				className={styles.page}
				data-ready={styled !== undefined && styled === page ? "" : undefined}
				onLoad={loaded}
				ref={frame}
				srcDoc="<!doctype html><title></title>"
				style={{ inlineSize: PAGE_WIDTH }}
				tabIndex={-1}
				title={title}
			/>
			{styled !== undefined && copy === undefined ? createPortal(<Samples />, styled.body) : null}
		</div>
	);
}
