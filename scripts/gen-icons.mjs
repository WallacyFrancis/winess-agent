import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import png2icons from 'png2icons'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')

const ICON_SVG_DIR = path.join(ROOT_DIR, 'resources', 'icon')
const TRAY_OUT_DIR = path.join(ROOT_DIR, 'resources', 'tray')
const BUILD_DIR = path.join(ROOT_DIR, 'build')
const BUILD_ICONS_DIR = path.join(BUILD_DIR, 'icons')
const RENDERER_PUBLIC_DIR = path.join(ROOT_DIR, 'src', 'renderer', 'public')

function renderSvgToPng(svgContent, size) {
  const resvg = new Resvg(svgContent, {
    fitTo: {
      mode: 'width',
      value: size
    }
  })
  return resvg.render().asPng()
}

/**
 * Combines two png2icons-generated ICO buffers (each having 9 entries: 256, 128, 96, 72, 64, 48, 32, 24, 16)
 * so that sizes >= 48 (entries 0..5) come from icoLarge (variant A) and sizes <= 32 (entries 6..8) come from icoSmall (variant E).
 */
function mergeIcoBuffers(icoLarge, icoSmall) {
  const countLarge = icoLarge.readUInt16LE(4)
  const countSmall = icoSmall.readUInt16LE(4)
  if (countLarge !== 9 || countSmall !== 9) {
    return icoLarge
  }

  const totalEntries = 9
  const headerAndDirSize = 6 + totalEntries * 16
  const dirBuffer = Buffer.alloc(headerAndDirSize)
  icoLarge.copy(dirBuffer, 0, 0, 6)

  const imageChunks = []
  let currentOffset = headerAndDirSize

  for (let i = 0; i < totalEntries; i++) {
    const sourceIco = i < 6 ? icoLarge : icoSmall
    const entryPos = 6 + i * 16
    const entryBuf = Buffer.from(sourceIco.subarray(entryPos, entryPos + 16))
    const chunkSize = entryBuf.readUInt32LE(8)
    const chunkOffset = entryBuf.readUInt32LE(12)
    const chunkData = Buffer.from(sourceIco.subarray(chunkOffset, chunkOffset + chunkSize))

    entryBuf.writeUInt32LE(currentOffset, 12)
    entryBuf.copy(dirBuffer, entryPos)
    imageChunks.push(chunkData)
    currentOffset += chunkSize
  }

  return Buffer.concat([dirBuffer, ...imageChunks], currentOffset)
}

function main() {
  fs.mkdirSync(BUILD_ICONS_DIR, { recursive: true })
  fs.mkdirSync(TRAY_OUT_DIR, { recursive: true })
  fs.mkdirSync(RENDERER_PUBLIC_DIR, { recursive: true })

  const svgA = fs.readFileSync(path.join(ICON_SVG_DIR, 'icon.svg'), 'utf8')
  const svgE = fs.readFileSync(path.join(ICON_SVG_DIR, 'icon-small.svg'), 'utf8')
  const svgTrayBlack = fs.readFileSync(path.join(ICON_SVG_DIR, 'tray.svg'), 'utf8')
  const svgTrayWhite = fs.readFileSync(path.join(ICON_SVG_DIR, 'tray-white.svg'), 'utf8')

  // 1. Small sizes (16, 32) from E (winess-A-16px.svg)
  for (const size of [16, 32]) {
    const png = renderSvgToPng(svgE, size)
    const outPath = path.join(BUILD_ICONS_DIR, `${size}x${size}.png`)
    fs.writeFileSync(outPath, png)
    console.log(`[icons] Wrote ${path.relative(ROOT_DIR, outPath)} (from E)`)

    if (size === 32) {
      const faviconPath = path.join(RENDERER_PUBLIC_DIR, 'favicon.png')
      fs.writeFileSync(faviconPath, png)
      console.log(`[icons] Wrote ${path.relative(ROOT_DIR, faviconPath)} (32px from E)`)
    }
  }

  // 2. Large sizes (48, 64, 128, 256, 512, 1024) from A (winess-A-original.svg)
  const pngBySizeA = new Map()
  for (const size of [48, 64, 128, 256, 512, 1024]) {
    const png = renderSvgToPng(svgA, size)
    pngBySizeA.set(size, png)
    const outPath = path.join(BUILD_ICONS_DIR, `${size}x${size}.png`)
    fs.writeFileSync(outPath, png)
    console.log(`[icons] Wrote ${path.relative(ROOT_DIR, outPath)} (from A)`)
  }

  // 3. build/icon.png (512px from A)
  const icon512Path = path.join(BUILD_DIR, 'icon.png')
  fs.writeFileSync(icon512Path, pngBySizeA.get(512))
  console.log(`[icons] Wrote ${path.relative(ROOT_DIR, icon512Path)} (512px from A)`)

  // 4. build/icon.icns and build/icon.ico
  const png1024A = pngBySizeA.get(1024)
  const png1024E = renderSvgToPng(svgE, 1024)

  png2icons.clearCache()
  const icnsBuffer = png2icons.createICNS(png1024A, png2icons.BICUBIC2, 0)
  if (!icnsBuffer) {
    throw new Error('Failed to generate build/icon.icns')
  }
  const icnsPath = path.join(BUILD_DIR, 'icon.icns')
  fs.writeFileSync(icnsPath, icnsBuffer)
  console.log(`[icons] Wrote ${path.relative(ROOT_DIR, icnsPath)}`)

  png2icons.clearCache()
  const icoBufferA = png2icons.createICO(png1024A, png2icons.BICUBIC2, 0, false, true)
  png2icons.clearCache()
  const icoBufferE = png2icons.createICO(png1024E, png2icons.BICUBIC2, 0, false, true)
  if (!icoBufferA || !icoBufferE) {
    throw new Error('Failed to generate build/icon.ico')
  }
  const mergedIco = mergeIcoBuffers(icoBufferA, icoBufferE)
  const icoPath = path.join(BUILD_DIR, 'icon.ico')
  fs.writeFileSync(icoPath, mergedIco)
  console.log(`[icons] Wrote ${path.relative(ROOT_DIR, icoPath)} (48..256 from A, 16..32 from E)`)

  // 5. Tray icons (16px and 32px @2x, black and white)
  const trayOutputs = [
    { file: 'tray.png', svg: svgTrayBlack, size: 16 },
    { file: 'tray@2x.png', svg: svgTrayBlack, size: 32 },
    { file: 'tray-white.png', svg: svgTrayWhite, size: 16 },
    { file: 'tray-white@2x.png', svg: svgTrayWhite, size: 32 }
  ]

  for (const item of trayOutputs) {
    const png = renderSvgToPng(item.svg, item.size)
    const outPath = path.join(TRAY_OUT_DIR, item.file)
    fs.writeFileSync(outPath, png)
    console.log(`[icons] Wrote ${path.relative(ROOT_DIR, outPath)} (${item.size}x${item.size})`)
  }
}

main()
