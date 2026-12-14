'use strict';

// Runs the published single-item graph against in-memory provider responses.
const assert = require('node:assert/strict');
const workflow = require('../workflows/qualified-callback.json');
const fixture = require('./callback.json');
const nodes = new Map(workflow.nodes.map(node => [node.name, node]));

function evaluate(value, json, history) {
  if (typeof value !== 'string' || !value.startsWith('={{')) return value;
  assert.ok(value.endsWith('}}'));
  return new Function('$json', '$node', 'return (' + value.slice(3, -2) + ')')(json, history);
}

function replay(payload, providers) {
  const history = Object.create(null);
  const visited = [];
  let nodeName = 'Webhook Vapi Inbound';
  let json = payload;
  while (nodeName) {
    assert.ok(!visited.includes(nodeName), 'The offline replay expects an acyclic route');
    visited.push(nodeName);
    const { type, parameters: params } = nodes.get(nodeName);
    const expression = field => evaluate(params[field], json, history);
    let branch = 0;
    switch (type) {
      case 'n8n-nodes-base.webhook':
        break;
      case 'n8n-nodes-base.respondToWebhook':
        providers.acknowledge(expression('responseBody'));
        break;
      case 'n8n-nodes-base.code': {
        const run = new Function('$json', '$input', '$node', '$env', params.jsCode);
        const item = { json };
        const items = run(json, { item, all: () => [item] }, history, {});
        assert.equal(items.length, 1);
        json = items[0].json;
        break;
      }
      case 'n8n-nodes-base.switch':
        branch = expression('output');
        break;
      case '@franknitty69/n8n-nodes-redis-advanced.redisAdvanced':
        json = { ...json, redis_result: providers.lock({
          key: expression('key'),
          value: expression('value'),
          operation: params.operation,
          mode: params.setMode,
          ttlSeconds: params.ttl,
          expire: params.expire,
        }) };
        break;
      case 'n8n-nodes-base.httpRequest':
        json = providers.request(params.method, expression('url'), expression('jsonBody'));
        break;
      default:
        throw new Error('Unsupported node type in offline replay');
    }
    history[nodeName] = { json };
    const edges = workflow.connections[nodeName]?.main[branch] ?? [];
    assert.ok(edges.length <= 1, 'The offline replay expects a single path');
    nodeName = edges[0]?.node;
  }
  return visited;
}

function fixtures() {
  const confirmed = structuredClone(fixture);
  const unverified = structuredClone(fixture);
  const message = unverified.body.message;
  message.call.id = 'call-without-identity';
  message.call.customer.name = 'Unverified Example';
  delete message.artifact.structuredOutputs;
  message.artifact.transcript += '\nAssistant: I have a name here. There was no readback confirmation.';
  return { confirmed, unverified };
}

function mockProviders({
  contacts = [{ id: '101', properties: { phone: '+14155550127', firstname: 'Existing', lastname: 'Name' } }],
  now = () => Date.now(),
  overrides = {},
} = {}) {
  const directory = structuredClone(contacts);
  const expiresAt = new Map();
  const events = [];
  return {
    events,
    directory,
    acknowledge(body) {
      events.push({ operation: 'webhook.ack', body });
    },
    lock(command) {
      events.push({ ...command, operation: 'redis.lock' });
      assert.equal(command.operation, 'set');
      assert.equal(command.mode, 'nx');
      assert.equal(command.expire, true);
      assert.ok(command.ttlSeconds > 0);
      if (overrides.lock) return overrides.lock(command);
      const time = now();
      if (expiresAt.get(command.key) > time) return { success: false };
      expiresAt.set(command.key, time + command.ttlSeconds * 1000);
      return { success: true };
    },
    request(method, url, body) {
      const { hostname, pathname } = new URL(url);
      const endpoints = {
        'POST hubspot.example.invalid/crm/objects/2026-03/contacts/search': 'hubspot.search',
        'POST hubspot.example.invalid/crm/objects/2026-03/contacts': 'hubspot.create',
        'POST hubspot.example.invalid/crm/objects/2026-03/notes': 'hubspot.note',
        'POST langfuse.example.invalid/api/public/traces': 'langfuse.trace',
      };
      const path = method + ' ' + hostname + pathname;
      const isUpdate = /^PATCH hubspot\.example\.invalid\/crm\/objects\/2026-03\/contacts\/\d+$/.test(path);
      const operation = isUpdate ? 'hubspot.update' : endpoints[path];
      assert.ok(operation, 'Unexpected mock endpoint');
      events.push({ operation, body });
      if (overrides[operation]) return overrides[operation](body);
      switch (operation) {
        case 'hubspot.search': {
          const results = directory.filter(contact => body.filterGroups.some(group => group.filters.every(filter => {
            const stored = contact.properties[filter.propertyName];
            return filter.operator === 'EQ' && typeof stored === 'string' &&
              stored.toLowerCase() === filter.value.toLowerCase();
          })));
          return { total: results.length, results: results.slice(0, body.limit) };
        }
        case 'hubspot.update': {
          const contact = directory.find(entry => entry.id === pathname.split('/').at(-1));
          assert.ok(contact, 'The mock update must address an existing contact');
          Object.assign(contact.properties, body.properties);
          return structuredClone(contact);
        }
        case 'hubspot.create': {
          const contact = { id: String(100 + directory.length + 1), properties: { ...body.properties } };
          directory.push(contact);
          return structuredClone(contact);
        }
        case 'hubspot.note':
          return { id: '201' };
        case 'langfuse.trace':
          return { accepted: true };
      }
    },
  };
}

if (require.main === module) {
  const providers = mockProviders({ now: () => 0 });
  const { confirmed, unverified } = fixtures();
  for (const [scenario, input] of [['confirmed identity', confirmed], ['same-call replay', confirmed], ['unverified name', unverified]]) {
    const start = providers.events.length;
    replay(input, providers);
    const events = providers.events.slice(start);
    const update = events.find(event => event.operation === 'hubspot.update');
    const trace = events.find(event => event.operation === 'langfuse.trace');
    console.log(JSON.stringify({
      scenario,
      operations: events.map(event => event.operation),
      nameFieldsWritten: ['firstname', 'lastname'].filter(field => Object.hasOwn(update?.body.properties ?? {}, field)),
      trace: trace.body.metadata,
    }, null, 2));
  }
}

module.exports = { fixtures, mockProviders, replay };
