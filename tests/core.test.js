'use strict';

// Execute the checked-in Code nodes and Switch/HTTP expressions with synthetic items.
// HTTP, Redis and credential loaders are never invoked.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  buildHubSpotSearchFilterBody, gateHubSpotUpsertKey, successfulHubSpotResponse, readHubSpotContactId,
  matchingContactKeys, acknowledgedContactId, routeHubSpotContactSearch,
  hasCompleteWritableName, buildHubSpotUpdateProperties, buildHubSpotCreateProperties,
} = require('../lib/hubspot_safe_upsert_builders');
const { nationalPhoneDigits, normalizeToE164, isValidE164Display, isValidEmail, isPlaceholderIdentity } = require('../lib/n8n_node2_js_cleaning');
const workflow = require('../workflows/qualified-callback.json');
const phone = '+14155550127';
const email = 'intake@example.test';
const summary = 'Caller requested a callback about the website inquiry.';
const transcript = 'Assistant: We discussed the requested website project and the next steps.\nUser: Please call me back.';

function event(outputs, customer = { number: phone }) {
  return { body: { message: {
    type: 'end-of-call-report',
    id: 'msg-fixture',
    call: { id: 'call-fixture', customer },
    analysis: { summary },
    artifact: { transcript, structuredOutputs: outputs },
  } } };
}

function identity(overrides) {
  return { name: 'crm_identity_v1', result: {
    caller_first_name: 'Avery', caller_last_name: 'Lane', caller_full_name: 'Avery Lane',
    identity_confidence: 0.97, identity_source: 'caller_self_reported',
    caller_confirmed_identity: true, should_write_name_to_crm: true,
    identity_confirmation_method: 'caller_readback_confirmed',
    identity_confidence_reason: 'Caller confirmed the exact readback.',
    ...overrides,
  } };
}

const other = identity({ caller_first_name: 'Mina', caller_full_name: 'Mina Lane' });
const contact = { id: '101', properties: { phone, hs_object_id: '101' } };

function mockExactSearch(contacts) {
  return ({ filterGroups, limit }) => {
    const matches = contacts.filter(({ properties }) => filterGroups.some(({ filters }) =>
      filters.every(({ propertyName, operator, value }) => operator === 'EQ' && properties[propertyName] === value)));
    return { total: matches.length, results: matches.slice(0, limit) };
  };
}

function graph(workflow) {
const nodes = new Map(workflow.nodes.map(n => [n.id, n]));
function run(id, json, history = {}) {
  const fn = new Function('$json', '$input', '$node', '$env', nodes.get(id).parameters.jsCode);
  return fn(json, { item: { json } }, history, {})[0].json;
}
function expression(id, field, json) {
  const source = nodes.get(id).parameters[field];
  assert.ok(source.startsWith('={{') && source.endsWith('}}'));
  return new Function('$json', 'return (' + source.slice(3, -2) + ')')(json);
}
function target(id, json) {
  const index = expression(id, 'output', json);
  return workflow.connections[nodes.get(id).name].main[index].map(edge => edge.node);
}
function lookup(input, response) {
  const cleaned = run('2', input);
  const key = run('34', cleaned);
  const history = {
    'JS Cleaning & Regex': { json: cleaned },
    'Gate HubSpot Upsert Key': { json: key },
  };
  const searchResult = typeof response === 'function' ? response(expression('3', 'jsonBody', key)) : response;
  const decision = run('22', searchResult, history);
  return { cleaned, key, history, decision, next: target('11', decision) };
}
return { nodes, run, expression, target, lookup };
}

