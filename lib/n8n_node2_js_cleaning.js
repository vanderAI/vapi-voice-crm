/**
 * SYNC: This file is the canonical source for workflow Node ID 2 `parameters.jsCode`.
 * After editing, run: node scripts/sync-node2-workflow.js
 *
 * n8n injects $json — do not add require() here.
 */
const FALLBACK = 'Data not provided';

const NAME_BLOCK = new Set(
  ['glad', 'we', 'unknown', 'customer', 'assistant', 'riley', 'test'].map((s) => s.toLowerCase()),
);

function trimUnicode(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function trimAscii(v) {
  if (v === undefined || v === null) return '';
  const s = String(v);
  let i = 0;
  let j = s.length - 1;
  while (i <= j && s.charCodeAt(i) <= 32) i += 1;
  while (j >= i && s.charCodeAt(j) <= 32) j -= 1;
  return i > j ? '' : s.slice(i, j + 1);
}

// HubSpot searches the national part. Keep the complete E.164 key for comparisons.
// Calling prefixes from the ITU E.164 numbering plans (www.itu.int/oth/T0202).
function nationalPhoneDigits(phone) {
  if (typeof phone !== 'string' || !/^\+[1-9]\d{6,14}$/.test(phone)) return '';
  const codes = (
    '1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 ' +
    '60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98 211 212 213 216 218 220 221 222 ' +
    '223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 ' +
    '244 245 246 247 248 249 250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 ' +
    '266 267 268 269 290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 370 371 ' +
    '372 373 374 375 376 377 378 380 381 382 383 385 386 387 389 420 421 423 500 501 502 ' +
    '503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 ' +
    '675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 800 808 850 852 ' +
    '853 855 856 870 878 880 881 882 883 886 960 961 962 963 964 965 966 967 968 970 971 ' +
    '972 973 974 975 976 977 979 992 993 994 995 996 998'
  ).split(' ');
  const country = codes.find(code => phone.startsWith('+' + code));
  if (!country) return '';
  const national = phone.slice(country.length + 1);
  if ((country === '1' || country === '7') && national.length !== 10) return '';
  return national;
}

function isValidE164Display(phone) {
  return Boolean(nationalPhoneDigits(phone));
}

function normalizeToE164(input, defaultCountryDialDigits) {
  if (typeof input !== 'string') return '';
  const display = input.trim();
  if (!/^(?:\+\d|0)(?:\d|[ .-]|\(\d+\))*$/.test(display) || /[ .-]$|\(0\)/.test(display)) return '';
  const compact = display.replace(/[ ().-]/g, '');
  let international = compact;
  if (compact.startsWith('00')) international = '+' + compact.slice(2);
  // The legacy fixture specifies an Iranian mobile in national trunk format.
  // Other national formats need their own verified dialing contract.
  else if (defaultCountryDialDigits === '98' && /^09\d{9}$/.test(compact)) {
    international = '+98' + compact.slice(1);
  }
  return isValidE164Display(international) ? international : '';
}

function isValidEmail(email) {
  if (typeof email !== 'string' || email.length > 254) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return false;
  const labels = domain.split('.');
  return labels.length >= 2 && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

/** Unicode letters, spaces, apostrophes, hyphens; length 2–80; blocklist unless structured. */
function isValidNameToken(s, allowBlocklist) {
  const t = trimUnicode(s);
  if (t.length < 2 || t.length > 80) return false;
  if (!/^[\p{L}](?:[\p{L}\s'\-.]{0,78}[\p{L}])?$/u.test(t)) return false;
  const lower = t.toLowerCase();
  if (NAME_BLOCK.has(lower) && !allowBlocklist) return false;
  const words = lower.split(/\s+/).filter(Boolean);
  for (let w = 0; w < words.length; w += 1) {
    if (NAME_BLOCK.has(words[w]) && !allowBlocklist) return false;
  }
  return true;
}

function splitOnFirstSpace(full) {
  const s = trimUnicode(full);
  if (!s) return { first: '', last: '' };
  const idx = s.search(/\s/u);
  if (idx < 0) return { first: s, last: '' };
  const first = trimUnicode(s.slice(0, idx));
  const last = trimUnicode(s.slice(idx + 1));
  return { first, last };
}

function readFlat(container, key) {
  if (!container || typeof container !== 'object') return '';
  return typeof container[key] === 'string' ? container[key].trim() : '';
}

function isCrmIdentityV1Hint(v) {
  return v === 'crm_identity_v1';
}

function hasCrmIdentityV1Hint(entry, key) {
  if (isCrmIdentityV1Hint(key)) return true;
  if (!entry || typeof entry !== 'object') return false;
  const schema = entry.schema && typeof entry.schema === 'object' ? entry.schema : null;
  return (
    isCrmIdentityV1Hint(entry.name) ||
    isCrmIdentityV1Hint(entry.title) ||
    isCrmIdentityV1Hint(typeof entry.schema === 'string' ? entry.schema : '') ||
    isCrmIdentityV1Hint(schema && schema.name) ||
    isCrmIdentityV1Hint(schema && schema.title) ||
    isCrmIdentityV1Hint(schema && schema.id) ||
    isCrmIdentityV1Hint(schema && schema.$id)
  );
}

function readBooleanPolicy(container, key) {
  if (!container || typeof container !== 'object') return false;
  return container[key] === true;
}

function hasHighIdentityConfidence(entry, result) {
  const values = [result?.identity_confidence, result?.confidence, entry?.identity_confidence, entry?.confidence]
    .filter(value => value != null);
  return values.length > 0 && values.every(value => {
    if (typeof value !== 'number' && typeof value !== 'string') return false;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0.85 && n <= 1;
  });
}

function isApprovedIdentitySource(result) {
  const src = readFlat(result, 'identity_source').toLowerCase();
  return src === 'caller_self_reported' || src === 'customer_payload';
}

function isApprovedIdentityConfirmationMethod(result) {
  const method = readFlat(result, 'identity_confirmation_method').toLowerCase();
  return (
    method === 'caller_readback_confirmed' ||
    method === 'caller_corrected_assistant_readback'
  );
}

function hasConfirmedCrmIdentity(result) {
  return (
    readBooleanPolicy(result, 'caller_confirmed_identity') &&
    isApprovedIdentityConfirmationMethod(result) &&
    readFlat(result, 'identity_confidence_reason') !== ''
  );
}

function normalizeNameForComparison(s) {
  return trimUnicode(s).toLowerCase().replace(/\s+/gu, ' ');
}

// Self-contained so the final create/update builders can apply precisely the same guard.
function isPlaceholderIdentity(first, last) {
  if (typeof first !== 'string' || typeof last !== 'string') return true;
  const normalize = v => v.trim().toLowerCase().replace(/\s+/gu, ' ');
  const blocked = new Set([
    '', 'unknown', 'customer', 'null', 'undefined', 'not provided', 'not extracted', 'data not provided',
    'unknown customer', 'test user', 'demo user', 'sample user', 'caller customer', 'customer caller',
  ]);
  const f = normalize(first);
  const l = normalize(last);
  return blocked.has(f) || blocked.has(l) || blocked.has(f + ' ' + l);
}

function hasCompleteWritableName(first, last, allowBlocklist) {
  if (isPlaceholderIdentity(first, last)) return false;
  return isValidNameToken(first, allowBlocklist) && isValidNameToken(last, allowBlocklist);
}

function buildIdentityResult(first, last, nameSource, nameVerified, shouldWrite, sourcePath, reason) {
  return {
    firstName: first || 'Unknown',
    lastName: last || 'Customer',
    nameSource,
    nameVerified,
    shouldWriteNameToHubSpot: shouldWrite,
    identityDebug: { sourcePath, reason },
  };
}

function forEachStructuredOutputEntry(so, visit) {
  if (!so) return;
  if (Array.isArray(so)) {
    for (let i = 0; i < so.length; i += 1) {
      visit(so[i], `[${i}]`, '');
    }
    return;
  }
  if (typeof so === 'object') {
    const keys = Object.keys(so).sort();
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k];
      visit(so[key], `["${key}"]`, key);
    }
  }
}

function collectStructuredOutputHits(scopes, callId) {
  const hits = [];
  for (const { obj, base, bound } of scopes) {
    const artifact = obj?.artifact;
    const so = artifact?.structuredOutputs;
    if (!so) continue;
    forEachStructuredOutputEntry(so, (entry, sub, key) => {
      if (!hasCrmIdentityV1Hint(entry, key)) return;
      // Keep even an empty/malformed exact entry: it must veto writes and customer fallback.
      const flat = entry && !Object.hasOwn(entry, 'result') &&
        (entry.caller_first_name || entry.caller_last_name || entry.caller_full_name);
      const result = flat ? entry : entry?.result;
      const foreign = ![artifact, so, entry, result].every(value => sameCallReferences(value, callId));
      hits.push({ entry, result, path: `${base}.artifact.structuredOutputs${sub}.result`, bound, foreign });
    });
    // A tagged object in place of an entries collection is malformed, not an absent identity.
    if (hasCrmIdentityV1Hint(so)) hits.push({ path: `${base}.artifact.structuredOutputs` });
  }
  return hits;
}

function namesDisagree(values) {
  const present = values.filter(value => value != null && value !== '');
  return present.some(value => typeof value !== 'string') ||
    new Set(present.map(normalizeNameForComparison).filter(Boolean)).size > 1;
}

function readIdentityFieldsFromResult(result, entry) {
  let first = readFlat(result, 'caller_first_name') || readFlat(result, 'firstName');
  let last = readFlat(result, 'caller_last_name') || readFlat(result, 'lastName');
  const full = readFlat(result, 'caller_full_name');
  let hasConflict = false;
  if (full && (first || last)) {
    const sp = splitOnFirstSpace(full);
    if (first && last) {
      hasConflict =
        normalizeNameForComparison(`${first} ${last}`) !== normalizeNameForComparison(full);
    } else if (first) {
      hasConflict = normalizeNameForComparison(first) !== normalizeNameForComparison(sp.first);
    } else {
      hasConflict = normalizeNameForComparison(last) !== normalizeNameForComparison(sp.last);
    }
  }
  if (hasConflict) return { first: '', last: '', hasConflict: true };
  if ((!first || !last) && full) {
    const sp = splitOnFirstSpace(full);
    if (!first && sp.first) first = sp.first;
    if (!last && sp.last) last = sp.last;
    if (!first && full && !sp.last) first = full;
  }
  // Aliases and any duplicated outer fields corroborate, but cannot complete a nested result.
  const disagrees = (chosen, keys) =>
    namesDisagree([chosen, ...keys.flatMap(key => [result[key], entry[key]])]);
  hasConflict = disagrees(first, ['caller_first_name', 'firstName', 'first_name', 'firstname']) ||
    disagrees(last, ['caller_last_name', 'lastName', 'last_name', 'lastname']) ||
    disagrees(first && last && `${first} ${last}`, ['caller_full_name', 'fullName', 'full_name']);
  return { first, last, hasConflict };
}

function resolveIdentity(scopes, callId, customerScopes) {
  // The offline webhook has no independently verified customer-name source.
  // Same-call customer names can contradict structured evidence but cannot grant a write.
  // Vapi can populate customer.name from the inbound SIP From header.
  const sipDisplayName = scopes.some(({ bound, obj }) => bound && (obj.transport?.provider === 'vapi.sip' || obj.customer?.sipUri));
  const customers = sipDisplayName ? [] : customerScopes;
  const customerNames = customers.map(({ obj }) => obj.customer?.name);
  const hits = collectStructuredOutputHits(scopes, callId);
  if (hits.length) {
    let approved;
    let firstCandidate;
    for (const { entry, result, path, bound, foreign } of hits) {
      const reject = reason => buildIdentityResult('', '', 'structured', false, false, path, reason);
      if (foreign) return reject('crm_identity_v1_call_conflict');
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        return reject('crm_identity_v1_not_writable');
      }
      // A map key/schema hint must not relabel an explicitly different output.
      const labels = [entry.name, entry.title, typeof entry.schema === 'string' ? entry.schema : null,
        entry.schema?.name, entry.schema?.title];
      const policy = ['identity_source', 'identity_confirmation_method', 'caller_confirmed_identity', 'should_write_name_to_crm'];
      if (labels.some(label => label != null && label !== 'crm_identity_v1') ||
          policy.some(key => Object.hasOwn(entry, key) && entry[key] !== result[key])) {
        return reject('crm_identity_v1_not_writable');
      }
      const { first, last, hasConflict } = readIdentityFieldsFromResult(result, entry);
      if (hasConflict) return reject('crm_identity_v1_name_conflict');
      if (first && last && isPlaceholderIdentity(first, last)) return reject('crm_identity_v1_placeholder');
      const authorized = readBooleanPolicy(result, 'should_write_name_to_crm') &&
        hasHighIdentityConfidence(entry, result) && isApprovedIdentitySource(result) &&
        hasConfirmedCrmIdentity(result) && hasCompleteWritableName(first, last, true);
      if (!authorized) return reject('crm_identity_v1_not_writable');
      if (firstCandidate && (namesDisagree([first, firstCandidate.first]) || namesDisagree([last, firstCandidate.last]) ||
          result.identity_source !== firstCandidate.result.identity_source ||
          result.identity_confirmation_method !== firstCandidate.result.identity_confirmation_method)) {
        return reject('crm_identity_v1_name_conflict');
      }
      const candidate = { first, last, result, path };
      firstCandidate ??= candidate;
      if (bound) approved ??= candidate;
    }
    if (approved) {
      const trustedNames = customerNames.filter(name => {
        if (typeof name !== 'string') return false;
        const { first, last } = splitOnFirstSpace(name);
        return hasCompleteWritableName(first, last, false);
      });
      if (namesDisagree([`${approved.first} ${approved.last}`, ...trustedNames])) {
        return buildIdentityResult('', '', 'structured', false, false, approved.path, 'customer_payload_name_conflict');
      }
      return buildIdentityResult(approved.first, approved.last, 'structured', true, true, approved.path, 'crm_identity_v1');
    }
    return buildIdentityResult('', '', 'structured', false, false, hits[0].path, 'crm_identity_v1_not_writable');
  }

  return {
    firstName: 'Unknown',
    lastName: 'Customer',
    nameSource: 'unknown',
    nameVerified: false,
    shouldWriteNameToHubSpot: false,
    identityDebug: { sourcePath: '', reason: 'no_verified_identity' },
  };
}

function normalizedCallId(id) {
  if (typeof id !== 'string' || id.length > 128 || id.trim() !== id) return '';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return id.toLowerCase();
  }
  return /^call[-_][a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(id) && !/^call[-_](unknown|null|undefined|none)$/i.test(id) ? id : '';
}

// Artifacts normally inherit their call. An explicit call reference can contradict that lineage.
function sameCallReferences(obj, callId) {
  if (!obj || typeof obj !== 'object') return true;
  return ['callId', 'call_id'].every(key => !Object.hasOwn(obj, key) || normalizedCallId(obj[key]) === callId) &&
    (!obj.call || !Object.hasOwn(obj.call, 'id') || normalizedCallId(obj.call.id) === callId);
}

function stableCallId(message, root) {
  const id = normalizedCallId(message?.call?.id);
  return id && [message, message.call, root, root?.call].every(obj => sameCallReferences(obj, id)) ? id : '';
}

function finalText(scopes, callId, container, field) {
  let chosen = '';
  let comparable = '';
  for (const { obj, bound } of scopes) {
    if (!bound) continue;
    const part = obj[container];
    const value = part?.[field];
    if (value == null || value === '') continue;
    if (!sameCallReferences(part, callId) || typeof value !== 'string') return null;
    const text = value.trim().replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ');
    if (!text) continue;
    if (chosen && text !== comparable) return null;
    if (!chosen) {
      chosen = value;
      comparable = text;
    }
  }
  return chosen;
}

function runCleaningNode($json, env) {
  const envRef = env || (typeof $env !== 'undefined' ? $env : {});
  const defaultCountryDialDigits =
    envRef && envRef.VAPI_DEFAULT_PHONE_COUNTRY ? trimUnicode(String(envRef.VAPI_DEFAULT_PHONE_COUNTRY)) : '';

  try {
    const root = $json?.body || $json;
    const message = root?.message ?? root;

    const rootTypeRaw = root?.type;
    const msgTypeRaw = message?.type;
    const vapiMessageType = typeof msgTypeRaw === 'string' ? msgTypeRaw.toLowerCase() : '';
    const rootTypeLower = typeof rootTypeRaw === 'string' ? rootTypeRaw.toLowerCase() : '';
    const isFinalType = type => type === 'end-of-call-report' || type === 'call.ended';
    const isFinalPayload = (isFinalType(vapiMessageType) || (msgTypeRaw == null && rootTypeLower === 'call.ended')) &&
      (rootTypeRaw == null || isFinalType(rootTypeLower));
    const callId = stableCallId(message, root);

    const makeEarly = (extra) => ({
      json: {
        skipped: true,
        skipReason: 'incomplete_or_intermediate_payload',
        vapiMessageType,
        rootType: String(rootTypeRaw ?? ''),
        hubspotProceed: false,
        normalizedPhone: FALLBACK,
        phoneIsValidE164: false,
        emailIsValid: false,
        CallSummary: FALLBACK,
        FullTranscript: FALLBACK,
        formattedPhone: FALLBACK,
        summary: FALLBACK,
        transcript: FALLBACK,
        startedAt: new Date().toISOString(),
        duration: 0,
        contactName: '',
        email: '',
        callId,
        firstName: 'Unknown',
        lastName: 'Customer',
        nameSource: 'unknown',
        nameVerified: false,
        shouldWriteNameToHubSpot: false,
        identityDebug: { sourcePath: '', reason: 'not_final_payload' },
        ...extra,
      },
    });

    if (!isFinalPayload) {
      return [makeEarly({})];
    }

    if (!callId) {
      return [makeEarly({
        skipReason: 'missing_or_invalid_call_id',
        identityDebug: { sourcePath: '', reason: 'missing_or_invalid_call_id' },
      })];
    }

    const base = root === message ? 'root' : 'message';
    const scopes = [
      { obj: message.call, base: base + '.call', bound: true },
      { obj: message, base, bound: true },
    ];
    if (root !== message) {
      if (root.call) scopes.push({ obj: root.call, base: 'root.call', bound: normalizedCallId(root.call.id) === callId });
      scopes.push({ obj: root, base: 'root', bound: false });
    }
    const customerScopes = scopes.filter(({ bound, obj }) => bound && sameCallReferences(obj.customer, callId));
    const customers = customerScopes.map(({ obj }) => obj.customer);
    const phones = customers.flatMap(customer => [customer?.number, customer?.phone]);
    const emails = customers.map(customer => customer?.email);
    const supplied = value => value != null && value !== '';
    const normalizePhone = value => normalizeToE164(value, defaultCountryDialDigits);
    const normalizeEmail = value => typeof value === 'string' ? value.trim() : '';
    const phoneKeys = phones.filter(supplied).map(normalizePhone);
    const emailKeys = emails.filter(supplied).map(v => normalizeEmail(v).toLowerCase());
    if (new Set(phoneKeys).size > 1 || new Set(emailKeys).size > 1) {
      return [makeEarly({
        skipReason: 'conflicting_customer_identifiers',
        identityDebug: { sourcePath: '', reason: 'conflicting_customer_identifiers' },
      })];
    }
    const checksEnabled = customers.every(c => !c || !Object.hasOwn(c, 'numberE164CheckEnabled') || c.numberE164CheckEnabled === true);
    const normalizedPhone = (checksEnabled && phoneKeys[0]) || FALLBACK;
    const phoneIsValidE164 = isValidE164Display(normalizedPhone);
    const email = normalizeEmail(emails.find(supplied));
    const emailIsValid = isValidEmail(email);

    const rawSummary = finalText(scopes, callId, 'analysis', 'summary');
    const rawTranscript = finalText(scopes, callId, 'artifact', 'transcript');
    if (rawSummary === null || rawTranscript === null) {
      return [makeEarly({ skipReason: 'conflicting_or_invalid_final_content' })];
    }
    const CallSummary = typeof rawSummary === 'string' && trimAscii(rawSummary) ? rawSummary : FALLBACK;
    const FullTranscript = typeof rawTranscript === 'string' && trimAscii(rawTranscript) ? rawTranscript : FALLBACK;

    const startedAt = new Date(
      message?.call?.startedAt || message?.startedAt || Date.now(),
    ).toISOString();

    const isPlaceholder = (s) => !s || s === FALLBACK || trimAscii(s) === '';
    const summaryLen = isPlaceholder(CallSummary) ? 0 : trimAscii(CallSummary).length;
    const transcriptLen = isPlaceholder(FullTranscript) ? 0 : trimAscii(FullTranscript).length;
    const hasSubstantialSummary = summaryLen >= 25;
    const hasSubstantialTranscript = transcriptLen >= 80;

    const hubspotProceed =
      isFinalPayload && Boolean(callId) &&
      hasSubstantialSummary &&
      hasSubstantialTranscript &&
      (phoneIsValidE164 || emailIsValid);

    const idn = resolveIdentity(scopes, callId, customerScopes);
    const contactName = trimUnicode(`${idn.firstName} ${idn.lastName}`.trim()) || '';

    return [
      {
        json: {
          normalizedPhone,
          phoneIsValidE164,
          emailIsValid,
          CallSummary,
          FullTranscript,
          formattedPhone: normalizedPhone,
          summary: CallSummary,
          transcript: FullTranscript,
          startedAt,
          duration: Number(message?.call?.durationSeconds || message?.duration || 0),
          contactName,
          email,
          callId,
          redisLockKey: hubspotProceed ? 'vapi_crm_lock:' + callId : null,
          firstName: idn.firstName,
          lastName: idn.lastName,
          nameSource: idn.nameSource,
          nameVerified: idn.nameVerified,
          shouldWriteNameToHubSpot: idn.shouldWriteNameToHubSpot,
          identityDebug: idn.identityDebug,
          vapiMessageType,
          hubspotProceed,
          skipped: false,
        },
      },
    ];
  } catch (error) {
    return [
      {
        json: {
          normalizedPhone: FALLBACK,
          phoneIsValidE164: false,
          emailIsValid: false,
          CallSummary: FALLBACK,
          FullTranscript: FALLBACK,
          formattedPhone: FALLBACK,
          summary: FALLBACK,
          transcript: FALLBACK,
          startedAt: new Date().toISOString(),
          duration: 0,
          contactName: '',
          email: '',
          callId: '',
          firstName: 'Unknown',
          lastName: 'Customer',
          nameSource: 'unknown',
          nameVerified: false,
          shouldWriteNameToHubSpot: false,
          identityDebug: { sourcePath: '', reason: 'processing_error' },
          vapiMessageType: '',
          hubspotProceed: false,
          skipped: true,
          skipReason: 'processing_error',
          error: error.message,
        },
      },
    ];
  }
}

module.exports = { runCleaningNode, FALLBACK, nationalPhoneDigits, normalizeToE164, isValidE164Display, isValidEmail, isPlaceholderIdentity };
