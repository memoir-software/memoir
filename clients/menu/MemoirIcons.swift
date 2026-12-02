// Menu-bar icons (October 29, 2026): a scribe's quill writing a line while
// Memoir is still writing saves, and stars once everything is written. All
// are template images, so macOS tints them for light and dark menu bars.
import AppKit

enum Icons {
    // Every icon shares one canvas, so the menu bar doesn't shift when the
    // icon changes.
    static let size = NSSize(width: 22, height: 18)

    // Stars: everything is written.
    static let stars: NSImage = symbol("sparkles", size: 14)

    // A local job (updating a copy, drawing the orb, exporting).
    static let syncing: NSImage = symbol("arrow.triangle.2.circlepath", size: 14)

    // The quill writing its line, one frame per step, then a short hold with
    // the line complete. Frames are drawn once.
    static let scribeFrames: [NSImage] = {
        let steps = 16
        let writing = (0...steps).map { scribe(CGFloat($0) / CGFloat(steps)) }
        return writing + Array(repeating: writing.last!, count: 5)
    }()

    // Saves are waiting but nothing is processing them: the quill holds still.
    static let scribeResting: NSImage = scribe(0.55)

    // A processor is stopped, so nothing gets written until it is restarted
    // (October 29, 2026). Red and not a template, so it stays red in light
    // and dark menu bars.
    static let processorDown: NSImage = warning(size: 14)

    static func warning(size: CGFloat) -> NSImage {
        let config = NSImage.SymbolConfiguration(pointSize: size, weight: .semibold)
            .applying(NSImage.SymbolConfiguration(paletteColors: [.white, .systemRed]))
        let glyph = NSImage(systemSymbolName: "exclamationmark.triangle.fill", accessibilityDescription: "Memoir processor stopped")?.withSymbolConfiguration(config) ?? NSImage()
        let image = NSImage(size: Icons.size, flipped: false) { r in
            glyph.draw(in: NSRect(x: (r.width - glyph.size.width) / 2, y: (r.height - glyph.size.height) / 2,
                                  width: glyph.size.width, height: glyph.size.height))
            return true
        }
        image.accessibilityDescription = "Memoir processor stopped"
        return image
    }

    // The Dock icon while the window is open (2026-12-01): stars on a violet tile.
    static let appIcon: NSImage = {
        let side: CGFloat = 512
        return NSImage(size: NSSize(width: side, height: side), flipped: false) { r in
            let tile = r.insetBy(dx: 50, dy: 50)
            let path = NSBezierPath(roundedRect: tile, xRadius: 92, yRadius: 92)
            NSGradient(starting: NSColor(red: 0.56, green: 0.42, blue: 0.98, alpha: 1),
                       ending: NSColor(red: 0.29, green: 0.20, blue: 0.72, alpha: 1))?.draw(in: path, angle: -90)
            let config = NSImage.SymbolConfiguration(pointSize: 200, weight: .medium)
                .applying(NSImage.SymbolConfiguration(paletteColors: [.white]))
            if let glyph = NSImage(systemSymbolName: "sparkles", accessibilityDescription: nil)?.withSymbolConfiguration(config) {
                glyph.draw(in: NSRect(x: r.midX - glyph.size.width / 2, y: r.midY - glyph.size.height / 2,
                                      width: glyph.size.width, height: glyph.size.height))
            }
            return true
        }
    }()

    static func symbol(_ name: String, size: CGFloat) -> NSImage {
        let config = NSImage.SymbolConfiguration(pointSize: size, weight: .regular)
        let glyph = NSImage(systemSymbolName: name, accessibilityDescription: "Memoir")?.withSymbolConfiguration(config) ?? NSImage()
        let image = NSImage(size: Icons.size, flipped: false) { r in
            glyph.draw(in: NSRect(x: (r.width - glyph.size.width) / 2, y: (r.height - glyph.size.height) / 2,
                                  width: glyph.size.width, height: glyph.size.height))
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Memoir"
        return image
    }

    // `progress` (0...1) is how much of the wavy line the quill has written;
    // the nib always sits at the end of the line.
    static func scribe(_ progress: CGFloat) -> NSImage {
        let start: CGFloat = 1.2, end: CGFloat = 10.5, base: CGFloat = 3.4
        let wave = { (x: CGFloat) in base + 1.1 * sin((x - start) * 0.95) }
        let tip = start + (end - start) * progress
        let image = NSImage(size: size, flipped: false) { _ in
            NSColor.black.set()
            if progress > 0 {
                let line = NSBezierPath()
                line.lineWidth = 1.3
                line.lineCapStyle = .round
                line.lineJoinStyle = .round
                line.move(to: NSPoint(x: start, y: wave(start)))
                var x = start
                while x < tip {
                    x = min(tip, x + 0.4)
                    line.line(to: NSPoint(x: x, y: wave(x)))
                }
                line.stroke()
            }
            // The quill in its own coordinates: nib at the origin, feather
            // along +x, then turned up and to the right and scaled.
            var t = AffineTransform(translationByX: tip, byY: wave(tip))
            t.rotate(byDegrees: 56)
            t.scale(14.5)
            let vane = NSBezierPath()
            vane.move(to: NSPoint(x: 0.24, y: 0))
            vane.curve(to: NSPoint(x: 1, y: 0.06), controlPoint1: NSPoint(x: 0.4, y: 0.32), controlPoint2: NSPoint(x: 0.76, y: 0.3))
            vane.curve(to: NSPoint(x: 0.24, y: 0), controlPoint1: NSPoint(x: 0.86, y: -0.12), controlPoint2: NSPoint(x: 0.46, y: -0.15))
            vane.close()
            vane.transform(using: t)
            vane.fill()
            // The shaft, cut out of the vane, and the bare nib below it.
            let shaft = NSBezierPath()
            shaft.move(to: NSPoint(x: 0.3, y: 0.01))
            shaft.curve(to: NSPoint(x: 0.92, y: 0.05), controlPoint1: NSPoint(x: 0.55, y: 0.04), controlPoint2: NSPoint(x: 0.75, y: 0.05))
            shaft.transform(using: t)
            shaft.lineWidth = 0.75
            shaft.lineCapStyle = .round
            // Two notches in the upper vane make it read as a feather.
            let notches = NSBezierPath()
            for (from, to) in [((0.56, 0.24), (0.5, 0.13)), ((0.78, 0.2), (0.72, 0.1))] {
                notches.move(to: NSPoint(x: from.0, y: from.1 + 0.05))
                notches.line(to: NSPoint(x: to.0, y: to.1))
            }
            notches.transform(using: t)
            notches.lineWidth = 0.7
            NSGraphicsContext.current?.compositingOperation = .destinationOut
            shaft.stroke()
            notches.stroke()
            NSGraphicsContext.current?.compositingOperation = .sourceOver
            let nib = NSBezierPath()
            nib.move(to: NSPoint(x: 0, y: 0))
            nib.line(to: NSPoint(x: 0.26, y: 0))
            nib.transform(using: t)
            nib.lineWidth = 1.3
            nib.lineCapStyle = .round
            nib.stroke()
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Memoir is writing"
        return image
    }
}
