// 用網站的 icon.svg 產生 macOS 樣式的圖示：swift icon.swift <icon.svg> <輸出.iconset>
import AppKit

let svg = NSImage(contentsOfFile: CommandLine.arguments[1])!
let out = URL(fileURLWithPath: CommandLine.arguments[2])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let px = size * scale, s = CGFloat(px) / 1024
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let box = NSRect(x: 100 * s, y: 100 * s, width: 824 * s, height: 824 * s) // Apple 圖示格線：1024 裡留 100 的邊
    NSBezierPath(roundedRect: box, xRadius: 185 * s, yRadius: 185 * s).addClip()
    svg.draw(in: box)
    try rep.representation(using: .png, properties: [:])!
      .write(to: out.appendingPathComponent("icon_\(size)x\(size)\(scale == 2 ? "@2x" : "").png"))
  }
}
