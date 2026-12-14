'use strict';

// The replay uses in-memory services. Make accidental provider calls fail visibly.
const net = require('node:net');
const dns = require('node:dns');
const dnsPromises = require('node:dns/promises');
const dgram = require('node:dgram');

function denyNetwork() {
  throw new Error('Network disabled for portfolio replay');
}

globalThis.fetch = denyNetwork;
net.Socket.prototype.connect = denyNetwork;
net.Server.prototype.listen = denyNetwork;
dgram.createSocket = denyNetwork;
for (const resolver of [dns, dnsPromises, dns.Resolver.prototype, dnsPromises.Resolver.prototype]) {
  for (const name of Object.getOwnPropertyNames(resolver)) {
    if (/^(lookup|resolve|reverse)/.test(name) && typeof resolver[name] === 'function') {
      resolver[name] = denyNetwork;
    }
  }
}
