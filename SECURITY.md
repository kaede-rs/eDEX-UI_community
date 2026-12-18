# Security Policy

## Supported Versions

eDEX-UI Community is an unofficial fork of the archived
[GitSquared/edex-ui](https://github.com/GitSquared/edex-ui). The
upstream project is no longer maintained and does **not** receive
security reports for this fork.

| Version | Supported                       |
| ------- | ------------------------------- |
| 3.x     | Yes                             |
| < 3.0   | No (upstream / pre-fork builds) |

## Reporting a Vulnerability

Please report vulnerabilities privately through GitHub private
vulnerability reporting on this repository:

<https://github.com/kaede-rs/eDEX-UI_community/security/advisories/new>

Do not open a public issue for a security problem, and do not send
reports to the upstream author's address — they cannot fix this
fork. No public email contact is published; the private reporting
form above is the contact.

Please include a description of the issue, the version/commit, and
steps to reproduce. You should receive an acknowledgement through
the advisory thread; fixes ship in a new release with the advisory
published alongside it.

Vulnerabilities in the bundled runtime itself (Electrobun, Bun,
CEF/Chromium) should also be reported to those projects; tell us
as well so the pinned versions here can be updated.
