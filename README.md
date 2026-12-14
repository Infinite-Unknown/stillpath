# Stillpath

**Calmer routes through busy buildings.**

Live: https://infinite-unknown.github.io/stillpath/

Demo video: https://youtu.be/uhH1p2ZKw38

![Stillpath: a sensory map of a school floor with the calmest route drawn next to the shortest](assets/plan-calm-route.png)

Noise, bright light, crowds and strong smells can overwhelm autistic and other sensory-sensitive people. A school, library or event hall is a different place at 9 am than at noon, and the shortest corridor is often the loudest one. Some venues publish a "sensory map" as a PDF, but it treats every visitor and every hour the same, and it cannot tell you which way to walk.

Stillpath is a sensory map with a route finder. You say how much each sense bothers you, pick the time of day, a start and a destination, and it draws the **calmest route** next to the shortest one. It tells you how much sensory load you avoid, how much further you walk, and why.

- **Your answers, your map.** Four sliders (sound, light, crowds, smell). The heat layer and the route redraw as you move them.
- **Compare, with reasons.** "71% less sensory load, 9 m longer, about 9 s more. Avoids Main corridor (sound 4/4, crowds 4/4) and Garden courtyard at midday." Distance, walking time and metres spent in high-load zones for both routes.
- **Time of day.** Morning, midday, afternoon, evening. Each zone carries its own ratings per period, so the route can change when the lab lets out.
- **Nearest quiet space.** Press `Q` (or the button) and it routes you, the calm way, to the closest room marked as a quiet space.
- **Every map fact is also text.** Step-by-step directions with the load of each step, a sortable zone table, and a short summary that screen readers announce when the route changes.
- **Comfort settings change the app itself.** Text size, Atkinson Hyperlegible Next or OpenDyslexic or your system font, wider spacing, softer colours or high contrast, and motion off / on / follow the device.
- **Make a map of your own venue.** A built-in editor: paint zones on a grid, name them, rate each sense for each time of day, mark quiet spaces.
- **Share as one link.** The whole map is compressed into the link itself. No account, and nothing is uploaded: the map data travels in the link, not through a server. Opening the link shows the map and says where it came from.

The bundled venue, "Maple Hall College, ground floor", is **fictional**. Its ratings are illustrative, not measurements, and the app labels it "Sample venue, illustrative ratings".

## Screenshots

| | |
|---|---|
| ![Route comparison card](assets/compare-card.png) | ![Zone table sorted by load](assets/zone-table.png) |
| Route comparison: load, distance, walking time and the reason | Zone table, sortable, with a "Go here" button per zone |
| ![Comfort settings with OpenDyslexic, wide spacing and soft colours](assets/comfort-settings.png) | ![Map editor with a new quiet room painted in](assets/editor-share.png) |
| Comfort settings applied to the whole app | Editor: paint a zone, mark it as a quiet space, copy the share link |

## Accessibility

Built for the people it is about, and for anyone using a keyboard or a screen reader.

- The map works without a mouse: `Tab` to the map, arrow keys move between zones, `Enter` sets the destination, `S` sets the start, `Q` finds the nearest quiet space. A focus ring follows the outline of the zone.
- Load is never shown by colour alone: each level has its own dot pattern, and every zone label says its level in words ("Medium · 2").
- The route is also a numbered list of steps, the zones are also a table, and an `aria-live` region announces the new route in one sentence.
- Text size up to 150%, a dyslexia-friendly font, wider letter and line spacing, soft and high-contrast palettes, and a motion switch that also respects `prefers-reduced-motion`. Layouts were checked by eye at the largest settings at 375 px and 1440 px.
- A skip link, labelled controls, and plain language throughout.
- Checked with axe-core (WCAG 2.0 / 2.1 / 2.2 A and AA rules plus best practices) in the plan view, zone table, editor, comfort sheet, and the soft and high-contrast palettes: 0 violations.

## How it works

- The venue is a grid of 1.5 m cells. Each zone has four ratings from 0 (none) to 4 (very strong) for each of the four times of day.
- Your sliders are weights. A zone's exposure is the weighted average of its ratings for the chosen time, from 0 to 1, shown as a level from Calm to Very high.
- The route search is A* over (cell, heading). A step costs `1 + 14 × exposure²`, so loud zones cost much more than quiet ones, and a small penalty per turn keeps the line straight. The shortest route is the same search with every step costing 1.
- "Sensory load" of a route is the sum of exposure² over its cells, so the calm route never has more load than the shortest one.
- The nearest quiet space is found with one Dijkstra pass from the start over every room marked as a quiet space.
- Share links: the venue JSON is deflated with the browser's `CompressionStream` and base64url-encoded into `#map=...`. The hash never reaches a server. Links are validated on load; a broken link shows a clear message and the sample map.
- Your sliders, time and last map are kept in `localStorage` on your device only.

## Run it

Needs Node 20.19 or newer.

```sh
npm install
npm run dev        # http://localhost:4310
npm test           # unit tests (route search, comparison, quiet space, share links)
npm run build      # static site in dist/
npm run preview    # serve dist/ on http://localhost:4311
npm run check:flows  # 14 browser checks against the preview (needs Playwright's Chromium: npx playwright install chromium)
npm run check:a11y   # axe-core audit in six states against the preview
```

`dist/` is a plain static folder: it can be hosted on any static host.

## Tech

- TypeScript, Vite, no UI framework. The map is SVG drawn from the grid.
- Vitest for the unit tests; Playwright and axe-core for the browser and accessibility checks in `scripts/`.
- Fonts: Atkinson Hyperlegible Next and OpenDyslexic, self-hosted through Fontsource, both under the SIL Open Font License 1.1.
- Browser APIs: `CompressionStream` / `DecompressionStream`, Popover, Web Animations, `speechSynthesis` for "Read aloud", Clipboard.

## Known limits

- One floor per map. Stairs and lifts between floors are not modelled.
- Ratings are what the organiser enters. The app does not measure sound or light.
- Very large maps make long share links. The sample venue (40 × 26 cells) with one extra zone fits in a link of about 1,250 characters.
- "Read aloud" uses the browser's built-in speech, so the voice depends on the device. It was not part of the automated tests.

## Licence

MIT, see [LICENSE](LICENSE).
