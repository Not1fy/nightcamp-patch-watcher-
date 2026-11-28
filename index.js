#!/usr/bin/env node
'use strict';

const { main } = require('./patch-detector/cli');

if (require.main === module) {
  main().catch((err) => {
    console.error(`Fatal Error: ${err.message}`);
    process.exit(1);
  });
}
