# Decision record · Gate CRM work on an atomic call-ID claim

**Problem.** The project history records mid-call webhook events passing a loose readiness gate and producing repeated CRM processing, including empty notes. Early duplicate handling used workflow-local static state. With separate executions, a check followed by a write leaves a window in which both deliveries can proceed.

**Decision.** Gate work on a complete final-call payload first. Then claim its validated call ID with one Redis `SET NX` operation and a seven-day expiry before any HubSpot lookup. The workflow advances only on a strict success response. Event eligibility and duplicate handling address different failure modes, so an intermediate update cannot claim the lock needed by the later final report.

**Implementation.** Both supported final event shapes resolve to the same lock key for the same call. The HubSpot lookup independently verifies contact keys and rejects ambiguous matches. A phone lookup with zero results stays on the skip route because separate call IDs can refer to one contact and a missing search result supplies insufficient evidence of uniqueness. The note route waits for an acknowledged create or update.

**Verification.** In the offline replay, two deliveries with different final event shapes and the same call ID yield one contact write and one note. Tests also cover a non-final event, unclear lock responses, separate calls, simulated expiry and stale or ambiguous CRM search results. The historical controlled call recorded lock acquisition. The replay case exercises repeat handling locally.

**Trade-offs.** The lock suppresses repeats within its window, including retries after a partial failure. An acknowledged contact can remain after a note error, and the repeat is still suppressed until expiry. Once the key expires, the same event can qualify again. Distinct calls can still race on the same contact. The lock governs admission to processing. The contact and note writes still commit separately.
