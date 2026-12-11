# A page for the Runnerty docs site

`studio.md` is a proposal for the Runnerty docs site (the Docusaurus site of `runnerty/docs`). It follows the
format of the pages in its `docs/` folder: the same front matter, links between pages by file name, and images
next to the pages in `docs/assets/`.

## Where it goes

1. Copy `studio.md` to `docs/studio.md` (its id is `studio`).
2. Copy the images it uses from `img/` to `docs/assets/`, and change `./img/` to `./assets/` in the page:

   ```bash
   cp docs/site/img/studio-*.png ../docs/docs/assets/
   sed 's|(./img/|(./assets/|' docs/site/studio.md > ../docs/docs/studio.md
   ```

3. In `sidebars.js`, add `"studio"` to `Others`, after `"testing"`:

   ```js
   Others: ["CLI", "validate-and-inspect", "shell-recipes", "testing", "studio", "webservice", "plugins", "post-quantum"],
   ```

4. Links from other pages (one sentence each):
   - `create-project.md`, after "Stop it with `Ctrl+C`…": "To see the project as a graph and edit it in the
     browser, start [Runnerty Studio](studio.md) in its folder: `npx @runnerty/studio@next`."
   - `validate-and-inspect.md`, at the end of the introduction: "[Runnerty Studio](studio.md) runs `validate` on
     every change of a draft, and `explain` and `expr` from its forms."
   - `testing.md`, at the end of the introduction: "In [Runnerty Studio](studio.md), the tests run on the draft and
     each case is painted on the graph of its chain; cases are written with forms."

The page links to `scheduler.md`, `testing.md`, `upgrade-4.md` and `shell-recipes.md` of the site, and to
`docs/engine-proposals.md` of the Studio's repository on GitHub (`https://github.com/runnerty/runnerty-studio`),
which must exist before the page is published.

## The images

`img/` is written by `scripts/screenshots.ts` (1440×900 at device scale factor 2, dark theme) from the built
Studio on a temp copy of `test/fixtures/demo`. Retake them after a change of the interface:

```bash
npm run build
npm run screenshots                       # every image
node scripts/screenshots.ts --only studio-run,studio-tests
```

The page uses `studio-overview`, `studio-inspector`, `studio-dataflow`, `studio-rename`, `studio-config`,
`studio-schedules`, `studio-run-dialog`, `studio-run` and `studio-test-case`; the README uses `studio-chain`,
`studio-run` and `studio-test-case`. `studio-modules`, `studio-tests` and `studio-map` are spares.
