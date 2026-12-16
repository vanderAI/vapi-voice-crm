# Identity-Safe Qualified Callback

Turn a qualified voice enquiry into a HubSpot callback note while protecting contact names and suppressing repeat processing for the same call. The workflow acknowledges the Vapi webhook, validates the final event in n8n, claims the call ID in Redis and verifies the HubSpot match before writing.

The contact key and the authority to change a name are separate. A verified phone match can support follow-up even when the name is unverified. In that case the update omits both name fields. A confirmed `crm_identity_v1` result is required to send them.

## Video Demonstration

[![From conversation to CRM. Download the 2:51 video demonstration.](docs/voice-crm-demo-thumbnail.png)](https://github.com/vanderAI/vapi-voice-crm/releases/download/voice-crm-demo-v01/Identity-Safe-Qualified-Callback-final-release-v01.mp4)

Follow an inbound demo call through Vapi, n8n and Redis to a HubSpot note with a qualified callback preference. The recording shows how a confirmed structured result authorizes the CRM name update.

The video shows an earlier implementation and uses a synthetic caller voice. The V3 offline replay below runs the current repository workflow with mock providers.

[Download the video (1080p MP4, 2:51)](https://github.com/vanderAI/vapi-voice-crm/releases/download/voice-crm-demo-v01/Identity-Safe-Qualified-Callback-final-release-v01.mp4)

## Run the offline replay

Use Node.js 24 and run the replay from the repository root.

```sh
node --require ./scripts/block-network.js examples/replay.js
```

| Synthetic run | What you should see |
| --- | --- |
| Confirmed identity | One contact update with both name fields, followed by one callback note |
| Same-call replay | The lock denies a second CRM write sequence and the trace records the reason |
| Unverified name | The note still follows the contact update, with both name fields omitted |

The replay runs against the checked-in graph using in-memory providers. It requires no credentials or package installation.

## Architecture

```mermaid
flowchart LR
    V[Vapi final call] --> G[n8n validate event and identity]
    G -->|Eligible| R[Redis claim call ID]
    R -->|Acquired| H[HubSpot verify contact match]
    H -->|Verified or eligible email-only create| C[Write contact]
    C -->|Acknowledged| N[Associate callback note]
    G -.->|Ineligible| L[Langfuse trace]
    R -.->|Lock not acquired| L
    H -.->|Unsafe match| L
    N -.-> L
```

## Inspect the implementation

| Evidence | What to look for |
| --- | --- |
| [n8n workflow](workflows/qualified-callback.json) | Final-event routing, the Redis lock, verified lookup, write acknowledgement and note association |
| [Node 2 validation](lib/n8n_node2_js_cleaning.js) | Same-call evidence, exact schema, confirmation, conflicting identity and phone normalisation |
| [HubSpot helpers](lib/hubspot_safe_upsert_builders.js) | Exact search keys, ambiguous-result handling and omission of unauthorised names |
| [Tests](docs/TESTING.md) | Commands and coverage for the adapted regressions and mock integrations |

The [architecture notes](docs/ARCHITECTURE.md) explain the acceptance rules. The [duplicate-event decision record](docs/ENGINEERING_DECISIONS.md) documents the retry trade-off. The [source and development notes](docs/SOURCE_AND_SCOPE.md) cover adaptations and AI assistance.

**Mohammad Mazloom** · AI Automation & Integration Specialist · London, United Kingdom

Available for international remote employment, contracts and technical collaboration.
