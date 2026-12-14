'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { fixtures, mockProviders, replay } = require('../examples/replay');
const workflow = require('../workflows/qualified-callback.json');

const operations = providers => providers.events.map(event => event.operation);
const events = (providers, operation) => providers.events.filter(event => event.operation === operation);
const acknowledgedPath = ['webhook.ack', 'redis.lock', 'hubspot.search', 'hubspot.update', 'hubspot.note', 'langfuse.trace'];

test('a confirmed final event updates the matched contact before sending its callback note', () => {
  const providers = mockProviders();
  replay(fixtures().confirmed, providers);
  assert.deepEqual(operations(providers), acknowledgedPath);
  const [update] = events(providers, 'hubspot.update');
  assert.deepEqual(update.body.properties, { phone: '+14155550127', firstname: 'Avery', lastname: 'Lane' });
  const [note] = events(providers, 'hubspot.note');
  assert.match(note.body.properties.hs_note_body, /weekday afternoon callback/);
  assert.deepEqual(note.body.associations, [{
    to: { id: '101' },
    types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }],
  }]);
  assert.doesNotMatch(JSON.stringify(note), /Weekday afternoons work best/);
  const [trace] = events(providers, 'langfuse.trace');
  assert.deepEqual(trace.body, { id: 'call-example', name: 'vapi-call',
    metadata: { eventType: 'end-of-call-report', outcome: 'note_response_received' } });
});

test('same-call final events use one lock key and make one CRM write sequence', () => {
  const providers = mockProviders();
  const { confirmed } = fixtures();
  replay(confirmed, providers);
  const retry = structuredClone(confirmed);
  retry.body.message.type = 'call.ended';
  replay(retry, providers);
  assert.deepEqual(operations(providers), [...acknowledgedPath, 'webhook.ack', 'redis.lock', 'langfuse.trace']);
  const locks = events(providers, 'redis.lock');
  assert.equal(locks[0].key, locks[1].key);
  assert.equal(locks[1].ttlSeconds, 604800);
  const retryTrace = events(providers, 'langfuse.trace').at(-1);
  assert.equal(retryTrace.body.metadata.reason, 'redis_lock_contention_or_duplicate');
});

test('suppression expires in the mock after the configured TTL', () => {
  let time = 0;
  const providers = mockProviders({ now: () => time });
  const { confirmed } = fixtures();
  replay(confirmed, providers);
  time = 604800 * 1000 - 1;
  replay(confirmed, providers);
  assert.equal(events(providers, 'hubspot.update').length, 1);
  time += 1;
  replay(confirmed, providers);
  assert.equal(events(providers, 'hubspot.update').length, 2);
});

test('an intermediate event and an event with a missing call ID never claim a lock', () => {
  const providers = mockProviders();
  const intermediate = fixtures().confirmed;
  intermediate.body.message.type = 'status-update';
  replay(intermediate, providers);
  const invalid = fixtures().confirmed;
  delete invalid.body.message.call.id;
  replay(invalid, providers);
  assert.deepEqual(operations(providers), ['webhook.ack', 'langfuse.trace', 'webhook.ack', 'langfuse.trace']);
  assert.equal(events(providers, 'langfuse.trace').at(-1).body.metadata.reason, 'missing_or_invalid_call_id');
});

test('unverified customer and transcript names do not overwrite existing names', () => {
  const providers = mockProviders();
  replay(fixtures().unverified, providers);
  assert.deepEqual(operations(providers), acknowledgedPath);
  assert.deepEqual(events(providers, 'hubspot.update')[0].body.properties, { phone: '+14155550127' });
  assert.equal(providers.directory[0].properties.firstname, 'Existing');
  assert.equal(providers.directory[0].properties.lastname, 'Name');
});

test('denied or placeholder structured identity omits both name fields', () => {
  for (const change of [{ should_write_name_to_crm: false }, {
    caller_first_name: 'Unknown', caller_last_name: 'Customer', caller_full_name: 'Unknown Customer',
  }]) {
    const providers = mockProviders();
    const { confirmed } = fixtures();
    Object.assign(confirmed.body.message.artifact.structuredOutputs.crm_identity_v1.result, change);
    replay(confirmed, providers);
    assert.deepEqual(events(providers, 'hubspot.update')[0].body.properties, { phone: '+14155550127' });
  }
});

test('ambiguous lookup stops before a contact write and produces a skip trace', () => {
  const providers = mockProviders({ overrides: { 'hubspot.search': () => ({ total: 2, results: [{ id: '101' }, { id: '102' }] }) } });
  replay(fixtures().confirmed, providers);
  assert.deepEqual(operations(providers), ['webhook.ack', 'redis.lock', 'hubspot.search', 'langfuse.trace']);
  assert.equal(events(providers, 'langfuse.trace')[0].body.metadata.reason, 'ambiguous_or_invalid_contact_search');
});

