import test from 'node:test'
import assert from 'node:assert/strict'

import {
  cloneJson, deepMergeConfig, diffConfig, jsonEqual, mergeProfiles, resolveSubscribeUrl, sanitizeConfigPatch, sanitizeProfiles,
} from '../src/utils/config.ts'
import { compareVersions, genRandomSeed } from '../src/utils/base.ts'

/** 与 background/storage.ts 的默认配置结构一致的精简模板 */
const template = () => ({
  enable: true,
  seed: { browser: 1, global: 2 },
  fp: {
    navigator: { languages: { type: 0 } },
    other: { timezone: { type: 0 }, canvas: { type: 2 } },
  },
  action: {
    fastInject: false,
    fonts: { enable: false, allowlist: [], blocklist: [] },
    cloudflare: { enable: true, sitePages: false },
  },
  input: { globalSeed: '2' },
  subscribe: { url: 'config.json' },
  prefs: { language: 'en-US', theme: 'system', logLevel: 'NONE' },
})

test('sanitizeConfigPatch drops unknown keys, wrong types and prototype-polluting keys', () => {
  const patch = JSON.parse(`{
    "enable": "yes",
    "seed": { "global": 42, "browser": "x" },
    "fp": { "other": null, "navigator": { "languages": { "type": 1, "value": ["de-DE"], "tag": "t", "extra": 1 } } },
    "action": { "fonts": { "allowlist": ["Arial", 3, null] } },
    "unknown": { "a": 1 },
    "__proto__": { "polluted": true },
    "input": { "ipInfo": { "ip": "1.2.3.4" } }
  }`)
  const res = sanitizeConfigPatch(patch, template())
  assert.deepEqual(res, {
    seed: { global: 42 },
    fp: { navigator: { languages: { type: 1, value: ['de-DE'], tag: 't' } } },
    action: { fonts: { allowlist: ['Arial'] } },
    input: {},
  })
  assert.equal(({}).polluted, undefined)
  assert.equal(Object.getPrototypeOf(res), Object.prototype)
})

test('sanitizeConfigPatch rejects invalid hook types and non-finite numbers', () => {
  assert.deepEqual(sanitizeConfigPatch({ fp: { other: { canvas: { type: 99 }, timezone: { type: '1' } } } }, template()), { fp: { other: {} } })
  assert.deepEqual(sanitizeConfigPatch({ seed: { global: Infinity } }, template()), { seed: {} })
  assert.equal(sanitizeConfigPatch(null, template()), undefined)
})

test('deepMergeConfig replaces hook modes and arrays as a whole, deletes explicit undefined', () => {
  const base = { ...template(), input: { globalSeed: '2', ipInfo: { ip: '1.1.1.1' } } }
  const next = deepMergeConfig(base, {
    fp: { navigator: { languages: { type: 1, value: ['fr-FR'] } } },
    action: { fonts: { allowlist: ['A'] } },
    input: { ipInfo: undefined },
  })
  assert.deepEqual(next.fp.navigator.languages, { type: 1, value: ['fr-FR'] })
  assert.deepEqual(next.action.fonts, { enable: false, allowlist: ['A'], blocklist: [] })
  assert.equal('ipInfo' in next.input, false)
  // 不修改原对象
  assert.equal(base.input.ipInfo.ip, '1.1.1.1')
  assert.deepEqual(base.action.fonts.allowlist, [])
})

test('diffConfig only contains changed fields; hook modes are sent whole', () => {
  const prev = template()
  const next = cloneJson(prev)
  next.fp.other.timezone = { type: 1, value: { zone: 'Asia/Tokyo', locales: [] } }
  next.prefs.theme = 'dark'
  assert.deepEqual(diffConfig(prev, next), {
    fp: { other: { timezone: { type: 1, value: { zone: 'Asia/Tokyo', locales: [] } } } },
    prefs: { theme: 'dark' },
  })
  assert.equal(diffConfig(prev, cloneJson(prev)), undefined)
})

