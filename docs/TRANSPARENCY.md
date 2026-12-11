# Publishing quarterly transparency reports

The public `/transparency` page is a manually reviewed report, not an uptime monitor or an automated legal-compliance claim. Its initial Q3/Q4 2026 entries intentionally contain no fabricated metrics.

After each UTC calendar quarter, aim to publish within 30 days:

1. Export the external availability monitor's checks for the precise quarter. Record interval, scheduled and successful checks, missing coverage, outage minutes and maintenance. Publish numerator/denominator and monitoring scope with the uptime percentage. Never extrapolate a process's runtime into quarterly availability.
2. Review the copyright-notice register. Deduplicate notices, count URLs separately, and reconcile received/actionable/incomplete-or-rejected/actioned/pending and counter-notice counts. Explain carry-over from earlier quarters; response times use first human response, not automated acknowledgments. Do not publish names, email addresses or submitted URLs.
3. Review privacy commitments against actual operations, applicable retention settings, policy changes and any verified incidents. Do not label an unreviewed quarter as zero incidents or certify legal compliance.
4. Update `transparency.html` with the reviewed figures, scope, sources/methodology and explicit publication date. Add the new quarter without removing prior summaries. Keep unpublished fields explicitly marked, and use “not applicable” only with an explanation.
5. For revisions, append a dated correction explaining changed figures. Use a reviewed PR so the repository history preserves the earlier publication.
6. Run the page/notice regression tests and verify English, Bengali, mobile table scrolling, and keyboard-accessible links before deploying.

Only aggregate verified data belongs in Git. Source logs and copyright correspondence must remain in access-controlled operator storage, not this repository.
