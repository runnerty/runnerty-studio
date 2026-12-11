# Publishing a release

The checklist to publish `@runnerty/studio` to npm. The first release is `0.1.0-alpha.0`, under the dist-tag
`next`. `publishConfig` in `package.json` sets `tag: next` and `access: public`, but npm 11 does not show that tag
in `npm publish --dry-run` ("with tag latest"), so every command here gives `--tag next` explicitly. Run it only when the owner says so.

## 1. Before

- [ ] The working tree is clean, on `main`, with everything committed (`git status`).
- [ ] `package.json` has the version to publish, and `package-lock.json` agrees (`npm install --package-lock-only`).
- [ ] `CHANGELOG.md`: the entry of that version, with the date of the release instead of `unreleased`
      (`# [0.1.0-alpha.0](DD/MM/YYYY)`, as Runnerty writes it).
- [ ] `TESTED_ENGINE_VERSION` in `src/shared/api.ts` is the Runnerty version the release was tested with, and the
      requirements in `CHANGELOG.md` and `README.md` say the same.
- [ ] Runnerty and its modules of that version are on npm: `npm view runnerty dist-tags` (`next` is
      `4.0.0-alpha.0` or later).
- [ ] The images of the docs are current: `npm run build && npm run screenshots`, then look at `docs/site/img/`.

## 2. Checks

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run e2e          # system Chrome; the test that needs the demo MySQL skips itself without it
npm run build        # also writes THIRD-PARTY-NOTICES: commit it if it changed
git status --short   # nothing: the notices of the build are the committed ones
```

## 3. Rehearsal, without publishing

```bash
npm run rehearse-release        # node scripts/rehearse-release.ts [--tarball file.tgz] [--port n] [--keep]
```

It needs the network (the npm registry) and takes about a minute. From a clean copy of the repository (this
checkout's `dist/` is not touched) it:

1. runs `npm ci` and `npm pack` (whose `prepack` builds);
2. checks the tarball: `LICENSE`, `README.md`, `CHANGELOG.md`, `THIRD-PARTY-NOTICES` and `dist/` are in it, and
   nothing of `src/`, `test/`, `e2e/`, `scripts/`, `docs/`, `.tmp/`, fixtures or source maps; the version and
   `publishConfig`; and prints the file count and the sizes;
3. copies `test/fixtures/demo` to a temp folder and installs there the tarball, `runnerty@next` and the fixture's
   modules (`@runnerty/*@next`) from npm, and checks that no devDependency of the Studio came with it;
4. starts `npx runnerty-studio --no-open --port=<free port> --offline` and, from outside: `--version`, the banner,
   `GET /` and its script, the Content-Security-Policy, `401` without a session, `403` for another `Host`, `403`
   without the Studio's header, no cookie for a wrong token, the token exchanged for an `HttpOnly`,
   `SameSite=Strict` cookie, `GET /api/project` (versions), `GET /api/documents` (the chain files),
   `POST /api/inspect` (the chains), `POST /api/validate` (no errors) and `GET /api/modules/catalog` (the bundled
   list, with `--offline`); then stops it with `SIGTERM`;
5. checks the refusals: a folder without a Runnerty project, a project without runnerty, and a project with
   `runnerty@3` (installed from npm).

It ends with `All checks passed. Nothing was published.` and exit code 0, and removes its temp folder and the
processes it started.

The same exchange by hand, with the URL that the Studio prints:

```bash
URL='http://127.0.0.1:4610/?token=…'                     # as printed
BASE=${URL%%/\?*}; TOKEN=${URL##*token=}
curl -si -X POST "$BASE/api/session" -H 'content-type: application/json' -H 'x-runnerty-studio: 1' \
  --data "{\"token\":\"$TOKEN\"}" | grep -i set-cookie   # runnerty_studio_session_4610=…; HttpOnly; SameSite=Strict
COOKIE='runnerty_studio_session_4610=…'                    # from the line above
curl -s "$BASE/api/project" -H "cookie: $COOKIE"
curl -s -X POST "$BASE/api/validate" -H "cookie: $COOKIE" -H 'x-runnerty-studio: 1' \
  -H 'content-type: application/json' --data '{}'
curl -s "$BASE/api/modules/catalog" -H "cookie: $COOKIE"
```

Then a dry run of the publication, which runs `prepublishOnly` (lint, typecheck, tests) and `prepack` (build):

```bash
npm publish --dry-run --tag next   # must say: "with tag next and public access", 87 files as in the rehearsal
```

## 4. The repository on GitHub

`package.json` points `repository`, `homepage` and `bugs` at `https://github.com/runnerty/runnerty-studio`, and the
README shows images of `docs/site/img/` by relative path, which npm resolves through the repository: create it
before publishing.

```bash
gh repo create runnerty/runnerty-studio --public --description "A local, visual development tool for Runnerty 4 projects" --source . --remote origin
git push -u origin main
```

`.github/workflows/ci.yml` runs on that push: lint, typecheck, unit tests, build, the check that
`THIRD-PARTY-NOTICES` is committed as the build writes it, and `npm pack --dry-run`. The end-to-end tests run only
from **Actions › CI › Run workflow** with "Also run the end-to-end tests".

## 5. Publish

```bash
npm whoami                       # a user with publish rights on the @runnerty scope
npm publish --tag next --access public
git tag -a v0.1.0-alpha.0 -m "Runnerty Studio 0.1.0-alpha.0"
git push origin v0.1.0-alpha.0
```

On GitHub, a release from the tag, with the entry of `CHANGELOG.md` and marked as a pre-release.

## 6. After

- [ ] `npm view @runnerty/studio dist-tags` says `next: 0.1.0-alpha.0`. The registry may also point `latest` at
      the first version of a new package, whatever its tag: expected while it is the only version. The first
      stable release, published with `--tag latest`, moves it.
- [ ] `npm view @runnerty/studio@next` shows the files, the licence (MIT), the repository and `engines`.
- [ ] In an empty folder, with a Runnerty 4 project: `npm i runnerty@next && npx @runnerty/studio@next` opens it.
      `npx @runnerty/studio@next --version` prints the version.
- [ ] The README renders on npm with its images.
- [ ] The docs page (`docs/site/studio.md`) goes to the Runnerty docs site, as `docs/site/README.md` explains, and
      its link to `docs/engine-proposals.md` works.

## Next releases

The same steps. For a stable version (`0.1.0`), publish with `npm publish --tag latest` and keep `next` pointing
at the newest prerelease (`npm dist-tag add @runnerty/studio@<version> next`).
