import test from 'node:test'
import assert from 'node:assert/strict'

/**
 * Load the browser bundle the way the DSH web client does: the bundle calls
 * `window.__ModuleLoader__.load(...)`, and the harness then invokes the factory
 * with a `require` that resolves React.
 */
let cached

/**
 * The bundle is a side-effecting script, so importing it once is enough; a
 * second import is served from the module cache and never calls the loader.
 */
async function loadBundle() {
  if (cached !== undefined) return cached
  let definition
  const previous = globalThis.window
  globalThis.window = {
    __ModuleLoader__: {
      load(value) { definition = value },
    },
  }
  try {
    await import('../client.js')
  } finally {
    globalThis.window = previous
  }
  assert.ok(definition, 'the bundle must register itself with __ModuleLoader__')
  cached = definition
  return definition
}

/** A stand-in for the React module: enough surface to build the module object. */
const reactStub = {
  createElement: () => null,
  useState: value => [value, () => {}],
  useEffect: () => {},
  useMemo: factory => factory(),
  useRef: value => ({ current: value }),
}

test('the browser bundle registers one module whose factory returns the plugin', async () => {
  const definition = await loadBundle()
  assert.equal(definition.id, '@local/knowledge-graph')
  assert.equal(typeof definition.factory, 'function')

  const module = definition.factory(name => {
    assert.equal(name, 'react')
    return reactStub
  })
  assert.deepEqual(module.inject, ['slots', 'locale'])
  assert.equal(typeof module.apply, 'function')
})

test('apply registers the sidebar entry, the main page, and the locale dictionary', async () => {
  const definition = await loadBundle()
  const module = definition.factory(() => reactStub)

  const registrations = []
  const locales = new Map()
  let effectCount = 0
  const ctx = {
    slotInjections: [],
    effect(run) {
      effectCount += 1
      return run()
    },
    locale: {
      register(namespace, language, dictionary) {
        locales.set(`${namespace}:${language}`, dictionary)
      },
      bind(namespace) {
        return key => `${namespace}.${key}`
      },
    },
    slots: {
      inject(name, run) {
        ctx.slotInjections.push(name)
        return run()
      },
      register(registration, component) {
        registrations.push({ registration, component })
        return () => {}
      },
    },
  }

  module.apply(ctx)

  assert.deepEqual(ctx.slotInjections, ['sidebar.panellist', 'main'])
  assert.equal(registrations.length, 2)

  const [sidebar, page] = registrations
  assert.equal(sidebar.registration.name, 'sidebar.panellist')
  assert.equal(sidebar.registration.id, 'knowledge-graph')
  assert.equal(sidebar.registration.order, 20)
  assert.equal(typeof sidebar.registration.label, 'function')
  assert.equal(sidebar.registration.label(), 'knowledge-graph.nav.label')
  assert.equal(typeof sidebar.component, 'function')

  assert.equal(page.registration.name, 'main')
  assert.equal(page.registration.key, 'knowledge-graph')
  assert.equal(page.registration.locale, 'knowledge-graph')
  assert.equal(typeof page.component, 'function')

  const dictionary = locales.get('knowledge-graph:en')
  assert.ok(dictionary, 'the English dictionary must be registered')
  const required = [
    'nav.label',
    'title',
    'subtitle',
    'detail.nodeId',
    'detail.session',
    'filter.sessionOption',
    'action.loadLatest',
    'selection.hidden',
    'editor.discard',
    'error.load',
    'error.stale',
  ]
  for (const key of required) {
    assert.equal(typeof dictionary[key], 'string', `missing locale key ${key}`)
    assert.notEqual(dictionary[key], '')
  }
  for (const kind of ['goal', 'intent', 'fact', 'finding', 'hint']) {
    assert.equal(typeof dictionary[`kind.${kind}`], 'string')
    assert.equal(typeof dictionary[`hint.kind.${kind}`], 'string')
  }
  for (const relation of ['spawns', 'derived_from', 'yields', 'proves']) {
    assert.equal(typeof dictionary[`rel.${relation}`], 'string')
    assert.equal(typeof dictionary[`hint.rel.${relation}`], 'string')
  }
  for (const confidence of ['observed', 'inferred']) {
    assert.equal(typeof dictionary[`confidence.${confidence}`], 'string')
  }
  for (const source of ['target_response', 'tool_output', 'third_party_intel', 'operator_input', 'inference']) {
    assert.equal(typeof dictionary[`source.${source}`], 'string')
  }
  assert.ok(effectCount >= 1)
})
