# Security

## Supported versions

Only the latest release gets fixes. Novelink checks for new releases after it starts, so updating is the fix.

## Reporting a vulnerability

Report it privately: on GitHub, open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue for it.

Include what you found, the steps to reproduce it, and the version and system you used. This is a personal project, so replies are best effort, but every report is read.

## What Novelink does

- Projects stay on your computer, in folders you choose. Novelink sends no text anywhere.
- The only network request is the update check: Novelink reads `latest.json` from this repository's latest GitHub release. You can turn it off in Global settings → General → Updates.
- Every update file is signed, and Novelink installs only files whose signature matches the public key built into it.
