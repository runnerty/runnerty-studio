# Accessibility of Runnerty Studio

The aim is WCAG 2.1 AA in every page of the Studio, plus two criteria of WCAG 2.2 (focus not obscured, target size
of 24 px) where they were cheap, and every task doable with the keyboard alone and understandable with a screen
reader. This page says what was checked, how, and what is known not to be there.

## How it is checked

- **axe** (`@axe-core/playwright`, rules tagged `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and
  `best-practice`) runs in `e2e/phase5-a11y.e2e.ts` on every page and on the main states of each one, **in both
  themes**: the Overview, Chains, the chain editor (canvas, a block selected with each inspector tab, a link
  selected, chain settings, Outline, data flow, each bottom panel, the JSON view, the context menu and the actions
  menu), the dialogs (Run chain, New chain, the changes preview, the save review, Add module), the command palette,
  the Map, Schedules (list, day, week, month), the scheduler's registry and a firing, Runs and a run detail, Watch,
  Tests (a file, a case and its editor, coverage), every section of Config, Modules, Environment, Problems and the
  page for an unknown address. Any violation fails the test. `A11Y_REPORT=<file>` writes every violation found to
  a file, for an audit. `e2e/env-secrets.e2e.ts` adds the states of the Environment page (values to fill in, a
  refused value) and its dialogs (`.env` from `.env.example`, `.env.example`, `.gitignore`, the values of a module
  just declared), in English and, in both themes, in Spanish. `e2e/webhook.e2e.ts` does the same for each step of
  the webhook wizard (server, new server, route, env values, review, the call), in both themes and in both
  languages; the focus goes to the heading of each step as it opens.
- **The keyboard alone**, in the same file: no click, no hover, no drag; only key presses after loading a page.
  1. From the Overview to a chain, then along its blocks with the arrow keys, checking the name and the
     description of each block; Enter to the inspector and Escape back.
  2. Add a process after a block (`A`), fill its command in the inspector, make another block wait for it (`L`, no
     drag), change the condition of that link from its menu (Shift+F10), save (Ctrl/⌘+S); the file on disk and
     `runnerty validate` are checked.
  3. Open Run chain, reach its preview, cancel: the focus goes back to the button.
  4. Switch the Schedules view to Week and open a day from one of its occurrences.
  5. Open a test case, break an expectation, run the case and reach the failure, which selects its process.
  6. Switch the theme from the sidebar, open the shortcuts with `?` and close them.
- **Unit tests** (`test/web/canvas-a11y.test.ts`): where the arrow keys go on the graph, what a block and a link
  say, and the shortcuts table.
- **Token contrast** (`test/web/theme-contrast.test.ts`): every text and state colour against the surfaces it is
  used on, in both themes.

Commands: `npm test`, `npx playwright test e2e/phase5-a11y.e2e.ts` (part of `npm run e2e`).

## Structure

- Each page has one `h1`, a document title (`<h1> · <area> · Runnerty Studio`) and landmarks: the sidebar
  (`Studio`, with the `Main` navigation), the page (`main`), and on a chain the Outline (navigation), the canvas
  (`Chain`), the inspector (`Inspector`, complementary) and the panels (`Panels of the chain`).
- A skip link goes to the content. When the page changes, the focus moves to its heading and its title is
  read.
- Announcements go to one polite live region: saved, save failed (also as toasts), validation finished with its
  number of problems when that number changes, a run started and ended with its result, a process added, a link
  made, changed or removed. Messages are not repeated within a second.

## The canvas

xyflow's own keyboard handling (arrow keys that move the selected node by pixels, with assertive announcements)
is turned off: moving a block by pixels means nothing in a graph whose layout is automatic. Instead:

- **Tab** reaches the canvas once. Its one tab stop is the selected block, or the last one that had the focus, or
  Start. Each block is named `Process KEY`, `for_each KEY` or `Start of the chain`, and described: its executor,
  where it is (step n of the sequence, row process n of a for_each, once per row of a process), what it waits
  for and with which status, what waits for it, its problems and, while a run is shown, its state. Each link is
  named like `REPORT after PER_ORDER, finalized`.
- **Arrow keys follow the graph**, not the screen: → goes to a block that waits for this one (into a for_each, its
  first row), ← back to the block it came from (or one it waits for), ↓ and ↑ between siblings (blocks that wait
  for the same block), falling back to the order of the Outline. **Home** is Start, **End** the last block,
  **Shift+arrows** add to the selection. On a link, → and ← go to its target and its source.
- **Enter** opens the block or link in the inspector; **Escape** in the inspector comes back to it.
- **Shift+F10** or the menu key opens the actions of the block or link (the same menu as a right click): add a
  process after, link to, its links, wait condition of a link, remove a dependency, run per row, wrap or unwrap a
  for_each, move a step, delete. A selected block also shows an actions button (`…`) on the selection bar.
- **A** adds a process after the block (the executor is picked in a menu). **L** makes another block wait for this
  one. **Alt+↑ / Alt+↓** move a step of a sequence or a process in the file. **Delete** deletes (with the same
  confirmation as before). **F** fits the view, **D** shows the data flow.
- After an action the focus stays on the block, goes to the new block or link, or comes back to the graph when
  the block is gone.
- The zoom controls are buttons with names; the minimap is an image with a name and adds nothing a keyboard needs.
- The **Outline** is the same graph as a list: every process in order, with the same description (place, waits
  for, problems, run state). Alt+↑/↓ and Delete work there too.

## Keyboard shortcuts

One table (`src/web/app/keymap.ts`) is both what the handlers match and what the **Keyboard shortcuts** dialog
lists (`?`, or _Keyboard shortcuts_ in the command palette). Single-key shortcuts never act while typing in a
field. Code editors keep Tab for indenting; **Escape then Tab** (or Shift+Tab) leaves them, as their description
says, and Escape in a code editor does not close the dialog it is in.

## Colour, forms, motion

- No state is told by colour alone: run states, diagnostics (circle for an error, triangle for a warning), schedule
  marks, test results, coverage marks and the lines of the changes preview also have an icon, a sign or a word.
  The dot charts and the day, week and month grids have a text summary and a list or table behind them.
- Form fields have labels; help, errors and problems are linked with `aria-describedby`, errors set
  `aria-invalid`, required fields are marked `aria-required` and say "Required". The expression field says what it
  resolves to while its preview is open.
- `prefers-reduced-motion` stops the pulse of running blocks, the animations of edges, the transitions and the
  animated moves of the canvas's view. The cascade of a selected block (what it sets in motion lights up along its
  links, what it waits for in a quieter ring) is then shown at once, still; the flow into a running block is a
  still dotted line. `e2e/flow-animation.e2e.ts` checks that nothing on the canvas animates then.
- The cascade is never told by motion or colour alone: each block's description ends with it in words ("Sets 7
  processes in motion, 2 only if it fails. 3 processes run before it"), and the links outside it recede (edges
  only: the text of every block and label keeps its contrast).

## Known limits and exclusions

- axe's `region` rule (a best practice) is not counted for menus and popovers: they are portalled to the end of
  the page, outside the landmarks, only while open, and the focus moves into them and back.
- While a chain is selected on the **Map**, the chains not related to it are dimmed to 40 % on purpose, and their
  text is then below 4.5:1; that `color-contrast` is not counted, only on those dimmed cards. Selecting another
  chain, or Escape, brings them back.
- Nothing else is excluded.
- The radio groups made with Radix's toggle group move the focus with the arrow keys and select with Space or
  Enter (as Radix does), where the ARIA radio pattern selects on arrow.
- The per-process dots of a for_each's rows in a run are colour plus a text label, without a shape of their own.
- Dragging (to link blocks, to reorder in the Outline) has the keyboard alternatives above; drawing a rectangle to
  select has Shift+arrows.

## Not verified

- **No real screen reader** (VoiceOver, NVDA, JAWS) was used. Names, descriptions and live regions were checked
  through the accessibility tree that the browser exposes (Playwright's role, name and description queries).
- Only Chromium was tested.
- Zoom to 200 % and windows of 1280×720 were not checked by an automated test.
- axe finds about a third of the problems that a person finds; passing it is not conformance.
