'use strict';

/* global module */

(function(root, factory) {

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.mv3WarpProxy = api;

})(typeof self === 'object' ? self : this, function() {

  const types = Object.freeze(['PROXY', 'HTTPS', 'SOCKS4', 'SOCKS5']);

  function parseCandidate(value) {

    // Older WARP strings may contain inline credentials, which WARP cannot use.
    const match = value.trim().match(
        /^(\S+)\s+(?:[^@\s]+@)?(\[[0-9a-f:.]+\]|[^\s/:@?#%\\[\]]+):([0-9]+)$/i,
    );
    if (!match) return null;
    const [, directive, address, portString] = match;
    const upper = directive.toUpperCase();
    const type = upper === 'SOCKS' ? 'SOCKS4' : upper;
    const port = Number(portString);
    if (!types.includes(type) || !Number.isInteger(port) || port < 1 || port > 65535) {
      return null;
    }
    try {
      const {hostname} = new URL(`http://${address}:${port}`);
      if (!hostname.startsWith('[') && (address.length > 253 || hostname.length > 253 ||
          !hostname.replace(/\.$/, '').split('.').every((label) =>
            /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))) {
        return null;
      }
    } catch (_error) {
      return null;
    }
    const host = address.startsWith('[') ? address.slice(1, -1) : address;
    return {type, host, port};

  }

  function parseList(value) {

    return String(value || '').split(';').map(parseCandidate).filter(Boolean);

  }

  function toPacString({type, host, port}) {

    const address = host.includes(':') ? `[${host}]` : host;
    return `${type} ${address}:${port}`;

  }

  return Object.freeze({parseList, toPacString});

});