test('popup patch does not overwrite fields written by the background in the meantime', () => {
  // 弹窗打开时的快照
  const synced = template()
  // 后台按出口 IP 写入了时区
  const remote = cloneJson(synced)
  remote.fp.other.timezone = { type: 1, value: { zone: 'Europe/Berlin', locales: [] }, tag: 'ip-auto-config' }
  // 弹窗随后只改了 Canvas
  const local = cloneJson(synced)
  local.fp.other.canvas = { type: 3 }
  const patch = diffConfig(synced, local)
  assert.deepEqual(patch, { fp: { other: { canvas: { type: 3 } } } })
  const merged = deepMergeConfig(remote, patch)
  assert.equal(merged.fp.other.timezone.value.zone, 'Europe/Berlin')
  assert.deepEqual(merged.fp.other.canvas, { type: 3 })
})

test('jsonEqual ignores undefined-valued keys', () => {
  assert.equal(jsonEqual({ a: 1, b: undefined }, { a: 1 }), true)
  assert.equal(jsonEqual([1, { x: [2] }], [1, { x: [2] }]), true)
  assert.equal(jsonEqual([1], [1, 2]), false)
})

test('sanitizeProfiles validates entries and completes configs; mergeProfiles upserts by id', () => {
  const list = sanitizeProfiles([
    { id: 'a', name: 'A', createdAt: 1, config: { fp: { other: { canvas: { type: 3 } } }, input: { ipInfo: { ip: '9.9.9.9' } } } },
    { id: 'a', name: 'dup', config: {} },
    { name: 'no id', config: {} },
    { id: 'b', config: null },
    'junk',
  ], template())
  assert.equal(list.length, 1)
  assert.equal(list[0].config.fp.other.canvas.type, 3)
  assert.equal(list[0].config.fp.other.timezone.type, 0)
  assert.equal(list[0].config.input.ipInfo, undefined)

  const merged = mergeProfiles([{ id: 'a', name: 'old' }, { id: 'c', name: 'C' }], [{ id: 'a', name: 'new' }, { id: 'd', name: 'D' }])
  assert.deepEqual(merged.map((p) => `${p.id}:${p.name}`), ['a:new', 'c:C', 'd:D'])
  assert.equal(mergeProfiles(undefined, []).length, 0)
})

test('resolveSubscribeUrl allows https and bundled paths only', () => {
  const ext = (p) => `chrome-extension://id/${p}`
  assert.equal(resolveSubscribeUrl('config.json', ext), 'chrome-extension://id/config.json')
  assert.equal(resolveSubscribeUrl('/presets/a.json', ext), 'chrome-extension://id/presets/a.json')
  assert.equal(resolveSubscribeUrl(' https://example.com/c.json ', ext), 'https://example.com/c.json')
  assert.equal(resolveSubscribeUrl('http://example.com/c.json', ext), undefined)
  assert.equal(resolveSubscribeUrl('file:///etc/passwd', ext), undefined)
  assert.equal(resolveSubscribeUrl('//evil.com/c.json', ext), undefined)
  assert.equal(resolveSubscribeUrl('', ext), undefined)
})

test('compareVersions handles release tags with a v prefix', () => {
  assert.equal(compareVersions('2.10.0', 'v3.0.0'), -1)
  assert.equal(compareVersions('2.10.0', 'v2.11.0'), -1)
  assert.equal(compareVersions('2.10.0', 'V2.10.0'), 0)
  assert.equal(compareVersions('2.10.1', 'v2.10.0'), 1)
  assert.equal(compareVersions('2.10.0', 'v2.10.0-dev'), 1)
})

test('genRandomSeed draws from a large space', () => {
  const seen = new Set()
  for (let i = 0; i < 20000; i++) {
    const v = genRandomSeed()
    assert.ok(Number.isSafeInteger(v) && v > 0)
    seen.add(v)
  }
  // 旧实现只有约 75 万种取值：2 万次抽样会出现明显碰撞
  assert.equal(seen.size, 20000)
})
