import { takeCoverage } from 'node:v8'
// Windows terminates child processes without running exit hooks.
if (process.env.NODE_V8_COVERAGE && process.argv[1]?.endsWith('server.mjs'))
  setInterval(takeCoverage, 1500).unref()
