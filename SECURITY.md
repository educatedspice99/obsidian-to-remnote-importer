# Security and privacy

The importer needs read, create and modify access to the active RemNote knowledge base. Preview reads the selected source locally. Import sends note content and referenced attachments to RemNote. The local helper binds to loopback and keeps temporary attachment copies in memory. See the [README](README.md) for the full data flow and limitations.

## Known dependency advisory

Version 0.9.10 uses RemNote SDK 0.0.46, which depends on Zod 3. [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) describes a memory exhaustion issue when validating oversized collections. The audit flags both the SDK and Zod for this single high-severity issue. Whether imported data can reach the affected validation path remains unverified. Use trusted sources and review the preview before importing.

## Reporting

Report vulnerabilities privately through GitHub's private vulnerability reporting feature if available, or request a private contact channel from educatedspice99. Keep real notes, vaults, credentials and attachment URLs out of public issues.
