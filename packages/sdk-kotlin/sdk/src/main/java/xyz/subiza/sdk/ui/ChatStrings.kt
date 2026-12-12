package xyz.subiza.sdk.ui

/**
 * User-facing strings of the chat sheet, overridable per installation.
 *
 * English defaults match the React Native SDK; real localization (workspace
 * `defaultLocale`, plural rules, RTL) is a documented future scope. Every
 * string the sheet renders is here — construct a copy and pass it to
 * `SubizaChatSheet` to customize or localize at the host level.
 */
data class SubizaChatStrings(
    val composerPlaceholder: String = "Write a message",
    val sendButtonLabel: String = "Send",
    /** Shown when agents are typing but no name is available. */
    val typingFallback: String = "Support is typing…",
    /** Appended to a single agent's name: `"Aline is typing…"`. */
    val typingOneSuffix: String = " is typing…",
    val failedRetryLabel: String = "Failed — tap to retry",
    val failedToLoadLabel: String = "Could not load the conversation.",
    val retryLoadLabel: String = "Try again",
    val emptyConversationLabel: String = "No messages yet — say hello!",
    val attachmentsButtonLabel: String = "Add attachments",
    val closeButtonLabel: String = "Close",
    val onlineLabel: String = "Online",
) {
    /** Renders the typing label for the current actor set. */
    fun typingLabel(names: List<String>): String = when {
        names.isEmpty() -> typingFallback
        names.size == 1 -> "${names.first()}$typingOneSuffix"
        else -> typingFallback
    }
}
