// One of the studio's frames: a document of its own with the page's style sheets, so a theme, a look and an appearance
// hold in it as they do on a page, beside another. It shows a still copy of the page, or the samples. It scrolls, with
// every other frame of the same copy; nothing in it can be pressed.

import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dress } from "./page-colors.ts";
import { type PageCopy, pageAttributes } from "./page-copy.ts";
import { Places, placeOf } from "./places.ts";
import { Samples } from "./samples.tsx";
import styles from "./studio.module.css";
import type { ThemeData } from "./themes/theme.ts";
import { mapTheme } from "./tokens.ts";

/** Where the samples stand, in every frame. */
const SAMPLE_PLACES = new Places();

/**
 * The least width of a frame's window: under it Pi's style sheets draw a phone's page, which a copy of a desktop's is
 * not. The page itself is laid out as wide as is seen.
 */
const DESKTOP = 768;
/** The samples need no more than a phone's width: they show at their true size in any pane. */
const SAMPLES_WIDTH = 320;

/** What a press or a key would do in a page. */
const ACTS = ["mousedown", "click", "auxclick", "dragstart", "submit", "keydown"];

export function TwinFrame(props: {
	readonly theme: ThemeData;
	/** `null`: the samples. */
	readonly copy: PageCopy | null;
	readonly title: string;
	/** The least width a page is laid out in: a narrower frame draws it smaller, a wider one never does. */
	readonly least: number;
}) {
	const { theme, copy, title } = props;
	const least = copy === null ? SAMPLES_WIDTH : props.least;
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
		// A copy of what is on the page already is nothing to read out twice.
		page.body.setAttribute("aria-hidden", "true");
		for (const act of ACTS) page.addEventListener(act, (event) => event.preventDefault(), { capture: true });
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
		const root = page.documentElement;
		for (const { name } of [...root.attributes]) if (name !== "style") root.removeAttribute(name);
		for (const [name, value] of copy?.attributes ?? pageAttributes()) root.setAttribute(name, value);
		root.dataset.colorScheme = theme.appearance;
		dress(root, tokens, true);
	}, [page, copy, tokens, theme.appearance]);

	const box = useRef<HTMLDivElement>(null);
	/** Puts every part where it stands; set while a page shows. */
	const settle = useRef(() => {});
	// Before the page is put in: its parts stand by how high it is laid out.
	useLayoutEffect(() => {
		const element = box.current!;
		const fit = () => {
			const { clientWidth: width, clientHeight: height } = element;
			const scale = Math.min(1, width / least);
			element.style.setProperty("--scale", String(scale));
			element.style.setProperty("--window-width", `${Math.max(DESKTOP, width / scale)}px`);
			if (page !== undefined) page.documentElement.style.inlineSize = `${width / scale}px`;
			element.style.setProperty("--page-height", `${height / scale}px`);
			settle.current();
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(element);
		return () => observer.disconnect();
	}, [least, page]);
	useLayoutEffect(() => {
		if (styled === undefined) return;
		const shown = copy === null ? styled.body : styled.importNode(copy.root, true);
		if (copy !== null) styled.body.append(shown);
		const elements = [...shown.querySelectorAll("*")];
		const places = copy?.places ?? SAMPLE_PLACES;
		/** Where this frame was put by another: its own scroll event then says nothing new. */
		const put = new Map<number, number>();
		const apply = (part: number) => {
			places.apply(part, elements);
			const scroller = elements[part];
			if (scroller !== undefined) put.set(part, scroller.scrollTop);
		};
		settle.current = () => {
			for (const part of places.parts) apply(part);
		};
		settle.current();
		const stop = places.listen(apply);
		const scrolled = ({ target }: Event) => {
			const part = elements.indexOf(target as Element);
			if (part < 0 || Math.abs(elements[part]!.scrollTop - (put.get(part) ?? -1)) < 1) return;
			put.set(part, elements[part]!.scrollTop);
			const place = placeOf(elements[part]!, (element) => elements.indexOf(element));
			if (place !== undefined) places.set(part, place);
		};
		styled.addEventListener("scroll", scrolled, { capture: true, passive: true });
		return () => {
			stop();
			settle.current = () => {};
			styled.removeEventListener("scroll", scrolled, { capture: true });
			if (copy !== null) shown.remove();
		};
	}, [styled, copy]);

	// The keyboard scrolls what a page scrolls most: its chat, or the samples.
	const onKeyDown = (event: KeyboardEvent) => {
		const parts = [...(styled?.querySelectorAll("*") ?? [])].filter(
			(part) =>
				part.scrollHeight > part.clientHeight + 1 &&
				/auto|scroll/.test(styled!.defaultView!.getComputedStyle(part).overflowY),
		);
		const main = parts.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
		const by =
			main && { ArrowDown: 40, ArrowUp: -40, PageDown: main.clientHeight, PageUp: -main.clientHeight }[event.key];
		if (by === undefined) return;
		main!.scrollTop += by;
		event.preventDefault();
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset groups controls; this is a picture that scrolls.
		<div
			aria-label={title}
			className={styles.box}
			onKeyDown={onKeyDown}
			ref={box}
			role="group"
			style={{ background: theme.background }}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard scrolls it.
			tabIndex={0}
		>
			<iframe
				className={styles.page}
				data-ready={styled !== undefined && styled === page ? "" : undefined}
				onLoad={loaded}
				ref={frame}
				srcDoc="<!doctype html><title></title>"
				tabIndex={-1}
				title={title}
			/>
			{styled !== undefined && copy === null ? createPortal(<Samples />, styled.body) : null}
		</div>
	);
}
