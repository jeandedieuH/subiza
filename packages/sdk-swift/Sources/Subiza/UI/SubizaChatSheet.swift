import SwiftUI

// The drop-in native chat UI — a behavioral port of the React Native SDK's
// chat sheet: realtime message list with polling fallback, optimistic sends
// with tap-to-retry, typing indicators in both directions, read receipts,
// and delivery ticks. All protocol logic lives in the headless controller;
// this view is only composition and rendering.
//
// Presentation is host-owned: embed inside your own `.sheet`, full-screen
// cover, or navigation destination. The view fills the space it is given.

/// Files the host app picked through its own attachment UI; the sheet uploads them on send.
public typealias SubizaAttachmentPicker = () async throws -> [SubizaAttachmentUpload]

/// Delivery indicator semantics, identical to the RN/Flutter/Kotlin reference.
private func deliveryIndicator(_ message: SubizaControllerMessage) -> (text: String, read: Bool)? {
    if message.localState == "pending" { return ("…", false) }
    if message.localState == "failed" { return ("!", false) }
    guard message.actorType == .contact else { return nil }
    if message.deliveryStatus == .read || message.readAt != nil { return ("✓✓", true) }
    if message.deliveryStatus == .delivered { return ("✓✓", false) }
    return ("✓", false)
}

/// Holds the controller for the sheet's true lifetime (destroyed on deinit,
/// never on transient `.onDisappear` events such as presenting a picker).
@MainActor
private final class ControllerLifetime: ObservableObject {
    let controller: SubizaConversationController

    init(controller: SubizaConversationController) {
        self.controller = controller
    }

    deinit {
        let controller = self.controller
        Task { @MainActor in
            controller.destroy()
        }
    }
}

/// Chat sheet bound to the session's conversation controller.
///
/// The sheet owns its controller for its view lifetime and destroys it when
/// dismissed — matching the RN/Flutter/Kotlin lifecycle.
@MainActor
public struct SubizaChatSheet: View {
    private let session: SubizaSession
    private let brandColor: Color
    private let strings: SubizaChatStrings
    private let onClose: (() -> Void)?
    private let onPickAttachments: SubizaAttachmentPicker?

    @StateObject private var controller: SubizaConversationController
    @StateObject private var lifetime: ControllerLifetime

    @State private var draft = ""
    @State private var pendingUploads: [(id: String, filename: String)] = []
    @State private var attaching = false
    @State private var pickError: String?

    public init(
        session: SubizaSession,
        conversationId: String? = nil,
        pinEmptyConversation: Bool = false,
        brandColor: Color = defaultBrandColor,
        strings: SubizaChatStrings = SubizaChatStrings(),
        onClose: (() -> Void)? = nil,
        onPickAttachments: SubizaAttachmentPicker? = nil
    ) {
        self.session = session
        self.brandColor = brandColor
        self.strings = strings
        self.onClose = onClose
        self.onPickAttachments = onPickAttachments
        // The controller is created eagerly for the view's lifetime — creating
        // it inside @StateObject's autoclosure guarantees exactly one instance.
        let created = session.conversation(
            conversationId: conversationId,
            pinNull: pinEmptyConversation
        )
        _controller = StateObject(wrappedValue: created)
        _lifetime = StateObject(wrappedValue: ControllerLifetime(controller: created))
    }

