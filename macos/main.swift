// Finestra nativa di imgDOT: avvia il server locale e mostra l'interfaccia in una WKWebView.
import AppKit
import WebKit

let port = 4188
let base = URL(string: "http://127.0.0.1:\(port)/")!

/// Fascia trasparente in alto: sposta la finestra, che altrimenti sarebbe bloccata dalla pagina web sottostante.
final class DragStrip: NSView {
    static let height: CGFloat = 32
    weak var web: NSView?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) {
        guard event.clickCount == 2 else { window?.performDrag(with: event); return }
        // Doppio clic: rispetta la scelta fatta nelle Impostazioni di Sistema.
        switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
        case "Minimize": window?.performMiniaturize(nil)
        case "None": break
        default: window?.performZoom(nil)
        }
    }
    override func scrollWheel(with event: NSEvent) { web?.scrollWheel(with: event) }
}

/// Testi della finestra nativa. La lingua è quella scelta nell'app, o quella del Mac finché non se ne sceglie una.
enum Words {
    static let all: [String: [String: String]] = [
        "it": ["about": "Informazioni su imgDOT", "hide": "Nascondi imgDOT", "quit": "Esci da imgDOT", "file": "File", "new": "Nuova creazione", "gallery": "Galleria", "close": "Chiudi", "edit": "Modifica", "undo": "Annulla", "redo": "Ripristina", "cut": "Taglia", "copy": "Copia", "paste": "Incolla", "all": "Seleziona tutto", "window": "Finestra", "min": "Contrai", "full": "Schermo intero", "exit": "Esci",
               "noNode": "Node.js non trovato", "noNodeText": "Installa Node.js da nodejs.org, poi riapri imgDOT.", "noRoot": "Cartella di imgDOT non trovata", "noRootText": "Se l’hai spostata, esegui di nuovo macos/build.sh dalla nuova posizione.", "noStart": "imgDOT non si è avviato", "noStartText": "La porta 4188 potrebbe essere usata da un altro programma. Chiudilo e riprova."],
        "en": ["about": "About imgDOT", "hide": "Hide imgDOT", "quit": "Quit imgDOT", "file": "File", "new": "New Creation", "gallery": "Gallery", "close": "Close", "edit": "Edit", "undo": "Undo", "redo": "Redo", "cut": "Cut", "copy": "Copy", "paste": "Paste", "all": "Select All", "window": "Window", "min": "Minimize", "full": "Full Screen", "exit": "Quit",
               "noNode": "Node.js not found", "noNodeText": "Install Node.js from nodejs.org, then open imgDOT again.", "noRoot": "imgDOT folder not found", "noRootText": "If you moved it, run macos/build.sh again from its new location.", "noStart": "imgDOT didn’t start", "noStartText": "Port 4188 may be in use by another program. Close it and try again."],
        "es": ["about": "Acerca de imgDOT", "hide": "Ocultar imgDOT", "quit": "Salir de imgDOT", "file": "Archivo", "new": "Nueva creación", "gallery": "Galería", "close": "Cerrar", "edit": "Edición", "undo": "Deshacer", "redo": "Rehacer", "cut": "Cortar", "copy": "Copiar", "paste": "Pegar", "all": "Seleccionar todo", "window": "Ventana", "min": "Minimizar", "full": "Pantalla completa", "exit": "Salir",
               "noNode": "No se ha encontrado Node.js", "noNodeText": "Instala Node.js desde nodejs.org y vuelve a abrir imgDOT.", "noRoot": "No se ha encontrado la carpeta de imgDOT", "noRootText": "Si la has movido, ejecuta de nuevo macos/build.sh desde su nueva ubicación.", "noStart": "imgDOT no se ha iniciado", "noStartText": "Puede que otro programa esté usando el puerto 4188. Ciérralo e inténtalo de nuevo."],
        "fr": ["about": "À propos d’imgDOT", "hide": "Masquer imgDOT", "quit": "Quitter imgDOT", "file": "Fichier", "new": "Nouvelle création", "gallery": "Galerie", "close": "Fermer", "edit": "Édition", "undo": "Annuler", "redo": "Rétablir", "cut": "Couper", "copy": "Copier", "paste": "Coller", "all": "Tout sélectionner", "window": "Fenêtre", "min": "Placer dans le Dock", "full": "Plein écran", "exit": "Quitter",
               "noNode": "Node.js introuvable", "noNodeText": "Installez Node.js depuis nodejs.org, puis rouvrez imgDOT.", "noRoot": "Dossier d’imgDOT introuvable", "noRootText": "Si vous l’avez déplacé, relancez macos/build.sh depuis son nouvel emplacement.", "noStart": "imgDOT n’a pas démarré", "noStartText": "Le port 4188 est peut-être utilisé par un autre programme. Fermez-le et réessayez."],
        "de": ["about": "Über imgDOT", "hide": "imgDOT ausblenden", "quit": "imgDOT beenden", "file": "Ablage", "new": "Neues Bild", "gallery": "Galerie", "close": "Schließen", "edit": "Bearbeiten", "undo": "Widerrufen", "redo": "Wiederholen", "cut": "Ausschneiden", "copy": "Kopieren", "paste": "Einsetzen", "all": "Alles auswählen", "window": "Fenster", "min": "Im Dock ablegen", "full": "Vollbild", "exit": "Beenden",
               "noNode": "Node.js nicht gefunden", "noNodeText": "Installiere Node.js von nodejs.org und öffne imgDOT erneut.", "noRoot": "imgDOT-Ordner nicht gefunden", "noRootText": "Falls du ihn verschoben hast, führe macos/build.sh am neuen Ort erneut aus.", "noStart": "imgDOT wurde nicht gestartet", "noStartText": "Port 4188 wird möglicherweise von einem anderen Programm verwendet. Schließe es und versuche es erneut."],
    ]
    static var language: String {
        let wanted = [UserDefaults.standard.string(forKey: "language")].compactMap { $0 } + Locale.preferredLanguages.map { String($0.prefix(2)) }
        return wanted.first { all[$0] != nil } ?? "en"
    }
}
func t(_ key: String) -> String { Words.all[Words.language]![key]! }

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    var server: Process?
    let serverInput = Pipe()  // se l'app termina, la pipe si chiude e il server si spegne

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "imgDOTMac/1.0"
        config.mediaTypesRequiringUserActionForPlayback = []  // la splash screen suona senza aspettare un clic
        config.userContentController.add(self, name: "language")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        // Stesso fondo della pagina: nessun lampo bianco prima dell'apertura animata.
        let paper = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            ? NSColor(srgbRed: 13 / 255, green: 13 / 255, blue: 15 / 255, alpha: 1)
            : NSColor(srgbRed: 252 / 255, green: 251 / 255, blue: 249 / 255, alpha: 1) }
        web.underPageBackgroundColor = paper
        web.isHidden = true
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = "imgDOT"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = paper
        window.minSize = NSSize(width: 480, height: 560)
        let root = NSView(frame: window.contentLayoutRect)
        let strip = DragStrip()
        strip.web = web
        for view in [web!, strip] {
            view.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(view)
            NSLayoutConstraint.activate([
                view.topAnchor.constraint(equalTo: root.topAnchor),
                view.leadingAnchor.constraint(equalTo: root.leadingAnchor),
                view.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            ])
        }
        web.bottomAnchor.constraint(equalTo: root.bottomAnchor).isActive = true
        strip.heightAnchor.constraint(equalToConstant: DragStrip.height).isActive = true
        window.contentView = root
        window.center()
        window.setFrameAutosaveName("main")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        ping { running in
            if !running { self.startServer() }
            self.connect(attempts: 60)
        }
    }

    /// Controlla che sulla porta risponda davvero imgDOT.
    func ping(_ done: @escaping (Bool) -> Void) {
        var request = URLRequest(url: base.appendingPathComponent("api/status"))
        request.timeoutInterval = 1
        URLSession.shared.dataTask(with: request) { data, _, _ in
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
            DispatchQueue.main.async { done(json?["engine"] != nil) }
        }.resume()
    }

    func startServer() {
        let home = NSHomeDirectory()
        // L'app scaricabile porta tutto con sé; quella creata dai sorgenti usa la cartella del progetto e il Node installato.
        let packed = Bundle.main.resourceURL!.appendingPathComponent("app").path
        let root = FileManager.default.fileExists(atPath: packed + "/server/server.mjs") ? packed : Bundle.main.object(forInfoDictionaryKey: "ProjectRoot") as? String ?? ""
        let nodes = [Bundle.main.resourceURL!.appendingPathComponent("node").path, "/opt/homebrew/bin/node", "/usr/local/bin/node", "\(home)/.volta/bin/node"]
        guard let node = nodes.first(where: FileManager.default.isExecutableFile(atPath:)) else {
            return fail(t("noNode"), t("noNodeText"))
        }
        let script = root + "/server/server.mjs"
        guard FileManager.default.fileExists(atPath: script) else {
            return fail(t("noRoot"), t("noRootText"))
        }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [script]
        p.environment = ProcessInfo.processInfo.environment.merging(["IMGDOT_PORT": "\(port)", "IMGDOT_PARENT": "1"]) { $1 }
        p.standardInput = serverInput
        do { try p.run(); server = p } catch { fail(t("noStart"), error.localizedDescription) }
    }

    func connect(attempts: Int) {
        ping { ok in
            if ok { self.web.load(URLRequest(url: base)); return }
            guard attempts > 0 else {
                return self.fail(t("noStart"), t("noStartText"))
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self.connect(attempts: attempts - 1) }
        }
    }

    func fail(_ title: String, _ text: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.addButton(withTitle: t("exit"))
        alert.runModal()
        NSApp.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ note: Notification) { server?.terminate() }

    // MARK: Navigazione — nell'app resta solo l'interfaccia locale, i link esterni vanno al browser.
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        if url.host == base.host && url.port == base.port { return decisionHandler(.allow) }
        if url.scheme == "https" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }
    func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) { w.isHidden = false; window.makeFirstResponder(w) }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    // MARK: Scelta file e salvataggio
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        panel.allowedContentTypes = [.png, .jpeg, .webP]
        panel.beginSheetModal(for: window) { done($0 == .OK ? panel.urls : nil) }
    }
    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { return done(nil) }
            // La sostituzione è già stata confermata nel pannello; WKDownload non sovrascrive da solo.
            try? FileManager.default.removeItem(at: url)
            done(url)
        }
    }

    // MARK: Menu
    /// L'interfaccia comunica la lingua scelta: i menu la seguono subito.
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let code = message.body as? String, Words.all[code] != nil else { return }
        UserDefaults.standard.set(code, forKey: "language")
        buildMenu()
    }
    @objc func newCreation() { web.evaluateJavaScript("document.querySelector('#nav-new').click()") }
    @objc func openGallery() { web.evaluateJavaScript("document.querySelector('#nav-gallery').click()") }

    func buildMenu() {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let item = NSMenuItem(), menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            item.submenu = menu
            bar.addItem(item)
        }
        func item(_ key: String, _ s: Selector, _ k: String, _ target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: t(key), action: s, keyEquivalent: k); i.target = target; return i
        }
        add("imgDOT", [
            item("about", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
            item("hide", #selector(NSApplication.hide(_:)), "h"),
            item("quit", #selector(NSApplication.terminate(_:)), "q"),
        ])
        add(t("file"), [
            item("new", #selector(newCreation), "n", self),
            item("gallery", #selector(openGallery), "g", self), .separator(),
            item("close", #selector(NSWindow.performClose(_:)), "w"),
        ])
        add(t("edit"), [
            item("undo", Selector(("undo:")), "z"), item("redo", Selector(("redo:")), "Z"), .separator(),
            item("cut", #selector(NSText.cut(_:)), "x"), item("copy", #selector(NSText.copy(_:)), "c"),
            item("paste", #selector(NSText.paste(_:)), "v"), item("all", #selector(NSText.selectAll(_:)), "a"),
        ])
        add(t("window"), [
            item("min", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("full", #selector(NSWindow.toggleFullScreen(_:)), "f"),
        ])
        NSApp.mainMenu = bar
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