const { nodes, run, expression, target, lookup } = graph(workflow);
const check = test;
check('canonical contact helpers match embedded code', () => {
  const responseHelpers = [nationalPhoneDigits, isValidE164Display, normalizeToE164, successfulHubSpotResponse,
    readHubSpotContactId, matchingContactKeys];
  for (const [id, functions] of [
    ['34', [nationalPhoneDigits, isValidE164Display, isValidEmail, buildHubSpotSearchFilterBody, gateHubSpotUpsertKey]],
    ['22', [...responseHelpers, isValidEmail, routeHubSpotContactSearch]],
    ['14', [...responseHelpers, acknowledgedContactId]], ['15', [...responseHelpers, acknowledgedContactId]],
    ['36', [isPlaceholderIdentity, hasCompleteWritableName, buildHubSpotUpdateProperties]],
    ['37', [isPlaceholderIdentity, hasCompleteWritableName, buildHubSpotCreateProperties]],
  ]) {
    for (const fn of functions) assert.ok(nodes.get(id).parameters.jsCode.includes(fn.toString()), fn.name);
  }
});
const writable = [identity()];
for (const [label, outputs, expected] of [
  ['confirmed readback', writable, true],
  ['corrected readback', [identity({ identity_confirmation_method: 'caller_corrected_assistant_readback' })], true],
  ['compatible duplicates', [identity(), identity({ firstName: ' avery ', caller_full_name: 'AVERY   LANE' })], true],
  ['conflicting candidates', [identity(), other], false],
  ['conflicting candidates reversed', [other, identity()], false],
  ['denied duplicate', [identity(), identity({ should_write_name_to_crm: false })], false],
  ['malformed exact duplicate', [identity(), { name: 'crm_identity_v1', result: null }], false],
  ['contradictory wrapper permission', [{ ...identity(), should_write_name_to_crm: false }], false],
  ['generic named entry under exact key', { crm_identity_v1: { ...identity(), name: 'other_identity' } }, false],
  ['outer low confidence', [{ ...identity(), confidence: 0.5 }], false],
  ['invalid confidence type', [identity({ identity_confidence: true })], false],
  ['invalid confidence range', [identity({ identity_confidence: 2 })], false],
  ['first name alias', [identity({ firstName: 'Mina' })], false],
  ['last name alias', [identity({ lastName: 'West' })], false],
  ['full name alias', [identity({ fullName: 'Avery West' })], false],
  ['outer name representation', [{ ...identity(), caller_full_name: 'Mina West' }], false],
  ['full name vs components', [identity({ caller_full_name: 'Avery West' })], false],
  ['Test User', [identity({ caller_first_name: 'Test', caller_last_name: 'User', caller_full_name: 'Test User' })], false],
  ['missing-data sentinel', [identity({ caller_first_name: 'Data', caller_last_name: 'not provided', caller_full_name: 'Data not provided' })], false],
  ['placeholder as a component', [identity({ caller_last_name: 'Unknown Customer', caller_full_name: 'Avery Unknown Customer' })], false],
  ['low confidence', [identity({ identity_confidence: 0.84 })], false],
  ['missing verification', [identity({ caller_confirmed_identity: undefined })], false],
  ['partial', [identity({ caller_last_name: null, caller_full_name: null })], false],
  ['spelling only', [identity({ identity_confirmation_method: 'caller_spelled' })], false],
  ['assistant only', [identity({ identity_confirmation_method: 'assistant_readback_confirmed' })], false],
  ['no identity', undefined, false],
  ['generic output', [{ ...identity(), name: 'other_identity' }], false],
]) {
  check('identity / ' + label, () => {
    const cleaned = run('2', event(outputs));
    assert.equal(cleaned.hubspotProceed, true);
    assert.equal(cleaned.nameVerified, expected);
    assert.equal(cleaned.shouldWriteNameToHubSpot, expected);
    for (const [id, body] of [['36', 'hubspotPatchBody'], ['37', 'hubspotCreateBody']]) {
      const props = run(id, {}, { 'JS Cleaning & Regex': { json: cleaned } })[body].properties;
      assert.equal(props.phone, phone);
      assert.equal(Object.hasOwn(props, 'firstname'), expected);
      assert.equal(Object.hasOwn(props, 'lastname'), expected);
      if (expected) assert.deepEqual([props.firstname, props.lastname], ['Avery', 'Lane']);
    }
  });
}
for (const location of ['message.call', 'root.call', 'root']) {
  check('identity / conflicting artifact at ' + location, () => {
    const input = event(writable, { number: phone, name: 'Trusted Example' });
    const root = input.body;
    root.call = { id: root.message.call.id };
    const container = { 'message.call': root.message.call, 'root.call': root.call, root }[location];
    container.artifact = { structuredOutputs: { second: other } };
    assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
  });
}
check('identity / malformed exact map entry blocks customer fallback', () => {
  const input = event({ crm_identity_v1: null }, { number: phone, name: 'Trusted Example' });
  assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
});
check('identity / an envelope-only artifact cannot authorize a new source', () => {
  const input = event();
  input.body.artifact = { structuredOutputs: writable };
  assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
});
check('identity / unverified customer names cannot grant CRM name writes', () => {
  const input = event(undefined, { number: phone, name: 'Avery Lane' });
  assert.equal(run('2', input).nameSource, 'unknown');
  assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
  input.body.message.customer = { name: 'Different Person' };
  assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
});
check('identity / distinct complete canonical customer and structured names', () => {
  const input = event(writable, { number: phone, name: 'Different Person' });
  assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
});
check('identity / malformed single exact entry cannot enable a weaker fallback', () => {
  const input = event({ name: 'crm_identity_v1', result: null }, { number: phone, name: 'Different Person' });
  assert.equal(run('2', input).shouldWriteNameToHubSpot, false);
});

