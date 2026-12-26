import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'

test('预览 UTF-16 文本，按原始字节下载文本和二进制', async ({page}) => {
  const files = {
    '/text': ['application/json; charset=UTF-16LE', Buffer.from('{"name":"预览测试"}','utf16le')],
    '/binary': ['application/cbor', Buffer.from([0xa1,0x61,0x78,1])],
  }
  const server = createServer((req, res) => {
    const [type, data] = files[req.url]
    res.writeHead(200, {'content-type':type})
    res.end(data)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await page.goto('/')
    await expect(page.locator('.api-response .api-badge')).toBeVisible()
    for (const [path, [,data]] of Object.entries(files)) {
      await page.getByLabel('请求地址').fill('http://127.0.0.1:' + server.address().port + path)
      await page.locator('.api-send').click()
      await expect(page.locator('.api-code')).toContainText(path === '/text' ? '预览测试' : data.toString('base64'))
      const [file] = await Promise.all([page.waitForEvent('download'),page.getByTitle('下载响应体').click()])
      expect(await readFile(await file.path())).toEqual(data)
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
