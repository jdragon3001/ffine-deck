import ActivityKit
import Capacitor
import Security
import UIKit
import WidgetKit

/// What the web part cannot do itself: the Keychain, staying awake, the widgets and the Live Activity.
@objc(DeckNative)
public class DeckNative: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DeckNative"
    public let jsName = "DeckNative"
    public let pluginMethods: [CAPPluginMethod] = ["getSecret", "setSecret", "removeSecret", "keepAwake", "setSummary", "info", "live"]
        .map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    // MARK: Keychain: on this device only, never in a backup.
    private let item: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.jacc.agentdeck", kSecAttrAccount: "pairing"]

    @objc func getSecret(_ call: CAPPluginCall) {
        var out: CFTypeRef?
        let status = SecItemCopyMatching(item.merging([kSecReturnData: true]) { $1 } as CFDictionary, &out)
        if status == errSecSuccess, let data = out as? Data, let text = String(data: data, encoding: .utf8) { return call.resolve(["value": text]) }
        if status == errSecItemNotFound { return call.resolve(["value": ""]) }
        call.reject("keychain \(status)")
    }

    @objc func setSecret(_ call: CAPPluginCall) {
        guard let value = call.getString("value"), let data = value.data(using: .utf8) else { return call.reject("value") }
        SecItemDelete(item as CFDictionary)
        let status = SecItemAdd(item.merging([kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]) { $1 } as CFDictionary, nil)
        if status == errSecSuccess { call.resolve() } else { call.reject("keychain \(status)") }
    }

    @objc func removeSecret(_ call: CAPPluginCall) {
        SecItemDelete(item as CFDictionary)
        call.resolve()
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on; call.resolve() }
    }

    @objc func info(_ call: CAPPluginCall) {
        #if DEBUG
        let env = "sandbox"
        #else
        let env = "production"
        #endif
        DispatchQueue.main.async { call.resolve(["name": UIDevice.current.name, "env": env]) }
    }

    // MARK: Widgets and Live Activity
    @objc func setSummary(_ call: CAPPluginCall) {
        guard let data = call.getString("json")?.data(using: .utf8), let next = try? JSONDecoder().decode(DeckSummary.self, from: data) else { return call.reject("json") }
        let old = DeckSummary.load()
        next.save()
        let changed = old.blocked != next.blocked || old.done != next.done || old.working != next.working || old.names != next.names || old.mac != next.mac
        if changed { WidgetCenter.shared.reloadAllTimelines() }
        Task {
            for activity in Activity<DeckActivityAttributes>.activities { await activity.update(ActivityContent(state: state(next), staleDate: nil)) }
            call.resolve()
        }
    }

    private func state(_ s: DeckSummary) -> DeckActivityAttributes.ContentState { .init(blocked: s.blocked, done: s.done, working: s.working) }
    private var tokens: Task<Void, Never>?

    @objc func live(_ call: CAPPluginCall) {
        guard call.getBool("on") ?? false else {
            tokens?.cancel()
            Task {
                for activity in Activity<DeckActivityAttributes>.activities { await activity.end(nil, dismissalPolicy: .immediate) }
                call.resolve(["on": false])
            }
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return call.resolve(["on": false]) }
        do {
            let summary = DeckSummary.load()
            let activity = try Activity<DeckActivityAttributes>.activities.first
                ?? Activity.request(attributes: DeckActivityAttributes(mac: summary.mac), content: ActivityContent(state: state(summary), staleDate: nil), pushType: .token)
            tokens?.cancel()
            tokens = Task { [weak self] in
                for await data in activity.pushTokenUpdates { self?.notifyListeners("liveToken", data: ["token": data.map { String(format: "%02x", $0) }.joined()]) }
            }
            call.resolve(["on": true])
        } catch { call.resolve(["on": false]) }
    }
}
