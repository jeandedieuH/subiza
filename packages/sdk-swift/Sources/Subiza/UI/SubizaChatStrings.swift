import Foundation

/// User-facing strings of the chat sheet, overridable per installation.
///
/// English defaults match the React Native SDK; real localization (workspace
/// `defaultLocale`, plural rules, RTL) is a documented future scope. Every
/// string the sheet renders is here — construct a copy and pass it to
/// `SubizaChatSheet` to customize or localize at the host level.
public struct SubizaChatStrings: Sendable {
    public var composerPlaceholder: String = "Write a message"
    public var sendButtonLabel: String = "Send"
    /// Shown when agents are typing but no name is available.
    public var typingFallback: String = "Support is typing…"
    /// Appended to a single agent's name: `"Aline is typing…"`.
    public var typingOneSuffix: String = " is typing…"
    public var failedRetryLabel: String = "Failed — tap to retry"
    public var failedToLoadLabel: String = "Could not load the conversation."
    public var retryLoadLabel: String = "Try again"
    public var emptyConversationLabel: String = "No messages yet — say hello!"
    public var attachmentsButtonLabel: String = "Add attachments"
    public var closeButtonLabel: String = "Close"
    public var onlineLabel: String = "Online"

    public init() {}

    /// Renders the typing label for the current actor set.
    public func typingLabel(names: [String]) -> String {
        if names.isEmpty { return typingFallback }
        if names.count == 1 { return "\(names[0])\(typingOneSuffix)" }
        return typingFallback
    }
}