for (const [label, response] of [
  ['two rows', { total: 2, results: [contact, { ...contact, id: '102' }] }],
  ['truncated two matches', { total: 2, results: [contact] }],
  ['inconsistent zero', { total: 0, results: [contact] }],
  ['inconsistent one', { total: 1, results: [] }],
  ['missing results', { total: 0 }], ['missing total', { results: [] }],
  ['null', null], ['non-object body', { body: 'error' }], ['API error', { status: 'error', total: 0, results: [] }],
  ['coerced total', { total: '0', results: [] }], ['malformed results', { total: 0, results: {} }],
  ['next page', { total: 1, results: [contact], paging: { next: { after: '101' } } }],
  ['body error', { statusCode: 503, body: { total: 0, results: [] } }],
  ['nested error status', { body: { statusCode: 500, total: 0, results: [] } }],
  ['conflicting envelopes', { total: 0, results: [], body: { total: 1, results: [contact] } }],
  ['missing contact id', { total: 1, results: [{ properties: { phone } }] }],
  ['unsafe numeric id', { total: 1, results: [{ ...contact, id: 9007199254740992 }] }],
  ['mismatched object id', { total: 1, results: [{ ...contact, id: '102' }] }],
  ['missing search property', { total: 1, results: [{ id: '101', properties: {} }] }],
  ['mismatched phone', { total: 1, results: [{ id: '101', properties: { phone: '+14155550128' } }] }],
  ['archived', { total: 1, results: [{ ...contact, archived: true }] }],
]) {
  check('search / ' + label, () => {
    const { decision, next } = lookup(event(), response);
    assert.equal(decision.contactExistsRoute, 'skip');
    assert.equal(decision.hsContactId, null);
    assert.deepEqual(next, ['Build Langfuse Trace']);
  });
}
check('search / unknown route cannot reach a write', () => {
  assert.deepEqual(target('11', {}), ['Build Langfuse Trace']);
});
check('search contract / Scenario B exact match updates and associates a note', () => {
  const { key, history, decision, next } = lookup(event(), mockExactSearch([contact]));
  assert.deepEqual(expression('3', 'jsonBody', key), {
    filterGroups: [{ filters: [{ propertyName: 'phone', operator: 'EQ', value: phone }] }],
    properties: ['phone', 'email', 'hs_object_id'],
    limit: 2,
  });
  assert.equal(decision.contactExistsRoute, 'update');
  assert.equal(decision.hsContactId, contact.id);
  assert.deepEqual(next, ['Prepare HubSpot Update Patch']);
  const prepared = run('36', decision, history);
  assert.deepEqual(expression('12', 'jsonBody', prepared), { properties: { phone } });
  const row = run('14', contact, {
    ...history,
    'Gate Contact From Search': { json: decision },
  });
  assert.deepEqual(workflow.connections[nodes.get('14').name].main[0].map(edge => edge.node), ['HubSpot Create Note']);
  const note = expression('6', 'jsonBody', row);
  assert.deepEqual(note.associations, [{
    to: { id: contact.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }],
  }]);
});
check('search contract / Node 3 retains the plus and multi-digit country code with verified email', () => {
  const internationalPhone = '+442079460018';
  const { key } = lookup(event(undefined, { number: internationalPhone, email }), mockExactSearch([]));
  assert.equal(key.hubspotSearchValue, internationalPhone);
  assert.deepEqual(expression('3', 'jsonBody', key).filterGroups, [
    { filters: [{ propertyName: 'phone', operator: 'EQ', value: internationalPhone }] },
    { filters: [{ propertyName: 'email', operator: 'EQ', value: email }] },
  ]);
});
for (const [label, customer, contacts, expectedCount, reason] of [
  ['no matches', { number: phone }, [], 0, 'phone_creation_uniqueness_unverified'],
  ['same national digits with a different country code', { number: phone },
    [{ id: '102', properties: { phone: '+44' + phone.slice(2) } }], 0, 'phone_creation_uniqueness_unverified'],
  ['two genuine full-phone matches even with one matching email', { number: phone, email },
    [{ ...contact, properties: { ...contact.properties, email } }, { id: '102', properties: { phone, hs_object_id: '102' } }],
    2, 'ambiguous_or_invalid_contact_search'],
  ['phone and email match different contacts', { number: phone, email },
    [contact, { id: '102', properties: { email } }], 2, 'ambiguous_or_invalid_contact_search'],
]) {
  check('search contract / skip ' + label, () => {
    const { decision, next } = lookup(event(undefined, customer), request => {
      const response = mockExactSearch(contacts)(request);
      assert.equal(response.total, expectedCount);
      assert.equal(response.results.length, expectedCount);
      return response;
    });
    assert.equal(decision.contactExistsRoute, 'skip');
    assert.equal(decision.hsContactId, null);
    assert.equal(decision.skipReason, reason);
    assert.deepEqual(next, ['Build Langfuse Trace']);
  });
}
check('search contract / invalid values cannot become phone search keys', () => {
  for (const normalizedPhone of ['4155550127', '+1+4155550127', '+9994155550127', '+1 (415) 555-0127 ext 7']) {
    const invalidBody = buildHubSpotSearchFilterBody('phone', normalizedPhone);
    assert.equal(invalidBody.filterGroups[0].filters[0].value, '');
    const input = { hubspotProceed: true, phoneIsValidE164: true, normalizedPhone };
    const skipped = run('34', input);
    assert.equal(skipped.hubspotSearchBody, undefined);
    assert.deepEqual(target('35', skipped), ['Build Langfuse Trace']);
    const fallback = run('34', { ...input, emailIsValid: true, email });
    assert.deepEqual(expression('3', 'jsonBody', fallback).filterGroups, [
      { filters: [{ propertyName: 'email', operator: 'EQ', value: email }] },
    ]);
  }
});
for (const [property, customer, value] of [['phone', { number: phone }, phone], ['email', { email }, email]]) {
  for (const exists of [false, true]) {
    check('search / ' + property + (exists ? ' unique update and note' : ' zero matches'), () => {
      const properties = { [property]: property === 'email' ? value.toUpperCase() : value };
      const response = { total: Number(exists), results: exists ? [{ id: '101', properties }] : [] };
      const { cleaned, key, history, decision, next } = lookup(event(undefined, customer), { statusCode: 200, body: response });
      assert.deepEqual(target('23', cleaned), ['Redis Lock SET NX']);
      assert.deepEqual(target('35', key), ['HubSpot Search Contact']);
      const request = expression('3', 'jsonBody', key);
      assert.deepEqual(request, buildHubSpotSearchFilterBody(property, value));
      assert.ok(request.limit >= 2 && request.properties.includes(property));
      if (!exists && property === 'phone') {
        assert.deepEqual(next, ['Build Langfuse Trace']);
        assert.equal(decision.hsContactId, null);
        assert.equal(decision.skipReason, 'phone_creation_uniqueness_unverified');
        return;
      }
      assert.deepEqual(next, [exists ? 'Prepare HubSpot Update Patch' : 'Prepare HubSpot Create Body']);
      assert.equal(decision.hsContactId, exists ? '101' : null);
      const prepared = run(exists ? '36' : '37', decision, history);
      const body = expression(exists ? '12' : '13', 'jsonBody', prepared);
      assert.equal(body.properties[property], value);
      assert.ok(!Object.hasOwn(body.properties, 'firstname') && !Object.hasOwn(body.properties, 'lastname'));
      history['Gate Contact From Search'] = { json: decision };
      const row = run(exists ? '14' : '15', { id: '101' }, history);
      assert.deepEqual(workflow.connections[nodes.get(exists ? '14' : '15').name].main[0].map(edge => edge.node), ['HubSpot Create Note']);
      const note = expression('6', 'jsonBody', row);
      assert.equal(note.associations.length, 1);
      assert.equal(note.associations[0].to.id, '101');
      assert.equal(note.associations[0].types[0].associationTypeId, 202);
      assert.ok(note.properties.hs_note_body.includes(summary));
    });
  }
}
check('search / both identifiers cannot hide a collision', () => {
  const { key, decision } = lookup(event(undefined, { number: phone, email }), {
    total: 1, results: [{ id: '101', properties: { phone, email: 'different@example.test' } }],
  });
  const request = expression('3', 'jsonBody', key);
  assert.deepEqual(request.filterGroups.map(g => g.filters.map(f => [f.propertyName, f.value])), [
    [['phone', phone]], [['email', email]],
  ]);
  assert.equal(decision.contactExistsRoute, 'skip');
});
check('search / stored primary or secondary key can identify the same unique contact', () => {
  for (const props of [{ phone }, { email }, { phone, email }]) {
    const { decision } = lookup(event(undefined, { number: phone, email }), {
      total: 1, results: [{ id: '101', properties: props }],
    });
    assert.equal(decision.hsContactId, '101');
  }
});
check('search / zero matches require an eligible request with a verified key', () => {
  for (const input of [event(undefined, {}), event()]) {
    if (input.body.message.call.customer.number) delete input.body.message.call.id;
    const { decision } = lookup(input, { total: 0, results: [] });
    assert.equal(decision.contactExistsRoute, 'skip');
  }
});
check('search / conflicting customer keys skip before Redis', () => {
  for (const conflicting of [{ number: '+14155550128' }, { email: 'different@example.test' }]) {
    const input = event(undefined, { number: phone, email });
    input.body.message.customer = conflicting;
    assert.deepEqual(target('23', run('2', input)), ['CRM Skip Ineligible']);
  }
});
check('search / mismatched PATCH response cannot associate a note', () => {
  const { history, decision } = lookup(event(), { total: 1, results: [contact] });
  history['Gate Contact From Search'] = { json: decision };
  history['HubSpot Mock Boundary'] = { json: {} };
  assert.throws(() => run('14', { id: '999' }, history), /contact/i);
  assert.throws(() => run('14', { hsContactId: '101' }, history), /contact/i);
  for (const malformed of [{ id: 0 }, { id: ['101'] }, { id: '101', properties: { hs_object_id: '999' } }]) {
    assert.throws(() => run('15', malformed, history), /contact/i);
  }
});
for (const customer of [{ number: 'ref 14155550127' }, { number: '+1+4155550127' }, { email: 'a b@example.test' }, { email: 'a@b..test' }]) {
  check('search / invalid identifier ' + Object.values(customer)[0], () => {
    const cleaned = run('2', event(undefined, customer));
    assert.deepEqual(target('23', cleaned), ['CRM Skip Ineligible']);
  });
}

