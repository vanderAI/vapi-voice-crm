'use strict';

// Run the repository's Code nodes and switch expressions on synthetic items only.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const workflow = require('../workflows/qualified-callback.json');
const phone = '+14155550127';
const email = 'case@example.test';
const callback = 'Please just call me back about the project instead.';
const summary = 'The caller requested a callback about the website inquiry.';
const transcript = 'Assistant: How may I assist with the website inquiry and your requested follow-up today?\nUser: ' + callback;
const emptySearch = { total: 0, results: [] };
const searchRow = properties => ({ total: 1, results: [{ id: '401', properties }] });
function finalEvent(customer = { number: phone }, id = 'call-case-a') {
  return { message: { type: 'end-of-call-report', call: { id, customer }, analysis: { summary }, artifact: { transcript } } };
}
function identity(first = 'Avery', changes = {}) {
  return { name: 'crm_identity_v1', result: {
    caller_first_name: first, caller_last_name: 'Lane', caller_full_name: first + ' Lane',
    caller_confirmed_identity: true, identity_source: 'caller_self_reported',
    should_write_name_to_crm: true, identity_confidence: 0.96,
    identity_confirmation_method: 'caller_readback_confirmed', identity_confidence_reason: 'Caller confirmed the readback.',
    ...changes,
  } };
}
const nodes = new Map(workflow.nodes.map(n => [n.id, n]));
function run(id, json, history = {}, env = {}) {
  const fn = new Function('$json', '$input', '$node', '$env', nodes.get(id).parameters.jsCode);
  return fn(json, { item: { json } }, history, env)[0].json;
}
function next(id, json) {
  const node = nodes.get(id);
  const index = new Function('$json', 'return (' + node.parameters.output.slice(3, -2) + ')')(json);
  return workflow.connections[node.name].main[index].map(edge => edge.node);
}
const clean = input => run('2', { body: input });
const check = (group, name, fn) => test([group, name].join(' / '), fn);
const matrix = (name, fn) => check('follow-up regression', name, fn);
const extra = (name, fn) => check('coverage', name, fn);
function lookup(input, response) {
  const row = clean(input);
  const key = run('34', row);
  const history = { 'JS Cleaning & Regex': { json: row }, 'Gate HubSpot Upsert Key': { json: key } };
  const decision = run('22', response, history);
  history['Gate Contact From Search'] = { json: decision };
  return { key, decision, history, route: decision.contactExistsRoute };
}
function noNames(input) {
  const { history, decision, route } = lookup(input, searchRow({ phone }));
  const row = history['JS Cleaning & Regex'].json;
  assert.equal(row.hubspotProceed, true);
  assert.equal(row.shouldWriteNameToHubSpot, false);
  assert.equal(route, 'update');
  for (const [id, field] of [['36', 'hubspotPatchBody'], ['37', 'hubspotCreateBody']]) {
    const props = run(id, decision, history)[field].properties;
    assert.equal(props.phone, phone);
    assert.ok(!Object.hasOwn(props, 'firstname') && !Object.hasOwn(props, 'lastname'));
  }
}
function noCrm(input) {
  const row = clean(input);
  assert.deepEqual(next('23', row), ['CRM Skip Ineligible']);
  assert.ok(row.redisLockKey == null);
}
const create = (response, customer = { email }) => run('15', response, lookup(finalEvent(customer), emptySearch).history);
const update = response => run('14', response, lookup(finalEvent(), searchRow({ phone })).history);

