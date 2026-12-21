# Repository Guidelines & Public-Repo Safety

## Release Channels & GitHub Actions Workflows
- `.github/workflows/build-apk.yml` publishes **every automated build as a GitHub pre-release (Beta)** using `--prerelease`. Do not remove `--prerelease` from automated builds.
- `.github/workflows/promote-release.yml` is the manual `workflow_dispatch` workflow that promotes an existing release tag to **Stable** and marks it **latest** (`gh release edit "$TAG" --prerelease=false --latest`) without rebuilding or re-uploading artifacts.
- Keep `permissions: contents: write` on release workflows (`build-apk.yml` and `promote-release.yml`). Do not add unnecessary write permissions (`actions`, `packages`, `id-token`, etc.).
- Keep existing signing secret handling and version formula unchanged:
  - `VERSION_NAME = ${APP_MAJOR_MINOR}.${max(0, github.run_number - BUILD_PATCH_OFFSET)}`
  - `ANDROID_VERSION_CODE = github.run_number`

## Public-Repo Safety Rules
- **Never commit secrets**: Never commit `.jks`, `.keystore`, `.env`, API keys, tokens, or personal credentials to git.
- **No new secrets**: Reuse the built-in `GITHUB_TOKEN` (`secrets.GITHUB_TOKEN` / `github.token`) for GitHub Releases workflows and keep optional Android signing secrets scoped strictly to repository Actions secrets.
- **Untrusted input safety**: Pass `workflow_dispatch` inputs through `env:` variables in shell steps rather than interpolating `${{ inputs.* }}` directly into shell commands.
- **Launcher guardrails**: Preserve D-pad/Touch D-Pad navigation, Safe Home fallback, the 15-second foreground freeze watchdog, event-driven `HomeButtonAccessibilityService` (`android:canRetrieveWindowContent="false"`), and Arcade background suspension when making changes.

## Verification
- Run `tsc --noEmit` (`npm run lint`) and `npm run build` before finishing changes.
