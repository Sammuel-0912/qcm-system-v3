// node --test 用的載入器：補無副檔名的 import、以專案已安裝的 typescript 轉譯 .ts/.tsx。
// 網址帶 ?expose=a,b 時多匯出檔案內未匯出的函式，不必改原始碼就能測。
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

process.env.TZ = 'Asia/Taipei'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.(tsx?|mjs|js|json)(\?|$)/.test(specifier)) {
      for (const ext of ['.ts', '.tsx']) {
        const url = new URL(specifier + ext, context.parentURL)
        if (existsSync(url)) return { url: url.href, shortCircuit: true }
      }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    const [file, query] = url.split('?')
    if (/\.(png|jpe?g|svg|css)$/.test(file))
      return { format: 'module', source: 'export default ""', shortCircuit: true }
    if (!/\/src\/.*\.tsx?$/.test(file)) return next(url, context)
    let text = readFileSync(fileURLToPath(file), 'utf8')
    const expose = new URLSearchParams(query).get('expose')
    if (expose) text += `\nexport { ${expose} }\n`
    const source = ts
      .transpileModule(text, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      })
      .outputText.replaceAll('import.meta.env', '({})')
    return { format: 'module', source, shortCircuit: true }
  },
})
