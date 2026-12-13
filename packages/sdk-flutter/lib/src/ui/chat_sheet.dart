/// The drop-in native chat UI — a behavioral port of the React Native SDK's
/// chat sheet: realtime message list with polling fallback, optimistic sends
/// with tap-to-retry, typing indicators in both directions, read receipts,
/// and delivery ticks. All protocol logic lives in the headless controller;
/// this widget is only composition and rendering.
///
/// Built on `package:flutter/widgets.dart` alone — no Material dependency —
/// so the sheet embeds in any app regardless of design system. Visual choices
/// deliberately mirror the RN sheet.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:subiza/src/conversation.dart';
import 'package:subiza/src/session.dart';
import 'package:subiza/src/transport.dart' show SubizaAttachmentUpload;
import 'package:subiza/src/types.dart';
import 'package:subiza/src/ui/brand_contrast.dart';
import 'package:subiza/src/ui/chat_strings.dart';

/// Files the host app picked through its own attachment UI. The sheet uploads
/// them through the session's attachment endpoint on send.
typedef SubizaAttachmentPicker = Future<List<SubizaAttachmentUpload>> Function();

/// Delivery indicator semantics, identical to the RN reference: local echoes
/// first, then contact-authored read/delivered/sent states. Agent messages
/// carry no indicator.
({String text, bool read})? _deliveryIndicator(SubizaControllerMessage message) {
  if (message.localState == 'pending') return (text: '…', read: false);
  if (message.localState == 'failed') return (text: '!', read: false);
  if (message.actorType != SubizaActorType.contact) return null;
  if (message.deliveryStatus == SubizaDeliveryStatus.read || message.readAt != null) {
    return (text: '✓✓', read: true);
  }
  if (message.deliveryStatus == SubizaDeliveryStatus.delivered) {
    return (text: '✓✓', read: false);
  }
  return (text: '✓', read: false);
}

/// Native chat sheet driven by a [SubizaSession]'s conversation controller.
///
/// Embed it directly (inside your own modal, page, or bottom sheet) or present
/// it modally with [showSubizaChatSheet]. The sheet owns its controller for
/// its lifetime and destroys it on unmount — matching the RN lifecycle.
class SubizaChatSheet extends StatefulWidget {
  const SubizaChatSheet({
    required this.session,
    this.conversationId,
    this.pinEmptyConversation = false,
    this.brandColor,
    this.strings = const SubizaChatStrings(),
    this.onClose,
    this.onPickAttachments,
    super.key,
  });

  final SubizaSession session;

  /// Pins the sheet to a specific conversation; omit to follow the session's
  /// current one (the common single-inbox case).
  final String? conversationId;

  /// When true with no conversationId, pins "no conversation yet" instead of
  /// following the session — the first send creates a fresh conversation.
  final bool pinEmptyConversation;

  /// Brand surface color for contact bubbles and the send button; defaults to
  /// the platform-wide brand fallback. The foreground is contrast-resolved.
  final Color? brandColor;

  /// Override bundle for every user-facing string.
  final SubizaChatStrings strings;

  /// Close affordance callback; the modal presenter wires dismissal into it.
  final VoidCallback? onClose;

  /// Host-provided attachment picker hook. When null, no attach button shows.
  final SubizaAttachmentPicker? onPickAttachments;

  @override
  State<SubizaChatSheet> createState() => _SubizaChatSheetState();
}

class _SubizaChatSheetState extends State<SubizaChatSheet> {
  late SubizaConversationController _controller;
  late SubizaConversationState _state;
  StreamSubscription<SubizaConversationState>? _subscription;
  final TextEditingController _draftController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final FocusNode _composerFocus = FocusNode();
  final List<({String id, String name})> _pendingUploads = [];
  bool _attaching = false;
  String? _pickError;

  Color get _brand => widget.brandColor ?? defaultBrandColor;
  Color get _brandForeground => brandForeground(_brand);

  @override
  void initState() {
    super.initState();
    _createController();
  }

