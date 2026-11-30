## Blocking
- located pr1.spec.md, TC-2: the fixture uses a key the test environment marks unlimited, so the limiter is skipped and the action cannot reach the 429 it expects. Use a counted key and drop its exemption.

VERDICT: NEEDS CHANGES
