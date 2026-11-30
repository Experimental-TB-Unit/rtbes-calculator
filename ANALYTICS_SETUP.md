# Optional anonymous analytics

Analytics are disabled by default. In `index.html`, the configuration is:

```html
<script>window.RTBES_ANALYTICS={domain:""};</script>
```

After an authorised Plausible site has been created, insert only its configured
domain between the quotation marks. An optional self-hosted endpoint can be
added as `endpoint`. Do not add case identifiers or clinical properties.

When a domain is configured, the calculator displays a consent dialog with two
equally available choices. Users who decline retain full access. Users can
reopen `Privacy settings` and change their preference.

Only these event names are implemented:

- `pageview`
- `baseline_completed`
- `followup_completed`

The event body contains the event name, calculator URL, configured analytics
domain and application version. It does not contain generated case codes,
demographics, radiological observations, scores, quadrants or images. Completed
events are marked locally by visit identifier to avoid duplicate counting on
the same device; that identifier is never transmitted.

Counts represent consenting use, not all users. Institutional review of the
privacy text, provider agreement and retention settings remains required before
activation.
