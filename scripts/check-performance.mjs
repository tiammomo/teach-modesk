// Use real browser caches. Playwright page.route() disables caching.
// Each sample opens a new browser profile, then revisits in that profile.
import { chromium } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'

const root = resolve(process.env.CLASSROOM_DIRECTORY || '.')
const { startClassroom } = await import(pathToFileURL(resolve(root, 'classroom.mjs')))
const samples = Number(process.env.MODESK_PERF_RUNS || 3)
assert.ok(Number.isSafeInteger(samples) && samples > 0 && samples <= 20)
const app = await startClassroom(0)
const routes = [
  { name: 'home', path: '/', width: 1440, frames: 1, limit: 600_000 },
  { name: 'bench', path: '/bench/?tools=api,data,log', width: 1440, frames: 5, limit: 2_200_000 },
  { name: 'mobile', path: '/bench/?tools=api,data,log', width: 390, frames: 3, limit: 1_200_000 },
]

async function visit(page, route, origins) {
  const start = performance.now()
  const ready = (id, selector, text) =>
    page
      .waitForEvent('framenavigated', (frame) => frame.url() === origins[id] + '/')
      .then((frame) =>
        frame.waitForFunction(
          ([sel, value]) => document.querySelector(sel)?.textContent.includes(value),
          [selector, text],
        ),
      )
  const panels = []
  if (route.name !== 'home') panels.push(ready('api', '.api-response .api-badge', '200'))
  if (route.name === 'bench') panels.push(ready('data', '.db-grid', '林知夏'))
  await Promise.all([...panels, page.goto(app.origin + route.path)])
  if (route.name === 'home') await page.waitForFunction(() => !!document.querySelector('.md-hero h1'))
  const frames = page.frames()
  const data = await Promise.all(
    frames.map((frame) =>
      frame.evaluate(async () => {
        await document.fonts.ready
        const assets = performance
          .getEntriesByType('resource')
          .filter((e) => /\/assets\/.*\.(js|css|woff2)$/.test(e.name) && e.transferSize > 0)
        const bytes = (ext) =>
          assets.filter((e) => e.name.endsWith(ext)).reduce((n, e) => n + e.encodedBodySize, 0)
        return [assets.length, bytes('js'), bytes('css'), bytes('woff2')]
      }),
    ),
  )
  const [requests, js, css, fonts] = data.reduce((a, b) => a.map((v, i) => v + b[i]))
  return {
    ms: Math.round(performance.now() - start),
    frames: frames.length,
    requests,
    js,
    css,
    fonts,
    bytes: js + css + fonts,
  }
}

let browser
try {
  const origins = await fetch(app.origin + '/classroom.json').then((res) => res.json())
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const results = {}
  const failures = []
  for (const route of routes) {
    const cold = [],
      warm = []
    for (let i = 0; i < samples; i++) {
      const page = await browser.newPage({ viewport: { width: route.width, height: 900 } })
      try {
        page.on('pageerror', (error) => failures.push(route.name + ' 页面报错 ' + error.message))
        cold.push(await visit(page, route, origins))
        await page.goto('about:blank')
        warm.push(await visit(page, route, origins))
      } finally {
        await page.close()
      }
    }
    for (const [kind, runs] of Object.entries({ cold, warm })) {
      const report = { ...runs[0] }
      for (const key of Object.keys(report)) {
        report[key] = runs.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(samples / 2)]
      }
      const times = runs.map((r) => r.ms).sort((a, b) => a - b)
      results[route.name + '-' + kind] = {
        ...report,
        p95Ms: times[Math.ceil(samples * 0.95) - 1],
        maxMs: times.at(-1),
      }
      for (const [i, run] of runs.entries()) {
        const label = route.name + ' ' + kind + ' 第 ' + (i + 1) + ' 轮'
        if (run.frames !== route.frames) failures.push(label + ' 页面框架数量异常')
        if (kind === 'cold') {
          if (!run.js || !run.css || run.bytes > route.limit)
            failures.push(label + ' 首屏资源超出预算或测量失败 ' + run.bytes + ' B')
        } else if (run.js || run.css || run.fonts > 100_000) {
          failures.push(label + ' 再次访问重复下载资源 ' + run.bytes + ' B')
        }
      }
    }
  }
  console.table(results)
  if (!process.argv.includes('--report')) {
    assert.deepEqual(failures, [])
  }
} finally {
  await browser?.close()
  await app.close()
}
