/// User-facing strings of the chat sheet, overridable per installation.
///
/// English defaults match the React Native SDK; real localization (workspace
/// `defaultLocale`, plural rules, RTL) is a documented future scope. Every
/// string the sheet renders is here — construct once and pass to
/// `SubizaChatSheet` to customize or localize at the host level.
library;

/// Immutable string bundle with copy semantics.
class SubizaChatStrings {
  const SubizaChatStrings({
    this.composerPlaceholder = 'Write a message',
    this.sendButtonLabel = 'Send',
    this.typingFallback = 'Support is typing…',
    this.typingOneSuffix = ' is typing…',
    this.failedRetryLabel = 'Failed — tap to retry',
    this.failedToLoadLabel = 'Could not load the conversation.',
    this.retryLoadLabel = 'Try again',
    this.emptyConversationLabel = 'No messages yet — say hello!',
    this.attachmentsButtonLabel = 'Add attachments',
    this.closeButtonLabel = 'Close',
    this.onlineLabel = 'Online',
    this.offlineLabel = 'Offline',
  });

  final String composerPlaceholder;
  final String sendButtonLabel;

  /// Shown when agents are typing but no name is available.
  final String typingFallback;

  /// Appended to a single agent's name: `"Aline is typing…"`.
  final String typingOneSuffix;
  final String failedRetryLabel;
  final String failedToLoadLabel;
  final String retryLoadLabel;
  final String emptyConversationLabel;
  final String attachmentsButtonLabel;
  final String closeButtonLabel;
  final String onlineLabel;
  final String offlineLabel;

  /// Renders the typing label for the current actor set (PROTOCOL.md §6.5 —
  /// only agent actors reach this point).
  String typingLabel(List<String> names) {
    if (names.isEmpty) return typingFallback;
    if (names.length == 1) return '${names.first}$typingOneSuffix';
    return typingFallback;
  }

  SubizaChatStrings copyWith({
    String? composerPlaceholder,
    String? sendButtonLabel,
    String? typingFallback,
    String? typingOneSuffix,
    String? failedRetryLabel,
    String? failedToLoadLabel,
    String? retryLoadLabel,
    String? emptyConversationLabel,
    String? attachmentsButtonLabel,
    String? closeButtonLabel,
    String? onlineLabel,
    String? offlineLabel,
  }) {
    return SubizaChatStrings(
      composerPlaceholder: composerPlaceholder ?? this.composerPlaceholder,
      sendButtonLabel: sendButtonLabel ?? this.sendButtonLabel,
      typingFallback: typingFallback ?? this.typingFallback,
      typingOneSuffix: typingOneSuffix ?? this.typingOneSuffix,
      failedRetryLabel: failedRetryLabel ?? this.failedRetryLabel,
      failedToLoadLabel: failedToLoadLabel ?? this.failedToLoadLabel,
      retryLoadLabel: retryLoadLabel ?? this.retryLoadLabel,
      emptyConversationLabel: emptyConversationLabel ?? this.emptyConversationLabel,
      attachmentsButtonLabel: attachmentsButtonLabel ?? this.attachmentsButtonLabel,
      closeButtonLabel: closeButtonLabel ?? this.closeButtonLabel,
      onlineLabel: onlineLabel ?? this.onlineLabel,
      offlineLabel: offlineLabel ?? this.offlineLabel,
    );
  }
}
