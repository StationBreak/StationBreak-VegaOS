# Security policy

## Reporting a vulnerability

Please report security vulnerabilities privately through GitHub: on the repository's **Security** tab, choose
**Report a vulnerability**. Only the maintainers see the report until a fix is published. See GitHub's guide,
[Privately reporting a security vulnerability](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability).

**Don't report them in public issues, pull requests or discussions.** A public report tells everyone about the
problem before there's a fix.

To help us reproduce and fix the problem, please include:

- what the vulnerability is and what an attacker could do with it;
- the steps to reproduce it, or a proof of concept;
- the StationBreak for Vega OS build you found it in (for example, the commit SHA or the package's version), and the
  device and Vega OS version.

Please don't put a real server address, account name, password or access token in a report. Use a throwaway test
server and made-up credentials.

Redact server addresses, tokens and account names in logs and screenshots you attach.

## Supported versions

StationBreak for Vega OS has no store release yet. Until there is one, only **the latest `main` build** is supported,
and fixes go to `main`.
