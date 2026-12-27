# Repository Guidelines & Public-Repo Safety

## Release Channels & GitHub Actions Workflows
- `.github/workflows/build-apk.yml` publishes **every automated build as a GitHub pre-release (Beta)** using `--prerelease`. Do not remove `--prerelease` from automated builds. It uses `paths-ignore: ["CHANGELOG.md"]` under `on.push` so `CHANGELOG.md`-only commits never trigger an extra Beta build or bump `github.run_number`.
- `.github/workflows/promote-release.yml` is the manual `workflow_dispatch` workflow that promotes an existing release tag to **Stable** and marks it **latest** (`gh release edit "$TAG" --prerelease=false --latest`) without rebuilding or re-uploading artifacts. It reads `## Unreleased` from `CHANGELOG.md` to update the GitHub Release notes, then moves those bullets into `## <tag> — YYYY-MM-DD`, resets `## Unreleased`, and pushes `CHANGELOG.md` with `[skip ci]`.
- Keep `permissions: contents: write` on release workflows (`build-apk.yml` and `promote-release.yml`). Do not add unnecessary write permissions (`actions`, `packages`, `id-token`, etc.).
- Keep existing signing secret handling and version formula unchanged:
  - `VERSION_NAME = ${APP_MAJOR_MINOR}.${max(0, github.run_number - BUILD_PATCH_OFFSET)}`
  - `ANDROID_VERSION_CODE = github.run_number`

## Changelog Tracking (`CHANGELOG.md`)
- Whenever making a user-facing feature, change, or fix, add or refine concise bullet(s) under `## Unreleased` in `CHANGELOG.md` (grouping related edits instead of adding duplicate bullets).
- Do **not** clear or archive `## Unreleased` during normal coding turns or when asked for a summary/commit message—`.github/workflows/promote-release.yml` is the single step that moves `## Unreleased` bullets to a released section (unless the user explicitly asks to clear/archive manually).

## Public-Repo Safety Rules
- **Never commit secrets**: Never commit `.jks`, `.keystore`, `.env`, API keys, tokens, or personal credentials to git.
- **No new secrets**: Reuse the built-in `GITHUB_TOKEN` (`secrets.GITHUB_TOKEN` / `github.token`) for GitHub Releases workflows and keep optional Android signing secrets scoped strictly to repository Actions secrets.
- **Untrusted input safety**: Pass `workflow_dispatch` inputs through `env:` variables in shell steps rather than interpolating `${{ inputs.* }}` directly into shell commands.
- **Launcher guardrails**: Preserve D-pad/Touch D-Pad navigation, Safe Home fallback, the 15-second foreground freeze watchdog, event-driven `HomeButtonAccessibilityService` (`android:canRetrieveWindowContent="false"`), and Arcade background suspension when making changes.

## Verification
- Run `tsc --noEmit` (`npm run lint`) and `npm run build` before finishing changes.