matrix('01 nested current-call artifact grants corrected readback', () => {
  const input = finalEvent();
  input.message.call.artifact = { structuredOutputs: { example: identity('Avery', {
    identity_confirmation_method: 'caller_corrected_assistant_readback',
  }) } };
  const row = clean(input);
  assert.equal(row.shouldWriteNameToHubSpot, true);
  assert.deepEqual([row.firstName, row.lastName], ['Avery', 'Lane']);
});
matrix('02 detached id-less call cannot donate a structured name', () => {
  const input = finalEvent();
  input.call = { artifact: { structuredOutputs: [identity()] } };
  noNames(input);
});
matrix('03 detached id-less customer cannot donate a canonical name', () => {
  const input = finalEvent();
  input.call = { customer: { name: 'Avery Lane' } };
  noNames(input);
});
matrix('04 conflicting identified calls stop before the lock', () => {
  const input = finalEvent();
  input.call = { id: 'call-case-b', artifact: { structuredOutputs: [identity()] } };
  noCrm(input);
});
matrix('05 detached container cannot lend a call ID to a message', () => {
  const input = finalEvent();
  delete input.message.call.id;
  input.call = { id: 'call-case-b' };
  noCrm(input);
});
matrix('12 explicitly failed contact writes cannot associate', () => {
  for (const finish of [create, update]) {
    for (const failure of [{ status: 'error' }, { errors: [{ message: 'mock failure' }] }]) {
      assert.throws(() => finish({ id: '401', ...failure }), /contact/i);
    }
  }
});
matrix('13 a conflicting returned create key cannot associate', () => {
  assert.throws(() => create({ id: '401', properties: { email: 'other@example.test' } }), /contact/i);
  assert.throws(() => create({ id: '401', properties: { phone: '+14155550128' } }, { number: phone }), /contact/i);
});
matrix('14 formatting is equivalent without weakening the international key', () => {
  const found = lookup(finalEvent({ number: '+1 (415) 555-0127' }), searchRow({ phone: '+1 (415) 555-0127' }));
  assert.equal(found.key.normalizedPhone, phone);
  assert.equal(found.key.hubspotSearchBody.filterGroups[0].filters[0].value, phone);
  assert.equal(found.decision.hsContactId, '401');
  assert.equal(lookup(finalEvent(), searchRow({ phone: '+44 ' + phone.slice(2) })).route, 'skip');
});
matrix('15 two calls with the same phone and a lagging search cannot create duplicates', () => {
  const a = lookup(finalEvent({ number: phone }, 'call-case-a'), emptySearch);
  const b = lookup(finalEvent({ number: phone }, 'call-case-b'), emptySearch);
  assert.notEqual(a.key.redisLockKey, b.key.redisLockKey);
  for (const candidate of [a, b]) assert.deepEqual(next('11', candidate.decision), ['Build Langfuse Trace']);
});
matrix('16 bare call.ended uses call.analysis and call.artifact', () => {
  const call = finalEvent().message.call;
  call.analysis = { summary };
  call.artifact = { transcript, structuredOutputs: [identity()] };
  const row = clean({ type: 'call.ended', call });
  assert.equal(row.hubspotProceed, true);
  assert.deepEqual([row.CallSummary, row.FullTranscript, row.callId], [summary, transcript, call.id]);
  assert.equal(row.shouldWriteNameToHubSpot, true);
});
matrix('17 digits without a country prefix marker supply no verified phone', () => {
  for (const number of ['14155550127', '4155550127']) noCrm(finalEvent({ number }));
});

