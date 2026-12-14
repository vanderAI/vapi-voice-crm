# Workflow architecture

| Stage | Acceptance rule | Failure path |
| --- | --- | --- |
| Webhook acknowledgement | Return receipt before processing the payload | Receipt and CRM completion are separate events |
| Final payload | Supported final event type, consistent call ID, same-call summary and transcript, eligible phone or email | Exit before Redis and HubSpot |
| Identity | Exact `crm_identity_v1`, same-call lineage, complete names, permitted source, write permission, confidence of at least 0.85 and explicit caller readback or correction | Omit both name properties |
| Redis claim | `SET` with `NX` and a seven-day expiry against the validated call ID | Only explicit success leads to HubSpot |
| HubSpot lookup | Search exact keys, then independently compare returned properties with the submitted evidence | Skip failed, archived, paged, ambiguous or contradictory results |
| Contact and note | Update only matched keys. Permit an email-only create on a valid zero-match result. Require an acknowledged contact ID before linking the note | An invalid acknowledgement halts the route before the note |
| Langfuse | Emit a call-correlated trace after a skip or a note response on the normal route | A hard error can end the workflow before tracing |

Final-event validation accepts the supported `end-of-call-report` and `call.ended` envelope shapes. It requires a consistent summary of at least 25 characters and transcript of at least 80. The transcript is an input to the completeness check. The name gate reads fields in the structured result, and the final create and update builders recheck the complete, non-placeholder pair. The workflow consumes caller confirmation recorded by the upstream structured contract.

The search request preserves the full E.164 phone key. With both keys available, separate filter groups allow a conflicting phone and email match to surface. The workflow compares full phone numbers and case-insensitive email values on the returned contact. A verified email match can update the email without claiming a previously unverified phone. A zero-match lookup with a valid phone skips creation, including when both keys are present.

The note stores the supplied callback context from the final summary and the call ID. The review build keeps intake qualification upstream and limits the workflow output to the callback note. Its trace contains the validated call ID where available, a recognised event type and a decision outcome. A trace recording a note response is evidence that the route reached the response.

The [duplicate-event decision record](ENGINEERING_DECISIONS.md) covers the lock window and partial-write trade-offs. [Source and scope](SOURCE_AND_SCOPE.md) describes the mock transport and the gap between offline checks and provider behaviour.
