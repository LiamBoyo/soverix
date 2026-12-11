# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

This policy covers the Soverix desktop app for Windows, built from this repository by the
[`soverix desktop (windows)`](.github/workflows/soverix-desktop-windows.yaml) GitHub Actions workflow.

## What is signed

- The Soverix desktop app for Windows: `Soverix.exe` and the files that ship with it (the Electron runtime and the
  native add-ons in `fluxer_desktop`), as installed by the Soverix installer and contained in the portable ZIP.
- The Soverix installer, `Soverix-<version>-win-x64.exe`.

Only files built by that workflow from this repository's source are signed. The Microsoft Store version is signed
by Microsoft, not by SignPath.

## Team roles

| Role | Who |
| --- | --- |
| Authors and committers | [LiamBoyo](https://github.com/LiamBoyo) |
| Reviewers | [LiamBoyo](https://github.com/LiamBoyo) |
| Approvers (approve each signing request) | [LiamBoyo](https://github.com/LiamBoyo) |

Every team member uses multi-factor authentication on GitHub and on SignPath.

## Privacy

The Soverix desktop app is a client for the Soverix service. It sends data to the Soverix servers the user signs in
to, checks pkgs.soverix.chat for app updates, and loads content that users post or open, such as embedded videos
and images. The [Soverix privacy policy](https://soverix.chat/privacy) describes what the service collects.
<!-- TODO(Soverix): check that the privacy policy link above is the right one before applying to SignPath. -->
