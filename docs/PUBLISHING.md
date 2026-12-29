# Publishing Launch Tasks

Extension id: `gvastethecreator.launch-tasks`.

Publishing is an operator action. Building a VSIX does not authorize a tag, a GitHub Release, or a registry upload.

## Required evidence

1. Make sure that the CI run is green.
2. Run **Release** with `artifact-only` from `main`.
3. Download `launch-tasks.vsix` from the workflow artifact.
4. Make sure that the artifact checksum matches the SHA-256 file.
5. Install the VSIX in a clean VS Code profile.
6. Run, focus, and edit the fixture tasks.
7. Make sure that `README.md`, `CHANGELOG.md`, and `package.json` use the version that will ship.

## GitHub Actions

Publish to Marketplace only. A push to `main` runs CI. Start **Actions → Release** on `main` for an approved candidate.

| Input | What runs |
| --- | --- |
| `artifact-only` (default) | Build and test the VSIX. Download `launch-tasks-candidate` and check its SHA-256 before approval. |
| `github-release` | After approval, use the candidate for this commit or build if none exists. Create the GitHub release once and sync the stores in the same job. |
| `sync-stores` | Download the existing GitHub release and publish only missing versions. |
| `verify-stores` | Compare each public VSIX with the GitHub download. No uploads. |
| `verify-access` | Verify the same downloads and exchange the GitHub identity with each store. No uploads. |

Publishing a stable GitHub release from a draft also triggers the sync. Attach the original VSIX, its `.sha256` file and `release-artifact.json` before publishing. The `vX.Y.Z` tag must point to the candidate commit on `main`. A draft or prerelease does not publish to stores.

A matching version is a successful no-op. A different checksum, an unknown listing or a registry error fails the job. Resolve the cause before running `sync-stores`. Never move a tag or replace published files.

### Trusted publishing

Register `gvastethecreator` as the GitHub owner, `vscode-tasks` as the repository, `release.yml` as the workflow and `github-release` as the environment in [Marketplace → Trusted Publishing](https://marketplace.visualstudio.com/manage/publishers/gvastethecreator). There is no Open VSX listing for this extension.

Limit the `github-release` environment to the `main` branch and `v*.*.*` release tags. Run `verify-access` after setup. The workflow uses short-lived OIDC credentials. It needs no personal tokens.

## Public check

1. Open each public listing.
2. Make sure that the shipped version is available.
3. Install the public artifact in a clean profile.
4. Run the `echo` fixture task.
5. Open the settings panel.
6. Make sure that the support link opens the project repository.

## Rollback

Do not overwrite or delete a published version.

If a release has an error, correct the error and publish a new patch version.
