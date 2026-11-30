import test from 'node:test'
import assert from 'node:assert/strict'

import { existParentDomain, normalizeDomain, resolveLanguagesBySeed } from '../src/utils/base.ts'
import { isCurrentlyDST, longOffsetToReadable, timeZoneToLongOffset } from '../src/utils/timezone.ts'

test('normalizeDomain extracts valid lowercase hostnames from URLs, wildcards and ports', () => {
  assert.equal(normalizeDomain('Example.COM'), 'example.com')
  assert.equal(normalizeDomain('  *.Sub.Example.com  '), 'sub.example.com')
  assert.equal(normalizeDomain('https://WWW.Example.com:8443/login?next=1'), 'www.example.com')
  assert.equal(normalizeDomain('example.com.'), 'example.com')
  assert.equal(normalizeDomain('[::1]'), undefined)
  assert.equal(normalizeDomain('http://[::1]:8080/'), undefined)
  assert.equal(normalizeDomain(''), undefined)
  assert.equal(normalizeDomain('   '), undefined)
})

test('resolveLanguagesBySeed returns deterministic non-empty language lists', () => {
  const langsA = resolveLanguagesBySeed(123456)
  const langsB = resolveLanguagesBySeed(123456)
  assert.deepEqual(langsA, langsB)
  assert.ok(langsA.length >= 1)
})

test('existParentDomain matches exact domain and subdomains', () => {
  const list = ['example.com']
  assert.equal(existParentDomain(list, 'example.com'), true)
  assert.equal(existParentDomain(list, 'a.b.example.com'), true)
  assert.equal(existParentDomain(list, 'notexample.com'), false)
})

test('timezone offset and DST helpers cache and return valid offsets', () => {
  const shOffset = timeZoneToLongOffset('Asia/Shanghai')
  assert.equal(shOffset, 'GMT+08:00')
  assert.equal(longOffsetToReadable(shOffset), '+08:00')
  assert.equal(isCurrentlyDST('Asia/Shanghai'), false)
  assert.equal(typeof isCurrentlyDST('America/New_York'), 'boolean')
})