for (const bad of [undefined, '', 'unknown', 'null', 'bad:id', ' call-fixture ', {}, ['call-fixture']]) {
  check('lock / invalid or message-only ' + JSON.stringify(bad), () => {
    const input = event(writable);
    input.body.message.call.id = bad;
    const cleaned = run('2', input);
    assert.equal(cleaned.callId, '');
    assert.ok(expression('30', 'key', cleaned) == null);
    assert.deepEqual(target('23', cleaned), ['CRM Skip Ineligible']);
    assert.equal(run('32', cleaned).skipReason, 'missing_or_invalid_call_id');
  });
}
check('lock / conflicting call ids', () => {
  const input = event();
  input.body.call = { id: 'call-other' };
  assert.deepEqual(target('23', run('2', input)), ['CRM Skip Ineligible']);
});
check('lock / both final shapes, replay, and independent calls', () => {
  const a = event();
  const b = event();
  b.body.type = 'call.ended';
  b.body.message.type = 'call.ended';
  b.body.message.id = 'msg-retry';
  b.body.call = { id: a.body.message.call.id };
  const c = event();
  c.body.message.call.id = 'call-distinct';
  const seen = new Set();
  const lock = nodes.get('30').parameters;
  assert.equal(lock.setMode, 'nx');
  assert.equal(lock.expire, true);
  assert.equal(lock.ttl, 604800);
  for (const [payload, fresh] of [[a, true], [b, false], [c, true]]) {
    const row = run('2', payload);
    assert.deepEqual(target('23', row), ['Redis Lock SET NX']);
    const key = expression('30', 'key', row);
    assert.equal(key, 'vapi_crm_lock:' + (payload.body.call || payload.body.message.call).id);
    assert.equal(!seen.has(key), fresh);
    assert.deepEqual(target('31', { redis_result: { success: !seen.has(key) } }), [fresh ? 'HubSpot Mock Boundary' : 'CRM Skip Lock Miss']);
    seen.add(key);
  }
  assert.equal(seen.size, 2);
  assert.doesNotMatch(lock.key, /unknown|originalPayload/);
});
check('lock / intermediate event', () => {
  const input = event();
  input.body.message.type = 'status-update';
  assert.deepEqual(target('23', run('2', input)), ['CRM Skip Ineligible']);
  input.body.type = 'call.ended';
  assert.deepEqual(target('23', run('2', input)), ['CRM Skip Ineligible']);
});
check('lock / malformed final type and non-text final content', () => {
  for (const corrupt of [
    m => { m.type = ['end-of-call-report']; },
    m => { m.analysis.summary = [summary]; },
    m => { m.artifact.transcript = [transcript]; },
  ]) {
    const input = event();
    corrupt(input.body.message);
    assert.deepEqual(target('23', run('2', input)), ['CRM Skip Ineligible']);
  }
});
check('lock / supported bare and wrapped call.ended envelopes agree on UUID', () => {
  const bare = event().body.message;
  bare.type = 'call.ended';
  bare.call.id = '01234567-89AB-4CDE-8F01-23456789ABCD';
  const wrapped = event();
  wrapped.body.type = 'call.ended';
  delete wrapped.body.message.type;
  wrapped.body.call = { id: bare.call.id.toLowerCase() };
  wrapped.body.message.call.id = bare.call.id;
  for (const input of [bare, wrapped]) {
    const row = run('2', input);
    assert.equal(row.hubspotProceed, true);
    assert.equal(expression('30', 'key', row), 'vapi_crm_lock:' + bare.call.id.toLowerCase());
  }
});