  void _createController() {
    _controller = widget.session.conversation(
      conversationId: widget.conversationId,
      pinNull: widget.pinEmptyConversation,
    );
    _state = _controller.state;
    _subscription = _controller.stream.listen((state) {
      if (!mounted) return;
      final previousSupportSeq = _newestSupportSeq(_state);
      final previousCount = _state.messages.length;
      setState(() => _state = state);
      if (state.messages.length > previousCount) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted && _scrollController.hasClients) {
            unawaited(
              _scrollController.animateTo(
                _scrollController.position.maxScrollExtent,
                duration: const Duration(milliseconds: 180),
                curve: Curves.easeOut,
              ),
            );
          }
        });
      }
      // Read receipts fire only while the sheet is visible — reading is a user
      // action, not a network event. New support messages arriving while open
      // re-trigger through the seq comparison.
      if (_newestSupportSeq(state) > previousSupportSeq) {
        _controller.markRead();
      }
    });
    // Initial read receipt for whatever is already loaded.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _controller.markRead();
    });
  }

  int _newestSupportSeq(SubizaConversationState state) {
    var max = 0;
    for (final message in state.messages) {
      if (message.localState == null &&
          message.actorType != SubizaActorType.contact &&
          message.seqNum > max) {
        max = message.seqNum;
      }
    }
    return max;
  }

  @override
  void didUpdateWidget(SubizaChatSheet oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.session, widget.session) ||
        oldWidget.conversationId != widget.conversationId ||
        oldWidget.pinEmptyConversation != widget.pinEmptyConversation) {
      // A session/conversation change means a different chat entirely — tear
      // down and rebind, never reuse the old controller's state machine.
      unawaited(_subscription?.cancel());
      _controller.destroy();
      _createController();
    }
  }

  @override
  void dispose() {
    // Closing the sheet ends any in-flight typing notification.
    _controller.setTyping(false);
    unawaited(_subscription?.cancel());
    _controller.destroy();
    _draftController.dispose();
    _scrollController.dispose();
    _composerFocus.dispose();
    super.dispose();
  }

  void _updateDraft() {
    // Draft text drives the outbound typing edge trigger; the controller's 3s
    // idle timer handles the stop.
    _controller.setTyping(_draftController.text.trim().isNotEmpty);
    setState(() {}); // placeholder visibility + send-enabled state
  }

  Future<void> _pickAttachments() async {
    final picker = widget.onPickAttachments;
    if (picker == null || _attaching) return;
    setState(() {
      _attaching = true;
      _pickError = null;
    });
    try {
      final files = await picker();
      for (final file in files) {
        final attachment = await widget.session.uploadAttachment(file);
        if (!mounted) return;
        setState(() => _pendingUploads.add((id: attachment.id, name: file.filename)));
      }
    } on Object catch (error) {
      if (mounted) setState(() => _pickError = error.toString());
    } finally {
      if (mounted) setState(() => _attaching = false);
    }
  }

  Future<void> _send() async {
    final bodyMarkdown = _draftController.text.trim();
    final attachmentIds = _pendingUploads.map((upload) => upload.id).toList();
    if ((bodyMarkdown.isEmpty && attachmentIds.isEmpty) || _state.sending) return;
    setState(() => _pickError = null);
    await _controller.send(
      bodyMarkdown: bodyMarkdown.isEmpty ? '(attachment)' : bodyMarkdown,
      attachmentIds: attachmentIds.isEmpty ? null : attachmentIds,
    );
    if (!mounted) return;
    if (_controller.state.error == null) {
      _draftController.clear();
      setState(() => _pendingUploads.clear());
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = widget.strings;
    return Column(
      children: [
        _buildHeader(strings),
        Expanded(child: _buildBody(strings)),
        _buildTypingLabel(strings),
        _buildErrorLabel(),
        _buildComposer(strings),
      ],
    );
  }

  Widget _buildHeader(SubizaChatStrings strings) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: Color(0xFFE5E7EB))),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Support',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Color(0xFF111827)),
              ),
              if (_state.supportOnline)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Text(
                    strings.onlineLabel,
                    style: const TextStyle(fontSize: 12, color: Color(0xFF059669)),
                  ),
                ),
            ],
          ),
          if (widget.onClose != null)
            Semantics(
              button: true,
              label: strings.closeButtonLabel,
              child: GestureDetector(
                onTap: widget.onClose,
                behavior: HitTestBehavior.opaque,
                child: Padding(
                  padding: const EdgeInsets.all(8),
                  child: Text(
                    '×',
                    semanticsLabel: strings.closeButtonLabel,
                    style: const TextStyle(fontSize: 30, height: 1, color: Color(0xFF6B7280)),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildBody(SubizaChatStrings strings) {
    if (_state.status == 'error' && _state.messages.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(strings.failedToLoadLabel, style: const TextStyle(color: Color(0xFF6B7280))),
            const SizedBox(height: 8),
            Semantics(
              button: true,
              label: strings.retryLoadLabel,
              child: GestureDetector(
                onTap: () => unawaited(_controller.refresh()),
                child: Text(
                  strings.retryLoadLabel,
                  style: TextStyle(color: _brand, fontWeight: FontWeight.w700),
                ),
              ),
            ),
          ],
        ),
      );
    }
    if (_state.messages.isEmpty && _state.status == 'ready') {
      return Center(
        child: Text(strings.emptyConversationLabel, style: const TextStyle(color: Color(0xFF9CA3AF))),
      );
    }
    return ListView.builder(
      controller: _scrollController,
      padding: const EdgeInsets.all(12),
      itemCount: _state.messages.length,
      itemBuilder: (context, index) => _buildMessage(_state.messages[index], strings),
    );
  }

  Widget _buildMessage(SubizaControllerMessage message, SubizaChatStrings strings) {
    final isContact = message.actorType == SubizaActorType.contact;
    final indicator = _deliveryIndicator(message);
    final failed = message.localState == 'failed';
    final pending = message.localState == 'pending';

    final bubble = Align(
      alignment: isContact ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.all(10),
        constraints: const BoxConstraints(maxWidth: 300),
        decoration: BoxDecoration(
          color: isContact ? _brand : const Color(0xFFF3F4F6),
          borderRadius: BorderRadius.circular(16),
          border: failed ? Border.all(color: const Color(0xFFFCA5A5)) : null,
        ),
        child: Opacity(
          opacity: pending ? 0.6 : (failed ? 0.85 : 1),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (message.actorName != null && message.actorName!.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    message.actorName!,
                    style: TextStyle(
                      fontSize: 11,
                      color: isContact ? _brandForeground : const Color(0xFF6B7280),
                    ),
                  ),
                ),
              Text(
                message.bodyMarkdown,
                style: TextStyle(
                  fontSize: 15,
                  color: isContact ? _brandForeground : const Color(0xFF111827),
                ),
              ),
              for (final attachment in message.attachments)
                Padding(
                  padding: const EdgeInsets.only(top: 5),
                  child: Text(
                    'Attachment: ${attachment.filename}',
                    style: TextStyle(
                      fontSize: 12,
                      decoration: TextDecoration.underline,
                      color: isContact ? _brandForeground : const Color(0xFF111827),
                    ),
                  ),
                ),
              Row(
                mainAxisSize: MainAxisSize.min,
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  if (failed)
                    Text(
                      strings.failedRetryLabel,
                      style: const TextStyle(fontSize: 10, color: Color(0xFFDC2626)),
                    )
                  else if (indicator != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text(
                        indicator.text,
                        style: TextStyle(
                          fontSize: 10,
                          color: isContact ? _brandForeground : const Color(0xFF6B7280),
                          fontWeight: indicator.read ? FontWeight.w700 : FontWeight.w400,
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );

    if (!failed) return bubble;
    return Semantics(
      button: true,
      label: strings.failedRetryLabel,
      child: GestureDetector(
        onTap: () {
          final localId = message.localId;
          if (localId != null) unawaited(_controller.retryLocal(localId));
        },
        child: bubble,
      ),
    );
  }

  Widget _buildTypingLabel(SubizaChatStrings strings) {
    if (_state.typingActors.isEmpty) return const SizedBox.shrink();
    final names = [
      for (final actor in _state.typingActors)
        if (actor.name.isNotEmpty) actor.name,
    ];
    return Container(
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.only(left: 14, right: 14, bottom: 4),
      child: Text(
        strings.typingLabel(names),
        style: const TextStyle(fontSize: 12, color: Color(0xFF6B7280), fontStyle: FontStyle.italic),
      ),
    );
  }

  Widget _buildErrorLabel() {
    final error = _pickError ?? (_state.status == 'error' ? null : _state.error);
    if (error == null || error.isEmpty) return const SizedBox.shrink();
    return Container(
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.only(left: 14, right: 14, bottom: 6),
      child: Text(error, style: const TextStyle(fontSize: 12, color: Color(0xFFDC2626))),
    );
  }

  Widget _buildComposer(SubizaChatStrings strings) {
    final hasDraft = _draftController.text.trim().isNotEmpty;
    final canSend = (hasDraft || _pendingUploads.isNotEmpty) && !_state.sending;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: Color(0xFFE5E7EB))),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (widget.onPickAttachments != null) ...[
            Semantics(
              button: true,
              label: strings.attachmentsButtonLabel,
              child: GestureDetector(
                onTap: _attaching ? null : _pickAttachments,
                child: Container(
                  width: 40,
                  height: 42,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    border: Border.all(color: const Color(0xFFD1D5DB)),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _pendingUploads.isNotEmpty ? '+${_pendingUploads.length}' : '+',
                    semanticsLabel: strings.attachmentsButtonLabel,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: Color(0xFF374151)),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
          ],
          Expanded(
            child: Container(
              constraints: const BoxConstraints(minHeight: 42, maxHeight: 110),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                border: Border.all(color: const Color(0xFFD1D5DB)),
                borderRadius: BorderRadius.circular(12),
              ),
              // EditableText has no placeholder affordance; the Stack overlay
              // is the idiomatic widgets-layer solution.
              child: Stack(
                children: [
                  if (_draftController.text.isEmpty)
                    IgnorePointer(
                      child: Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          strings.composerPlaceholder,
                          style: const TextStyle(fontSize: 15, color: Color(0xFF9CA3AF)),
                        ),
                      ),
                    ),
                  EditableText(
                    controller: _draftController,
                    focusNode: _composerFocus,
                    onChanged: (_) => _updateDraft(),
                    maxLines: null,
                    style: const TextStyle(fontSize: 15, color: Color(0xFF111827)),
                    cursorColor: _brand,
                    backgroundCursorColor: const Color(0xFFD1D5DB),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 8),
          Semantics(
            button: true,
            label: strings.sendButtonLabel,
            child: GestureDetector(
              onTap: canSend ? _send : null,
              child: Opacity(
                opacity: canSend ? 1 : 0.5,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  decoration: BoxDecoration(color: _brand, borderRadius: BorderRadius.circular(12)),
                  child: Text(
                    _state.sending ? '…' : strings.sendButtonLabel,
                    style: TextStyle(fontWeight: FontWeight.w700, color: _brandForeground),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Presents the chat sheet as a modal bottom sheet — the counterpart of the
/// RN SDK's `Modal` usage. Implemented on `showGeneralDialog` so no Material
/// dependency is needed: a slide-up transition, dimmed dismissible backdrop,
/// and keyboard-inset padding.
Future<void> showSubizaChatSheet(
  BuildContext context, {
  required SubizaSession session,
  String? conversationId,
  bool pinEmptyConversation = false,
  Color? brandColor,
  SubizaChatStrings strings = const SubizaChatStrings(),
  SubizaAttachmentPicker? onPickAttachments,
}) {
  return showGeneralDialog<void>(
    context: context,
    barrierDismissible: true,
    barrierLabel: strings.closeButtonLabel,
    barrierColor: const Color(0x59000000), // rgba(0,0,0,.35), matching RN
    transitionDuration: const Duration(milliseconds: 250),
    transitionBuilder: (context, animation, secondaryAnimation, child) {
      final curved = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic);
      return SlideTransition(
        position: Tween<Offset>(begin: const Offset(0, 1), end: Offset.zero).animate(curved),
        child: child,
      );
    },
    pageBuilder: (sheetContext, animation, secondaryAnimation) {
      final mediaQuery = MediaQuery.of(sheetContext);
      return Align(
        alignment: Alignment.bottomCenter,
        child: AnimatedPadding(
          duration: const Duration(milliseconds: 150),
          curve: Curves.easeOut,
          padding: EdgeInsets.only(bottom: mediaQuery.viewInsets.bottom),
          child: ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
            child: Container(
              height: mediaQuery.size.height * 0.85,
              color: const Color(0xFFFFFFFF),
              child: SubizaChatSheet(
                session: session,
                conversationId: conversationId,
                pinEmptyConversation: pinEmptyConversation,
                brandColor: brandColor,
                strings: strings,
                onPickAttachments: onPickAttachments,
                onClose: () => Navigator.of(sheetContext).maybePop(),
              ),
            ),
          ),
        ),
      );
    },
  );
}
