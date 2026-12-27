// Lexora 的 Mac 版：用系統內建的 WebKit 開啟正式網站，帳號與筆記和網頁版相同。
// 網站更新後，這裡重新整理就是新版，不用重新安裝。
import AppKit
import AVFoundation
import WebKit

let info = Bundle.main.infoDictionary ?? [:]
let appName = info["CFBundleName"] as? String ?? "Lexora"
let home = URL(string: info["LexoraURL"] as! String)!

/// 選單等原生文字跟著系統語言；網頁內容的語言由網站自己決定
func t(_ zh: String, _ en: String, _ ja: String) -> String {
  let lang = Locale.preferredLanguages.first ?? "en"
  return lang.hasPrefix("zh") ? zh : lang.hasPrefix("ja") ? ja : en
}

func sameOrigin(_ url: URL) -> Bool { url.scheme == home.scheme && url.host == home.host && url.port == home.port }

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  var window: NSWindow!
  var web: WKWebView!
  var offline: NSView!

  func applicationDidFinishLaunching(_ note: Notification) {
    NSApp.mainMenu = menu()
    web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = true
    web.underPageBackgroundColor = NSColor(srgbRed: 0.98, green: 0.988, blue: 0.996, alpha: 1)

    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
                      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = appName
    window.appearance = NSAppearance(named: .aqua) // 網站只有淺色
    window.backgroundColor = web.underPageBackgroundColor
    window.titlebarAppearsTransparent = true
    window.minSize = NSSize(width: 380, height: 560)
    window.isReleasedWhenClosed = false
    window.contentView = web
    window.center()
    window.setFrameAutosaveName("main")

    offline = offlineView()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    web.load(URLRequest(url: home))
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
  func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

  // MARK: 連不上網站

  func offlineView() -> NSView {
    let title = NSTextField(labelWithString: t("目前連不上 \(appName)", "Can’t reach \(appName)", "\(appName) に接続できません"))
    title.font = .systemFont(ofSize: 20, weight: .semibold)
    let hint = NSTextField(labelWithString: t("請確認網路連線，再試一次。", "Check your internet connection and try again.", "ネットワーク接続を確認して、もう一度お試しください。"))
    hint.textColor = .secondaryLabelColor
    let retry = NSButton(title: t("再試一次", "Try Again", "再試行"), target: self, action: #selector(reload))
    retry.keyEquivalent = "\r"
    let stack = NSStackView(views: [title, hint, retry])
    stack.orientation = .vertical
    stack.spacing = 12
    stack.translatesAutoresizingMaskIntoConstraints = false
    let box = NSBox()
    box.boxType = .custom
    box.borderWidth = 0
    box.fillColor = web.underPageBackgroundColor
    box.contentView!.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.centerXAnchor.constraint(equalTo: box.contentView!.centerXAnchor),
      stack.centerYAnchor.constraint(equalTo: box.contentView!.centerYAnchor),
    ])
    return box
  }
  func showOffline() {
    offline.frame = web.bounds
    offline.autoresizingMask = [.width, .height]
    web.addSubview(offline)
  }
  @objc func reload() {
    // 第一次載入就失敗時還沒有網址，不能用 reload
    if let url = web.url, sameOrigin(url) { web.reload() } else { web.load(URLRequest(url: home)) }
  }
  func webView(_ w: WKWebView, didCommit n: WKNavigation!) { offline.removeFromSuperview() }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError error: Error) {
    let e = error as NSError
    // 轉成下載或被新的導覽取代，不算失敗
    if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
    showOffline()
  }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { reload() }

  // MARK: 連結與下載

  func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url else { return decisionHandler(.cancel) }
    if action.targetFrame?.isMainFrame ?? true, !sameOrigin(url), url.scheme != "about", url.scheme != "blob" {
      openOutside(url)
      return decisionHandler(.cancel)
    }
    decisionHandler(action.shouldPerformDownload ? .download : .allow)
  }
  func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    let http = r.response as? HTTPURLResponse
    if r.isForMainFrame, let http, http.statusCode >= 500 { // 網站主機或 Tunnel 沒有回應
      showOffline()
      return decisionHandler(.cancel)
    }
    let attachment = http?.value(forHTTPHeaderField: "content-disposition")?.lowercased().hasPrefix("attachment") ?? false
    decisionHandler(attachment || !r.canShowMIMEType ? .download : .allow)
  }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url { if sameOrigin(url) { web.load(action.request) } else { openOutside(url) } }
    return nil
  }
  func openOutside(_ url: URL) {
    if ["https", "http", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
  }
  func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
  func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
  func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = name
    panel.beginSheetModal(for: window) { answer in
      guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
      try? FileManager.default.removeItem(at: url) // 使用者已在面板確認取代；WebKit 不會覆寫既有檔案
      completionHandler(url)
    }
  }
  func download(_ d: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    if (error as NSError).code == NSURLErrorCancelled { return }
    let a = NSAlert(error: error)
    a.beginSheetModal(for: window)
  }

  // MARK: 網頁的對話框、檔案與麥克風

  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
    ask(m, cancel: false) { _ in completionHandler() }
  }
  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    ask(m, cancel: true, completionHandler)
  }
  func ask(_ message: String, cancel: Bool, _ done: @escaping (Bool) -> Void) {
    let a = NSAlert()
    a.messageText = message
    a.addButton(withTitle: t("確定", "OK", "OK"))
    if cancel { a.addButton(withTitle: t("取消", "Cancel", "キャンセル")) }
    a.beginSheetModal(for: window) { done($0 == .alertFirstButtonReturn) }
  }
  func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = p.allowsMultipleSelection
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }
  func isHome(_ o: WKSecurityOrigin) -> Bool { o.protocol == home.scheme && o.host == home.host }
  /// 只有自己的網站可以錄音；macOS 仍會在第一次使用時詢問使用者
  func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(isHome(o) && type == .microphone ? .grant : .deny)
  }
  /// 網頁的語音辨識（webkitSpeechRecognition）。WebKit 沒有公開這個 delegate；
  /// 哪天它不再被呼叫，WebKit 會改成自己跳出詢問，功能仍可使用。
  @objc(_webView:requestSpeechRecognitionPermissionForOrigin:decisionHandler:)
  func speechPermission(_ w: WKWebView, origin o: WKSecurityOrigin, decisionHandler: @escaping (Bool) -> Void) {
    decisionHandler(isHome(o))
  }

  // MARK: 選單

  @objc func goHome() { web.load(URLRequest(url: home)) }
  @objc func zoomIn() { web.pageZoom = min(web.pageZoom + 0.1, 2) }
  @objc func zoomOut() { web.pageZoom = max(web.pageZoom - 0.1, 0.5) }
  @objc func zoomReset() { web.pageZoom = 1 }

  func menu() -> NSMenu {
    let bar = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
      let m = NSMenu(title: title)
      items.forEach(m.addItem)
      let holder = NSMenuItem()
      holder.submenu = m
      bar.addItem(holder)
      return m
    }
    func item(_ title: String, _ action: Selector, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, mine: Bool = false) -> NSMenuItem {
      let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
      i.keyEquivalentModifierMask = mods
      if mine { i.target = self }
      return i
    }
    _ = add(appName, [
      item(t("關於 \(appName)", "About \(appName)", "\(appName) について"), #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
      .separator(),
      item(t("隱藏 \(appName)", "Hide \(appName)", "\(appName) を隠す"), #selector(NSApplication.hide(_:)), "h"),
      item(t("隱藏其他", "Hide Others", "ほかを隠す"), #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
      .separator(),
      item(t("結束 \(appName)", "Quit \(appName)", "\(appName) を終了"), #selector(NSApplication.terminate(_:)), "q"),
    ])
    _ = add(t("編輯", "Edit", "編集"), [
      item(t("還原", "Undo", "取り消す"), Selector(("undo:")), "z"),
      item(t("重做", "Redo", "やり直す"), Selector(("redo:")), "z", [.command, .shift]),
      .separator(),
      item(t("剪下", "Cut", "カット"), #selector(NSText.cut(_:)), "x"),
      item(t("拷貝", "Copy", "コピー"), #selector(NSText.copy(_:)), "c"),
      item(t("貼上", "Paste", "ペースト"), #selector(NSText.paste(_:)), "v"),
      item(t("全選", "Select All", "すべてを選択"), #selector(NSText.selectAll(_:)), "a"),
    ])
    _ = add(t("顯示方式", "View", "表示"), [
      item(t("回首頁", "Home", "ホーム"), #selector(goHome), "h", [.command, .shift], mine: true),
      item(t("上一頁", "Back", "戻る"), #selector(WKWebView.goBack(_:)), "["),
      item(t("下一頁", "Forward", "進む"), #selector(WKWebView.goForward(_:)), "]"),
      item(t("重新載入", "Reload", "再読み込み"), #selector(reload), "r", mine: true),
      .separator(),
      item(t("放大", "Zoom In", "拡大"), #selector(zoomIn), "=", mine: true),
      item(t("縮小", "Zoom Out", "縮小"), #selector(zoomOut), "-", mine: true),
      item(t("實際大小", "Actual Size", "実際のサイズ"), #selector(zoomReset), "0", mine: true),
      .separator(),
      item(t("全螢幕", "Toggle Full Screen", "フルスクリーン"), #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
    ])
    NSApp.windowsMenu = add(t("視窗", "Window", "ウインドウ"), [
      item(t("縮到最小", "Minimize", "しまう"), #selector(NSWindow.performMiniaturize(_:)), "m"),
      item(t("關閉", "Close", "閉じる"), #selector(NSWindow.performClose(_:)), "w"),
    ])
    return bar
  }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
