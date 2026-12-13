'use strict';

const release = Object.freeze({
  version: '1.3.0',
  storeVersion: '1.3.0',
});

exports.contexts = Object.freeze({
  chromium: Object.freeze({
    ...release,
    workerFile: `service-worker-${release.storeVersion}.js`,
  }),
  firefox: release,
});
