---
name: plugin-docs
description: Write or substantially revise a Pi Roam plugin's README, screenshots or Mermaid diagrams in this repository. Not needed for a changelog line or a small text fix.
---

Use `plugins/projects/README.md` as the pattern: its order, its diagram settings and its closing Installation block, which the site recognises word for word. Edit the Markdown in `plugins/<slug>/`, never the generated `docs/`.

- The first paragraph says what changes for the user and where to find it. The site shows it as the page's introduction.
- Take labels, shortcuts, defaults and limits from the code.
- Roam shows no raw HTML and no relative images. Screenshots go by absolute URL, under `https://ronsanzone.github.io/pi-roam-plugins/assets/screenshots/`, with alt text and no private data.
- Draw a diagram only where data moves between places or a decision affects several. The site sets its colours.

After changing a diagram, a screenshot or the structure, run `bun run build:site` and look at `docs/plugins/<slug>/index.html`, wide and at phone width.
