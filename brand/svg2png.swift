// Converte un SVG in PNG: svg2png ingresso.svg uscita.png larghezza altezza [punti per pollice]
import AppKit
let a = CommandLine.arguments, w = Int(a[3])!, h = Int(a[4])!, dpi = a.count > 5 ? Double(a[5])! : 72
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
                           hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSImage(contentsOfFile: a[1])!.draw(in: NSRect(x: 0, y: 0, width: w, height: h))
NSGraphicsContext.current?.flushGraphics()
rep.size = NSSize(width: Double(w) * 72 / dpi, height: Double(h) * 72 / dpi)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[2]))
