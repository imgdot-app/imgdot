// Prepara la finestra del DMG: sfondo, posizione delle icone e icona del disco.
//   dmg finestra <volume montato>      scrive l'aspetto della finestra (.DS_Store), senza passare dal Finder
//   dmg icona <file o volume> <icns>   assegna l'icona
import AppKit

let args = CommandLine.arguments
if args[1] == "icona" {
    exit(NSWorkspace.shared.setIcon(NSImage(contentsOfFile: args[3]), forFile: args[2]) ? 0 : 1)
}

let volume = URL(fileURLWithPath: args[2]), picture = volume.appendingPathComponent(".background/background.tiff")

extension Data {
    mutating func be<T: FixedWidthInteger>(_ v: T) { Swift.withUnsafeBytes(of: v.bigEndian) { append(contentsOf: $0) } }
}

/// Il Finder ritrova lo sfondo con un alias: lo crea il sistema, con funzioni che Swift non espone direttamente.
func alias(_ path: String) -> Data {
    let lib = dlopen("/System/Library/Frameworks/CoreServices.framework/CoreServices", RTLD_NOW)
    typealias MakeRef = @convention(c) (UnsafePointer<CChar>, UnsafeMutableRawPointer, UnsafeMutablePointer<UInt8>?) -> Int32
    typealias NewAlias = @convention(c) (UnsafeRawPointer?, UnsafeRawPointer, UnsafeMutablePointer<UnsafeMutablePointer<UnsafeMutableRawPointer?>?>) -> Int16
    typealias Size = @convention(c) (UnsafeMutablePointer<UnsafeMutableRawPointer?>) -> Int
    let makeRef = unsafeBitCast(dlsym(lib, "FSPathMakeRef"), to: MakeRef.self), newAlias = unsafeBitCast(dlsym(lib, "FSNewAlias"), to: NewAlias.self)
    let size = unsafeBitCast(dlsym(lib, "GetAliasSize"), to: Size.self)
    var ref = [UInt8](repeating: 0, count: 80), handle: UnsafeMutablePointer<UnsafeMutableRawPointer?>?
    precondition(makeRef(path, &ref, nil) == 0 && newAlias(nil, ref, &handle) == 0, "alias non creato")
    return Data(bytes: handle!.pointee!, count: size(handle!))
}
func plist(_ v: [String: Any]) -> Data { try! PropertyListSerialization.data(fromPropertyList: v, format: .binary, options: 0) }

/// Una voce del .DS_Store: nome del file, codice della proprietà, valore.
struct Entry { let name: String, code: String, type: String, value: Data }
func blob(_ d: Data) -> Data { var o = Data(); o.be(UInt32(d.count)); o.append(d); return o }
func place(_ name: String, _ x: Int, _ y: Int) -> Entry {
    var d = Data(); d.be(UInt32(x)); d.be(UInt32(y)); d.be(UInt32.max); d.be(UInt32(0xffff0000))
    return Entry(name: name, code: "Iloc", type: "blob", value: blob(d))
}

