import Foundation

// Stateless HTTP layer (PROTOCOL.md §4). All authentication and renewal
// logic lives in the session layer above; the transport only knows how to
// serialize requests and map failures onto the typed error model.

/// One file to upload through `POST /api/v1/widget/attachments` (§4.6).
public struct SubizaAttachmentUpload: Sendable {
    public let filename: String
    public let mimeType: String
    private let bytes: Data?
    private let fileURL: URL?

    private init(filename: String, mimeType: String, bytes: Data?, fileURL: URL?) {
        self.filename = filename
        self.mimeType = mimeType
        self.bytes = bytes
        self.fileURL = fileURL
    }

    public static func fromBytes(_ bytes: Data, filename: String, mimeType: String) -> SubizaAttachmentUpload {
        SubizaAttachmentUpload(filename: filename, mimeType: mimeType, bytes: bytes, fileURL: nil)
    }

    public static func fromFile(_ url: URL, filename: String, mimeType: String) -> SubizaAttachmentUpload {
        SubizaAttachmentUpload(filename: filename, mimeType: mimeType, bytes: nil, fileURL: url)
    }

    func readBytes() throws -> Data {
        if let bytes { return bytes }
        if let fileURL {
            do {
                return try Data(contentsOf: fileURL)
            } catch {
                throw SubizaNetworkError("Failed to read attachment file: \(error.localizedDescription)")
            }
        }
        throw SubizaNetworkError("SubizaAttachmentUpload has neither bytes nor a file URL")
    }
}

/// Injectable HTTP layer — tests point the whole session at a fixture server url.
final class SubizaTransport: @unchecked Sendable {
    let baseUrl: String
    let session: URLSession

    init(apiUrl: String, session: URLSession) {
        var base = apiUrl.trimmingCharacters(in: .whitespaces)
        while base.hasSuffix("/") { base.removeLast() }
        self.baseUrl = base
        self.session = session
    }

    /// JSON request/response round-trip with bearer auth and error mapping.
    func requestJson(
        method: String = "GET",
        path: String,
        body: [String: Any]? = nil,
        token: String? = nil
    ) async throws -> [String: Any] {
        var request = try buildRequest(method: method, path: path, token: token)
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        } else if method != "GET" && method != "HEAD" {
            request.httpBody = Data()
        }
        return try await execute(request)
    }

    private static func sanitizeHeaderValue(_ value: String) -> String {
        value
            .replacingOccurrences(of: "\"", with: "_")
            .replacingOccurrences(of: "\r", with: "_")
            .replacingOccurrences(of: "\n", with: "_")
            .replacingOccurrences(of: "\\", with: "_")
    }

    /// Multipart form upload with a single `file` part, hand-rolled per RFC 7578 —
    /// URLSession has no multipart builder and zero-dependency is the design goal.
    func requestForm(
        path: String,
        file: SubizaAttachmentUpload,
        token: String? = nil
    ) async throws -> [String: Any] {
        let boundary = "SubizaBoundary-\(UUID().uuidString)"
        var request = try buildRequest(method: "POST", path: path, token: token)
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

        let safeFilename = Self.sanitizeHeaderValue(file.filename)
        let safeMimeType = Self.sanitizeHeaderValue(file.mimeType)
        var body = Data()
        body.append("--\(boundary)\r\n".data(using: .utf8)!)
        body.append(
            "Content-Disposition: form-data; name=\"file\"; filename=\"\(safeFilename)\"\r\n".data(using: .utf8)!
        )
        body.append("Content-Type: \(safeMimeType)\r\n\r\n".data(using: .utf8)!)
        body.append(try file.readBytes())
        body.append("\r\n--\(boundary)--\r\n".data(using: .utf8)!)
        request.httpBody = body

        return try await execute(request)
    }

    private func buildRequest(method: String, path: String, token: String?) throws -> URLRequest {
        guard let url = URL(string: "\(baseUrl)\(path)") else {
            throw SubizaNetworkError("Invalid Subiza URL: \(baseUrl)\(path)")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    private func execute(_ request: URLRequest) async throws -> [String: Any] {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as CancellationError {
            throw error
        } catch {
            throw SubizaNetworkError("Network request to Subiza failed: \(error.localizedDescription)")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let text = String(data: data, encoding: .utf8) ?? ""
        guard (200..<300).contains(status) else {
            // The API consistently answers errors as `{ error: string }`; fall back
            // to the raw body or status line when a proxy/edge produced something else.
            var message = text
            if let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let error = optNullableString(parsed, "error") {
                message = error
            }
            throw SubizaApiError(
                status: status,
                message: message.isEmpty ? "Subiza API request failed with status \(status)" : message,
                body: text.isEmpty ? nil : text
            )
        }
        if text.isEmpty { return [:] }
        guard let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw SubizaApiError(status: status, message: "Unexpected non-object JSON response", body: text)
        }
        return parsed
    }

    func close() {
        session.invalidateAndCancel()
    }
}
