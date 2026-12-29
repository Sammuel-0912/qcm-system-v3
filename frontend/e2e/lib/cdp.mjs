// 最小的 Chrome DevTools Protocol 驅動（只用 Node 內建的 fetch 與 WebSocket，不裝任何套件）。
// 一條瀏覽器層級的 WebSocket，用 flatten session 管理多個 target，
// 每個 browser context（= 獨立的 cookie／儲存空間）就是一個「使用者」。

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export class Browser {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.nextId = 0
    this.pending = new Map()
    this.listeners = new Map() // sessionId -> fn(method, params)
  }

  static async connect(port, tries = 100) {
    let info
    for (let i = 0; i < tries && !info; i++) {
      try {
        info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
      } catch {
        await sleep(200)
      }
    }
    if (!info) throw new Error(`Chrome 沒有在 ${port} 埠回應`)
    const b = new Browser(info.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      b.ws = new WebSocket(b.wsUrl)
      b.ws.onopen = resolve
      b.ws.onerror = () => reject(new Error('CDP WebSocket 連線失敗'))
    })
    b.ws.onmessage = (e) => b.onMessage(JSON.parse(e.data))
    return b
  }

  onMessage(m) {
    if (m.id !== undefined) {
      const p = this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id)
      if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`))
      else p.resolve(m.result ?? {})
      return
    }
    const fn = this.listeners.get(m.sessionId ?? '')
    if (fn) fn(m.method, m.params)
  }

  send(method, params = {}, sessionId) {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method })
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  }

  async newContext() {
    const { browserContextId } = await this.send('Target.createBrowserContext', {})
    return browserContextId
  }

  /** 在指定 context 開一個新分頁並附掛。 */
  async newPage(browserContextId, name) {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank', browserContextId })
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true })
    const page = new Page(this, sessionId, name, browserContextId)
    await page.init()
    return page
  }

  async disposeContext(browserContextId) {
    try {
      await this.send('Target.disposeBrowserContext', { browserContextId })
    } catch {
      /* 已經關掉就算了 */
    }
  }

  close() {
    try {
      this.send('Browser.close').catch(() => {})
    } catch {
      /* ignore */
    }
    try {
      this.ws.close()
    } catch {
      /* ignore */
    }
  }
}

export class Page {
  constructor(browser, sid, name, contextId) {
    this.br = browser
    this.sid = sid
    this.name = name
    this.contextId = contextId
    this.errors = [] // uncaught exception、console.error、Log 的 error
    this.bad = [] // 5xx 回應
    this.responses = [] // { url, status, method }
    this.fetchHandler = null
    this.dialogs = []
    this.expected4xx = []
  }

  async init() {
    this.br.listeners.set(this.sid, (method, params) => this.onEvent(method, params))
    await this.c('Page.enable')
    await this.c('Runtime.enable')
    await this.c('Network.enable')
    await this.c('Log.enable')
    await this.c('Page.setLifecycleEventsEnabled', { enabled: true })
  }

  c(method, params = {}) {
    return this.br.send(method, params, this.sid)
  }

  onEvent(method, params) {
    switch (method) {
      case 'Runtime.exceptionThrown': {
        const d = params.exceptionDetails
        this.errors.push('uncaught: ' + (d.exception?.description ?? d.text ?? '').split('\n')[0].slice(0, 300))
        break
      }
      case 'Runtime.consoleAPICalled':
        if (params.type === 'error') {
          const text = params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')
          this.errors.push('console.error: ' + text.slice(0, 300))
        }
        break
      case 'Log.entryAdded':
        if (params.entry.level === 'error') {
          const text = params.entry.text ?? ''
          // 瀏覽器對 401／403／404 回應自動記的 "Failed to load resource"：應用程式自己處理的
          // 這類不算缺陷，另外記在 expected4xx，方便看。
          if (params.entry.source === 'network' && /status of (401|403|404)\b/.test(text)) {
            this.expected4xx.push(`${text.match(/status of (\d+)/)[1]} ${params.entry.url ?? ''}`)
          } else {
            this.errors.push(`log[${params.entry.source}]: ${text.slice(0, 200)} ${params.entry.url ?? ''}`)
          }
        }
        break
      case 'Network.responseReceived': {
        const r = params.response
        this.responses.push({ url: r.url, status: r.status, requestId: params.requestId })
        if (r.status >= 500) this.bad.push(`${r.status} ${r.url}`)
        break
      }
      case 'Page.javascriptDialogOpening':
        // 應用程式的 confirm／alert 一律接受，並記下來
        this.dialogs.push(params.message)
        this.c('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
        break
      case 'Fetch.requestPaused':
        if (this.fetchHandler) this.fetchHandler(params)
        else this.c('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {})
        break
    }
  }

  /** 取回某個回應的內容（除錯用）。 */
  async body(requestId) {
    try {
      const r = await this.c('Network.getResponseBody', { requestId })
      return r.body
    } catch {
      return null
    }
  }

  clearLog() {
    this.errors.length = 0
    this.bad.length = 0
    this.responses.length = 0
  }

  async eval(expr) {
    const r = await this.c('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) return undefined
    return r.result?.value
  }

  async waitFor(expr, ms = 10000) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await this.eval(expr).catch(() => false)) return true
      await sleep(150)
    }
    return false
  }

  /** 導到網址並等文件載入完成（不等 #root 有內容，由呼叫端判斷）。 */
  async nav(url, settle = 400) {
    await this.c('Page.navigate', { url })
    await this.waitFor(`document.readyState==='complete'`, 15000)
    await sleep(settle)
  }

  async setViewport(width, height, mobile = false) {
    await this.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
  }

  /** 以滑鼠實際點擊（會觸發 React 的事件），expr 需回傳元素。 */
  async click(expr) {
    const locate = () =>
      this.eval(
        `(()=>{const e=(${expr});if(!e)return null;e.scrollIntoView({block:'center',inline:'center'});` +
          `const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`,
      )
    // 版面還在移動時會按到旁邊：位置連續兩次相同才按，最多等 2 秒
    let box = await locate()
    for (let i = 0; box && i < 20; i++) {
      await sleep(100)
      const again = await locate()
      const still = again && again[0] === box[0] && again[1] === box[1]
      box = again
      if (still) break
    }
    if (!box) return false
    await this.c('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box[0], y: box[1] })
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.c('Input.dispatchMouseEvent', { type, x: box[0], y: box[1], button: 'left', clickCount: 1 })
    }
    return true
  }

  async doubleClick(expr) {
    const box = await this.eval(
      `(()=>{const e=(${expr});if(!e)return null;e.scrollIntoView({block:'center',inline:'center'});` +
        `const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`,
    )
    if (!box) return false
    for (let n = 1; n <= 2; n++) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await this.c('Input.dispatchMouseEvent', { type, x: box[0], y: box[1], button: 'left', clickCount: n })
      }
    }
    return true
  }

  async type(expr, text) {
    const ok = await this.click(expr)
    if (!ok) return false
    await this.c('Input.insertText', { text })
    return true
  }

  /** 用 DOM.setFileInputFiles 設定檔案（expr 回傳 input 元素）。 */
  async setFiles(expr, files) {
    const tagged = await this.eval(
      `(()=>{document.querySelectorAll('[data-e2e-file]').forEach(x=>x.removeAttribute('data-e2e-file'));` +
        `const e=(${expr});if(!e)return false;e.setAttribute('data-e2e-file','1');return true})()`,
    )
    if (!tagged) return false
    await this.c('DOM.enable')
    const { root } = await this.c('DOM.getDocument', { depth: -1 })
    const { nodeId } = await this.c('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-e2e-file="1"]' })
    await this.c('DOM.setFileInputFiles', { nodeId, files })
    await this.eval(`document.querySelector('[data-e2e-file="1"]')?.removeAttribute('data-e2e-file')`)
    return true
  }

  /** 用原生 setter 設值（給 React 受控的 select／textarea／input 用）。 */
  async setValue(expr, value) {
    return this.eval(
      `(()=>{const el=(${expr});if(!el)return false;` +
        `const P=el.tagName==='SELECT'?HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;` +
        `Object.getOwnPropertyDescriptor(P,'value').set.call(el,${JSON.stringify(value)});` +
        `el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`,
    )
  }

  async text() {
    return (await this.eval(`document.body ? document.body.innerText : ''`)) ?? ''
  }

  async screenshot(file) {
    const r = await this.c('Page.captureScreenshot', { format: 'png' })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(file, Buffer.from(r.data, 'base64'))
  }

  async setCookie(name, value, url) {
    await this.c('Network.setCookie', { name, value, url, path: '/', httpOnly: true, sameSite: 'Lax' })
  }

  async close() {
    try {
      await this.c('Page.close')
    } catch {
      /* 已關閉 */
    }
    this.br.listeners.delete(this.sid)
  }
}
