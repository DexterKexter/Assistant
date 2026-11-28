// Run: OPENROUTER_API_KEY=x npx tsx src/lib/telegram-carrier.test.ts
import assert from 'node:assert/strict'
import { containerValid, parseProvided } from './telegram-carrier'

assert.deepEqual(parseProvided('request 0022 container provided'), { number: 22, container: null })
assert.deepEqual(parseProvided('Request #0022 container provided msku 123456 5'), { number: 22, container: 'MSKU1234565' })
assert.deepEqual(parseProvided('request 22 - container provided: CSQU3054383'), { number: 22, container: 'CSQU3054383' })
assert.deepEqual(parseProvided('0022 container provided MSKU1234565'), { number: 22, container: 'MSKU1234565' })
assert.deepEqual(parseProvided('#22 provided'), { number: 22, container: null })
assert.equal(parseProvided('MSKU 123456 5 provided'), null)
assert.equal(parseProvided('container for request 0022 will be ready tomorrow'), null)
assert.equal(parseProvided('hello'), null)
assert.equal(containerValid('CSQU3054383'), true) // ISO 6346 reference example
assert.equal(containerValid('CSQU3054384'), false)
console.log('ok')