    public var body: some View {
        VStack(spacing: 0) {
            SheetHeader(supportOnline: controller.state.supportOnline, onlineLabel: strings.onlineLabel, closeLabel: strings.closeButtonLabel, onClose: onClose)

            Group {
                if controller.state.status == "error" && controller.state.messages.isEmpty {
                    LoadErrorState(strings: strings, brandColor: brandColor) {
                        Task { await controller.refresh() }
                    }
                } else if controller.state.messages.isEmpty && controller.state.status == "ready" {
                    EmptyState(label: strings.emptyConversationLabel)
                } else {
                    MessageList(
                        messages: controller.state.messages,
                        brandColor: brandColor,
                        strings: strings,
                        onRetryMessage: { localId in Task { await controller.retryLocal(localId) } }
                    )
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if !controller.state.typingActors.isEmpty {
                TypingLabel(
                    names: controller.state.typingActors.map { $0.name }.filter { !$0.isEmpty },
                    strings: strings
                )
            }

            let errorText = pickError ?? (controller.state.status == "error" ? nil : controller.state.error)
            if let errorText, !errorText.isEmpty {
                Text(errorText)
                    .font(.system(size: 12))
                    .foregroundColor(Color(red: 220 / 255, green: 38 / 255, blue: 38 / 255))
                    .padding(.horizontal, 14)
                    .padding(.bottom, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            Composer(
                draft: $draft,
                strings: strings,
                brandColor: brandColor,
                sending: controller.state.sending,
                canSend: (!draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !pendingUploads.isEmpty) && !controller.state.sending,
                showAttach: onPickAttachments != nil,
                attachCount: pendingUploads.count,
                attaching: attaching,
                onDraftChange: { value in
                    controller.setTyping(!value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                },
                onAttach: pickAttachments,
                onSend: send
            )
        }
        .background(Color.white)
        // Read receipts fire only while the sheet is visible — new support
        // messages arriving while open re-trigger through the seq comparison.
        .onChange(of: newestSupportSeq) { seq in
            if seq > 0 { controller.markRead() }
        }
        .onAppear {
            if newestSupportSeq > 0 { controller.markRead() }
        }
        .onDisappear {
            controller.setTyping(false)
        }
    }

    private var newestSupportSeq: Int64 {
        controller.state.messages
            .filter { $0.localState == nil && $0.actorType != .contact }
            .map { $0.seqNum }
            .max() ?? 0
    }

    private func pickAttachments() {
        guard let picker = onPickAttachments, !attaching else { return }
        attaching = true
        pickError = nil
        Task {
            do {
                for file in try await picker() {
                    let attachment = try await session.uploadAttachment(file: file)
                    pendingUploads.append((id: attachment.id, filename: file.filename))
                }
            } catch {
                pickError = error.localizedDescription
            }
            attaching = false
        }
    }

    private func send() {
        let bodyMarkdown = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let attachmentIds = pendingUploads.map { $0.id }
        guard (!bodyMarkdown.isEmpty || !attachmentIds.isEmpty), !controller.state.sending else { return }
        pickError = nil
        draft = ""
        pendingUploads = []
        Task {
            await controller.send(
                bodyMarkdown: bodyMarkdown,
                attachmentIds: attachmentIds.isEmpty ? nil : attachmentIds
            )
        }
    }
}

// MARK: - Header

private struct SheetHeader: View {
    let supportOnline: Bool
    let onlineLabel: String
    let closeLabel: String
    let onClose: (() -> Void)?

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text("Support")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundColor(Color(red: 17 / 255, green: 24 / 255, blue: 39 / 255))
                if supportOnline {
                    Text(onlineLabel)
                        .font(.system(size: 12))
                        .foregroundColor(Color(red: 5 / 255, green: 150 / 255, blue: 105 / 255))
                }
            }
            Spacer()
            if let onClose {
                Button(action: onClose) {
                    Text("×")
                        .font(.system(size: 30))
                        .foregroundColor(Color(red: 107 / 255, green: 114 / 255, blue: 128 / 255))
                        .padding(8)
                }
                .accessibilityLabel(closeLabel)
                .buttonStyle(.plain)
            }
        }
        .padding(16)
        .overlay(
            Rectangle()
                .frame(height: 1)
                .foregroundColor(Color(red: 229 / 255, green: 231 / 255, blue: 235 / 255)),
            alignment: .bottom
        )
    }
}

// MARK: - States

private struct LoadErrorState: View {
    let strings: SubizaChatStrings
    let brandColor: Color
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            Text(strings.failedToLoadLabel)
                .foregroundColor(Color(red: 107 / 255, green: 114 / 255, blue: 128 / 255))
            Button(action: onRetry) {
                Text(strings.retryLoadLabel)
                    .fontWeight(.bold)
                    .foregroundColor(brandColor)
                    .padding(8)
            }
            .buttonStyle(.plain)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct EmptyState: View {
    let label: String

    var body: some View {
        Text(label)
            .foregroundColor(Color(red: 156 / 255, green: 163 / 255, blue: 175 / 255))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Message list

private struct MessageList: View {
    let messages: [SubizaControllerMessage]
    let brandColor: Color
    let strings: SubizaChatStrings
    let onRetryMessage: (String) -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 8) {
                    ForEach(messages, id: \.stableKey) { message in
                        MessageBubble(
                            message: message,
                            brandColor: brandColor,
                            strings: strings,
                            onRetry: onRetryMessage
                        )
                        .id(message.stableKey)
                    }
                }
                .padding(12)
            }
            .onChange(of: messages.count) { _ in
                if let last = messages.last {
                    withAnimation {
                        proxy.scrollTo(last.stableKey, anchor: .bottom)
                    }
                }
            }
        }
    }
}

private extension SubizaControllerMessage {
    /// Pending echoes have no server id; the localId is stable for their lifetime.
    var stableKey: String { localId ?? id }
}

private struct MessageBubble: View {
    let message: SubizaControllerMessage
    let brandColor: Color
    let strings: SubizaChatStrings
    let onRetry: (String) -> Void