let window = NSSize(width: 660, height: 468) // 440 di sfondo più la barra del titolo
var entries = [
    Entry(name: ".", code: "bwsp", type: "blob", value: blob(plist([
        "WindowBounds": "{{360, 240}, {\(Int(window.width)), \(Int(window.height))}}", "ShowToolbar": false, "ShowSidebar": false, "ShowStatusBar": false,
        "ShowPathbar": false, "ShowTabView": false, "ContainerShowSidebar": false, "PreviewPaneVisibility": false, "SidebarWidth": 0,
    ]))),
    Entry(name: ".", code: "icvp", type: "blob", value: blob(plist([
        "viewOptionsVersion": 1, "backgroundType": 2, "backgroundImageAlias": alias(picture.path), "backgroundColorRed": 1.0, "backgroundColorGreen": 1.0,
        "backgroundColorBlue": 1.0, "arrangeBy": "none", "iconSize": 128.0, "textSize": 13.0, "gridSpacing": 100.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0,
        "labelOnBottom": true, "showIconPreview": true, "showItemInfo": false, "scrollPositionX": 0.0, "scrollPositionY": 0.0,
    ]))),
    Entry(name: ".", code: "pBBk", type: "blob", value: blob(try! picture.bookmarkData())),
    Entry(name: ".", code: "vSrn", type: "long", value: { var d = Data(); d.be(UInt32(1)); return d }()),
    place("imgDOT.app", 180, 214), place("Applications", 480, 214),
    // Per chi mostra i file nascosti: restano fuori dalla parte visibile.
    place(".background", 180, 900), place(".VolumeIcon.icns", 480, 900), place(".DS_Store", 330, 900), place(".fseventsd", 330, 1100),
]
// Il Finder cerca per nome (senza maiuscole) e poi per codice: l'ordine conta.
entries.sort { ($0.name.lowercased(), $0.code) < ($1.name.lowercased(), $1.code) }

// Il file è un piccolo archivio a blocchi con un indice ad albero; qui basta una sola foglia.
var leaf = Data(); leaf.be(UInt32(0)); leaf.be(UInt32(entries.count))
for e in entries {
    let name = Array(e.name.utf16)
    leaf.be(UInt32(name.count)); name.forEach { leaf.be($0) }
    leaf.append(e.code.data(using: .ascii)!); leaf.append(e.type.data(using: .ascii)!); leaf.append(e.value)
}
// Blocchi in ordine di grandezza, ognuno allineato alla propria misura (potenze di due): 1 = superblocco, 0 = radice, 2 = foglia.
let leafBits = max(12, (32 - 0) - (UInt32(leaf.count - 1)).leadingZeroBitCount)
precondition(leafBits <= 16, "troppi dati per una sola foglia")
let rootAt = 2048, superAt = 32, leafAt = 1 << leafBits
var tree = Data(); for v in [2, 0, entries.count, 1, 0x1000] { tree.be(UInt32(v)) }
var root = Data()
root.be(UInt32(3)); root.be(UInt32(0))
for v in [rootAt | 11, superAt | 5, leafAt | leafBits] { root.be(UInt32(v)) }
for _ in 3..<256 { root.be(UInt32(0)) }
root.be(UInt32(1)); root.append(4); root.append("DSDB".data(using: .ascii)!); root.be(UInt32(1))
// Spazi liberi, come li tiene il sistema: per ogni grandezza, gli indirizzi non occupati.
var free = [Int: [Int]]()
func split(_ at: Int, _ bits: Int) {
    let used = [(superAt, 5), (rootAt, 11), (leafAt, leafBits)]
    if used.contains(where: { $0.0 == at && $0.1 == bits }) { return }
    let size = 1 << bits
    if !used.contains(where: { $0.0 < at + size && at < $0.0 + (1 << $0.1) }) && !(at == 0 && bits > 5) { free[bits, default: []].append(at); return }
    if bits == 5 { return } // i primi 32 byte sono l'intestazione
    split(at, bits - 1); split(at + size / 2, bits - 1)
}
split(0, 31)
for bits in 0..<32 { let l = free[bits] ?? []; root.be(UInt32(l.count)); l.forEach { root.be(UInt32($0)) } }
precondition(root.count <= 2048)

var file = Data(count: 4 + leafAt + (1 << leafBits))
func put(_ d: Data, _ at: Int) { file.replaceSubrange(at..<at + d.count, with: d) }
var head = Data(); head.be(UInt32(1)); head.append("Bud1".data(using: .ascii)!)
for v in [rootAt, 2048, rootAt] { head.be(UInt32(v)) }
for v in [0x100c, 0x87, 0x200b, 0] { head.be(UInt32(v)) }
put(head, 0); put(tree, 4 + superAt); put(root, 4 + rootAt); put(leaf, 4 + leafAt)
try! file.write(to: volume.appendingPathComponent(".DS_Store"))