extra('same-ID aliases can corroborate but conflicting entries veto customer fallback', () => {
  const input = finalEvent({ number: phone, name: 'Avery Lane' });
  input.message.artifact.structuredOutputs = [identity()];
  input.call = { id: input.message.call.id, artifact: { structuredOutputs: [identity()] } };
  assert.equal(clean(input).shouldWriteNameToHubSpot, true);
  input.call.artifact.structuredOutputs = [identity('Mina')];
  noNames(input);
});
extra('an explicit foreign identity lineage cannot authorize or fall back', () => {
  for (const place of ['artifact', 'collection', 'entry', 'result']) {
    const input = finalEvent({ number: phone, name: 'Avery Lane' });
    const entry = identity();
    const artifact = { structuredOutputs: { output: entry } };
    ({ artifact, collection: artifact.structuredOutputs, entry, result: entry.result })[place].callId = 'call-case-b';
    input.message.call.artifact = artifact;
    noNames(input);
  }
});
extra('secondary content cannot complete a different or id-less call', () => {
  for (const id of [undefined, 'call-case-b']) {
    const input = finalEvent();
    delete input.message.analysis;
    input.call = { id, analysis: { summary } };
    noCrm(input);
  }
});
extra('same-call content fallback, conflicts and required fields', () => {
  const input = finalEvent();
  input.message.call.analysis = input.message.analysis;
  delete input.message.analysis;
  assert.equal(clean(input).hubspotProceed, true);
  for (const field of ['summary', 'transcript']) {
    const bad = finalEvent();
    bad.message.call[field === 'summary' ? 'analysis' : 'artifact'] = { [field]: 'Contradictory same-call copy.' };
    noCrm(bad);
    const missing = finalEvent();
    delete missing.message[field === 'summary' ? 'analysis' : 'artifact'];
    noCrm(missing);
  }
});
extra('foreign artifact and analysis cannot satisfy completeness', () => {
  for (const field of ['artifact', 'analysis']) {
    const input = finalEvent();
    input.message[field].callId = 'call-case-b';
    noCrm(input);
  }
});
extra('free text and generic outputs cannot authorize CRM names', () => {
  const input = finalEvent();
  input.message.artifact.transcript += '\nUser: My name is Avery Lane.';
  input.message.analysis.summary += ' Confirmed caller name Avery Lane.';
  input.message.artifact.structuredOutputs = [{ ...identity(), name: 'generic_identity' }];
  noNames(input);
});
extra('a SIP display name cannot authorize a name write', () => {
  const input = finalEvent({ number: phone, name: 'Avery Lane' });
  input.message.call.transport = { provider: 'vapi.sip' };
  noNames(input);
  input.message.artifact.structuredOutputs = [identity()];
  assert.equal(clean(input).shouldWriteNameToHubSpot, true);
});
extra('valid write acknowledgement and association, including legitimately omitted properties', () => {
  for (const [finish, body, statusCode] of [
    [create, { id: '401', properties: { email: email.toUpperCase() } }, 201],
    [update, { id: '401', properties: { phone: '+1 (415) 555-0127' } }, 200],
  ]) {
    for (const response of [body, { id: '401' }, { statusCode, body }]) {
      const row = finish(response);
      assert.equal(row.contactId, '401');
      const note = new Function('$json', 'return (' + nodes.get('6').parameters.jsonBody.slice(3, -2) + ')')(row);
      assert.deepEqual(note.associations.map(a => a.to.id), ['401']);
    }
  }
});
extra('malformed, ambiguous and explicitly failed acknowledgements stop before note association', () => {
  for (const response of [null, [], { id: '401', properties: [] }, { id: '401', properties: 'invalid' },
    { id: '401', success: false }, { id: '401', errors: { invalid: true } },
    { statusCode: 409, body: { id: '401' } }, { id: '401', body: { id: '402' } },
    { body: { id: '401', body: { status: 'error' } } }, { id: '401', results: [] },
    { results: [], body: { id: '401' } }, { id: '401', category: 'VALIDATION_ERROR', message: 'Rejected' }]) {
    for (const finish of [create, update]) assert.throws(() => finish(response), /contact/i);
  }
  assert.throws(() => update({ id: '402' }), /contact/i);
});
extra('phone and email collisions, inconsistent search and additional pages skip', () => {
  const input = finalEvent({ number: phone, email });
  for (const response of [
    { total: 2, results: [{ id: '401', properties: { phone } }, { id: '402', properties: { email } }] },
    { total: 2, results: searchRow({ phone }).results }, searchRow({ phone, email: 'other@example.test' }),
    { status: 'error', ...emptySearch }, { ...emptySearch, paging: { next: { after: '401' } } },
  ]) assert.deepEqual(next('11', lookup(input, response).decision), ['Build Langfuse Trace']);
});
extra('distinct email-only creates rely on the primary unique email; a simulated stale-index conflict stops', () => {
  const records = new Map();
  const associations = [];
  for (const [id, address] of [['call-case-a', email], ['call-case-b', email.toUpperCase()], ['call-case-c', 'other@example.test']]) {
    const attempt = lookup(finalEvent({ email: address }, id), emptySearch);
    assert.equal(attempt.route, 'create');
    const key = address.toLowerCase();
    if (records.has(key)) {
      assert.throws(() => run('15', { statusCode: 409, status: 'error', id: records.get(key) }, attempt.history), /contact/i);
    } else {
      const contactId = String(401 + records.size);
      records.set(key, contactId);
      associations.push(run('15', { id: contactId, properties: { email: key } }, attempt.history).contactId);
    }
  }
  assert.deepEqual(associations, ['401', '402']);
});
extra('stale index cannot authorize phone creation even with two different primary emails', () => {
  for (const address of [email, 'other@example.test']) {
    assert.equal(lookup(finalEvent({ number: phone, email: address }), emptySearch).route, 'skip');
  }
  assert.equal(lookup(finalEvent({ number: '+442079460018' }, 'call-case-c'), emptySearch).route, 'skip');
});
extra('two email-matched contacts cannot acquire the same unindexed phone from separate calls', () => {
  for (const address of [email, 'other@example.test']) {
    const found = lookup(finalEvent({ number: phone, email: address }), searchRow({ email: address }));
    assert.equal(found.route, 'update');
    const patch = run('36', found.decision, found.history).hubspotPatchBody.properties;
    assert.equal(patch.email, address);
    assert.ok(!Object.hasOwn(patch, 'phone'));
  }
  const { history } = lookup(finalEvent(), searchRow({ phone }));
  for (const matchedKeys of [undefined, [], 'phone']) {
    assert.throws(() => run('36', { hsContactId: '401', matchedKeys }, history), /contact/i);
  }
});
extra('assigned international formats and invalid phone inputs', () => {
  assert.equal(clean(finalEvent({ number: '+44 20 7946 0018' })).normalizedPhone, '+442079460018');
  for (const number of ['+999123456789', '+1234567', '+1+4155550127', '+1 (415 555-0127', 'ext 4155550127']) {
    noCrm(finalEvent({ number }));
  }
});
extra('explicitly disabled Vapi phone validation preserves only an independently usable email', () => {
  noCrm(finalEvent({ number: phone, numberE164CheckEnabled: false }));
  const input = finalEvent({ number: phone, numberE164CheckEnabled: false, email });
  const row = clean(input);
  assert.equal(row.phoneIsValidE164, false);
  assert.equal(row.hubspotProceed, true);
  assert.equal(run('34', row).hubspotSearchProperty, 'email');
});
extra('a country setting alone does not establish an undocumented trunk conversion', () => {
  for (const [country, number] of [['39', '06000000'], ['141', '05550127'], ['98', '012345']]) {
    assert.equal(run('2', { body: finalEvent({ number }) }, {}, { VAPI_DEFAULT_PHONE_COUNTRY: country }).phoneIsValidE164, false);
  }
});