    private var isContact: Bool { message.actorType == .contact }
    private var failed: Bool { message.localState == "failed" }

    var body: some View {
        HStack {
            if isContact { Spacer(minLength: 40) }
            VStack(alignment: isContact ? .trailing : .leading, spacing: 2) {
                if !isContact, let actorName = message.actorName, !actorName.isEmpty {
                    Text(actorName)
                        .font(.system(size: 12))
                        .foregroundColor(Color(red: 107 / 255, green: 114 / 255, blue: 128 / 255))
                        .padding(.horizontal, 4)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(message.bodyMarkdown.isEmpty && !message.attachments.isEmpty ? "(attachment)" : message.bodyMarkdown)
                        .font(.system(size: 15))
                        .foregroundColor(bubbleForeground)
                    ForEach(message.attachments, id: \.id) { attachment in
                        Text("Attachment: \(attachment.filename)")
                            .font(.system(size: 12))
                            .underline()
                            .foregroundColor(bubbleForeground)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(bubbleBackground)
                .clipShape(RoundedRectangle(cornerRadius: 16))
                .opacity(failed ? 0.7 : 1)
                HStack(spacing: 4) {
                    if let indicator = deliveryIndicator(message), isContact {
                        Text(indicator.text)
                            .font(.system(size: 11))
                            .foregroundColor(
                                indicator.read
                                    ? Color(red: 37 / 255, green: 99 / 255, blue: 235 / 255)
                                    : Color(red: 156 / 255, green: 163 / 255, blue: 175 / 255)
                            )
                    }
                    if failed {
                        Button {
                            if let localId = message.localId { onRetry(localId) }
                        } label: {
                            Text(strings.failedRetryLabel)
                                .font(.system(size: 11))
                                .foregroundColor(Color(red: 220 / 255, green: 38 / 255, blue: 38 / 255))
                                .underline()
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 4)
            }
            if !isContact { Spacer(minLength: 40) }
        }
    }

    private var bubbleBackground: Color {
        if isContact {
            return brandColor
        }
        return Color(red: 243 / 255, green: 244 / 255, blue: 246 / 255)
    }

    private var bubbleForeground: Color {
        if isContact {
            return brandForeground(brandColor)
        }
        return Color(red: 17 / 255, green: 24 / 255, blue: 39 / 255)
    }
}

// MARK: - Typing label

private struct TypingLabel: View {
    let names: [String]
    let strings: SubizaChatStrings

    var body: some View {
        Text(strings.typingLabel(names: names))
            .font(.system(size: 12))
            .italic()
            .foregroundColor(Color(red: 107 / 255, green: 114 / 255, blue: 128 / 255))
            .padding(.horizontal, 14)
            .padding(.bottom, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Composer

private struct Composer: View {
    @Binding var draft: String
    let strings: SubizaChatStrings
    let brandColor: Color
    let sending: Bool
    let canSend: Bool
    let showAttach: Bool
    let attachCount: Int
    let attaching: Bool
    let onDraftChange: (String) -> Void
    let onAttach: () -> Void
    let onSend: () -> Void

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            if showAttach {
                Button(action: onAttach) {
                    if attaching {
                        ProgressView()
                            .frame(width: 24, height: 24)
                    } else {
                        Text(attachCount > 0 ? "📎(\(attachCount))" : "📎")
                            .font(.system(size: 18))
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel(strings.attachmentsButtonLabel)
                .padding(.bottom, 8)
            }

            TextField(strings.composerPlaceholder, text: $draft, axis: .vertical)
                .lineLimit(1...5)
                .font(.system(size: 15))
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(Color(red: 243 / 255, green: 244 / 255, blue: 246 / 255))
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .onChange(of: draft) { value in onDraftChange(value) }
                .onSubmit(onSend)

            Button(action: onSend) {
                Text(strings.sendButtonLabel)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(canSend ? brandForeground(brandColor) : Color(red: 156 / 255, green: 163 / 255, blue: 175 / 255))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(canSend ? brandColor : Color(red: 229 / 255, green: 231 / 255, blue: 235 / 255))
                    .clipShape(RoundedRectangle(cornerRadius: 20))
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .overlay(
            Rectangle()
                .frame(height: 1)
                .foregroundColor(Color(red: 229 / 255, green: 231 / 255, blue: 235 / 255)),
            alignment: .top
        )
    }
}
