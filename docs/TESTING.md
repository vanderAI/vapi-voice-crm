# Testing

Run the offline suite from the repository root with Node.js 24. It uses Node built-ins and requires no package installation or provider accounts.

```sh
node --permission --allow-fs-read="$PWD" \
  --require "$PWD/scripts/block-network.js" \
  --test-isolation=none --test tests/*.test.js
```

The test process has a read allowlist and a preload that blocks common network APIs. A test exercises the network guard. In-memory provider responses drive the mock integrations.

| Review-edition suite | Observed on Node.js 24.23.0 |
| --- | ---: |
| Adapted [core workflow safety](../tests/core.test.js) | 91 passed |
| Adapted [follow-up safety](../tests/followup.test.js) | 27 passed |
| New [mock replay, graph and network checks](../tests/replay.test.js) | 15 passed |
| **Total** | **133 passed, 0 failed** |

The core and follow-up cases cover identity conflicts, final-payload readiness, phone normalisation, exact lookup, ambiguous matches and invalid CRM acknowledgements. The replay cases exercise the full fixture path, replay before and after the simulated TTL, partial failure, trace content, graph safeguards and source parity. Read [source and scope](SOURCE_AND_SCOPE.md) for provider behaviours that need separate verification.

The earlier private snapshot reported 212 passing core safety tests, 90 passing follow-up tests and four successful standalone scripts. Those suites covered two private workflow surfaces and included cases beyond the review edition. The current counts above are from the adapted graph and its own files.

After changing Node 2, run `node scripts/sync-node2-workflow.js` and rerun the suite. The parity check fails if the embedded copy drifts.