test('email-only zero matches can create a nameless contact, then link its note', () => {
  const providers = mockProviders({ contacts: [] });
  const payload = fixtures().unverified;
  payload.body.message.call.customer = { email: 'new@example.test' };
  replay(payload, providers);
  assert.deepEqual(operations(providers), [
    'webhook.ack', 'redis.lock', 'hubspot.search', 'hubspot.create', 'hubspot.note', 'langfuse.trace',
  ]);
  assert.deepEqual(events(providers, 'hubspot.create')[0].body.properties, { lifecyclestage: 'lead', email: 'new@example.test' });
  assert.equal(events(providers, 'hubspot.note')[0].body.associations[0].to.id, providers.directory[0].id);
});

test('phone zero matches stops before both creation and association', () => {
  const providers = mockProviders({ contacts: [] });
  replay(fixtures().confirmed, providers);
  assert.deepEqual(operations(providers), ['webhook.ack', 'redis.lock', 'hubspot.search', 'langfuse.trace']);
  assert.equal(events(providers, 'langfuse.trace')[0].body.metadata.reason, 'phone_creation_uniqueness_unverified');
});

test('an unexpected update acknowledgement stops before the note', () => {
  const providers = mockProviders({ overrides: { 'hubspot.update': () => ({ id: '102' }) } });
  assert.throws(() => replay(fixtures().confirmed, providers), /Invalid HubSpot contact ID/);
  assert.deepEqual(operations(providers), ['webhook.ack', 'redis.lock', 'hubspot.search', 'hubspot.update']);
});

test('a failed note leaves the contact write intact and the retry suppressed', () => {
  const providers = mockProviders({ overrides: { 'hubspot.note': () => { throw new Error('Mock note failed'); } } });
  const { confirmed } = fixtures();
  assert.throws(() => replay(confirmed, providers), /Mock note failed/);
  assert.equal(providers.directory[0].properties.firstname, 'Avery');
  replay(confirmed, providers);
  assert.equal(events(providers, 'hubspot.note').length, 1);
  assert.equal(events(providers, 'langfuse.trace')[0].body.metadata.reason, 'redis_lock_contention_or_duplicate');
});

test('an unclear Redis response cannot reach HubSpot', () => {
  for (const result of [null, {}, { success: 'true' }]) {
    const providers = mockProviders({ overrides: { lock: () => result } });
    replay(fixtures().confirmed, providers);
    assert.deepEqual(operations(providers), ['webhook.ack', 'redis.lock', 'langfuse.trace']);
  }
});

test('the callback note escapes markup and the trace omits free text', () => {
  const providers = mockProviders();
  const { confirmed } = fixtures();
  confirmed.body.message.analysis.summary += ' <tag>&';
  replay(confirmed, providers);
  assert.match(events(providers, 'hubspot.note')[0].body.properties.hs_note_body, /&lt;tag&gt;&amp;/);
  assert.doesNotMatch(JSON.stringify(events(providers, 'langfuse.trace')), /weekday|Avery|tag/);
});

test('Node 2 embedding matches the module and the graph is an offline callback-only export', () => {
  const source = fs.readFileSync(require.resolve('../lib/n8n_node2_js_cleaning'), 'utf8');
  const embedded = workflow.nodes.find(node => node.id === '2').parameters.jsCode;
  const expected = source.replace(/\r\n/g, '\n').replace(/\nmodule\.exports[\s\S]*$/, '\n') +
    '\nreturn runCleaningNode($json, typeof $env !== "undefined" && $env !== null ? $env : {});\n';
  assert.equal(embedded, expected);
  assert.equal(workflow.active, false);
  assert.equal(new Set(workflow.nodes.map(node => node.name)).size, workflow.nodes.length);
  for (const node of workflow.nodes) {
    assert.ok(!node.credentials && !node.webhookId);
    assert.doesNotMatch(node.name, /Meeting/);
    if (node.type === 'n8n-nodes-base.httpRequest') {
      assert.match(node.parameters.url, /https:\/\/(hubspot|langfuse)\.example\.invalid\//);
      assert.ok(!node.parameters.headerParameters);
    }
    const branches = workflow.connections[node.name]?.main ?? [];
    for (const edge of branches.flat()) assert.ok(workflow.nodes.some(target => target.name === edge.node));
  }
});

test('the test process blocks common network entry points', () => {
  const deny = /Network disabled for portfolio replay/;
  assert.throws(() => fetch('https://langfuse.example.invalid'), deny);
  assert.throws(() => require('node:https').get('https://hubspot.example.invalid'), deny);
  assert.throws(() => require('node:net').createConnection({ host: 'localhost', port: 1 }), deny);
  assert.throws(() => require('node:dns').lookup('example.invalid', () => {}), deny);
  assert.throws(() => require('node:dgram').createSocket('udp4'), deny);
});
