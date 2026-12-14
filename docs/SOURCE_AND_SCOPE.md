# Source and scope

The source comes from a validated private snapshot of the independent Vapi Voice CRM project. The review edition carries forward the event validation, call-ID derivation, strict structured identity checks, Redis routing, exact contact lookup, write builders and acknowledgement gates. The workflow retains its n8n node IDs so the embedded decisions are easy to compare with the extracted JavaScript.

| Boundary | Review-edition adaptation |
| --- | --- |
| Identity | Direct `customer.name` writes in the private project depended on a trusted upstream source. The offline edition has no such source and requires caller confirmation inside the approved `crm_identity_v1` output. A contradictory same-call customer name can still veto structured evidence. |
| Callback | The earlier optional meeting branch and its parser are outside this edition. Both acknowledged contact branches lead directly to the note. The note uses an escaped callback summary and a call ID. |
| Provider transport | The graph is inactive. The webhook path is generic, credential references and auth loaders are removed, and provider endpoints use reserved example domains. The Redis community node's parameters are represented in the workflow. The replay models its response in memory. |
| Observability | The Langfuse route sends decision metadata to a mock sink. The canonical loader and private trace configuration are outside the review edition, and the trace body omits conversation text. |
| Source sync | The private project synchronises Node 2 into its production and staging definitions. The review copy has one offline export and a sync script and parity test for that export. The adapted module was also synced and validated against isolated copies of both original workflow surfaces. |
| Fixtures and verification | Adapted private regression suites run against the single offline graph. The JSON fixture and in-memory replay are new review tooling. All example call data is synthetic. |

The replay executes the checked-in JavaScript and Switch/request expressions for a single item. It models provider responses and the clock. n8n runtime and import compatibility, Redis concurrency and persistence, HubSpot delivery and search behaviour, webhook authentication, and Langfuse ingestion remain outside this verification. Provider and workflow execution errors can stop before the trace step. A separate live verification would require provider configuration, authentication and an approved test environment.

## Development approach

Mohammad Mazloom owns the independent project and directed modular planning, prompt design, agentic implementation, debugging and testing. AI coding assistants contributed to implementation and review, including the preparation and offline verification of this edition. This credits project-level direction and assisted implementation without assigning individual historical changes where the record is incomplete.
