/// Stateless HTTP layer (PROTOCOL.md §4). All authentication and renewal
/// logic lives in the session layer above; the transport only knows how to
/// serialize requests and map failures onto the typed error model.
///
/// Zero-dependency by design: `dart:io` `HttpClient` and a hand-rolled
/// multipart writer. The multipart format is small and stable enough that a
/// dependency would buy nothing.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:subiza/src/errors.dart';

/// One file to upload through `POST /api/v1/widget/attachments` (§4.6).
///
/// Host apps construct it from their picker of choice — image_picker,
/// file_picker, or a path they already hold.
class SubizaAttachmentUpload {
  SubizaAttachmentUpload.fromBytes({
    required List<int> bytes,
    required this.filename,
    required this.mimeType,
  }) : _bytes = bytes is Uint8List ? bytes : Uint8List.fromList(bytes),
       _path = null;

  SubizaAttachmentUpload.fromPath({
    required String path,
    required this.filename,
    required this.mimeType,
  }) : _path = path,
       _bytes = null;

  final String filename;
  final String mimeType;
  final Uint8List? _bytes;
  final String? _path;

  Future<Uint8List> readBytes() async {
    final bytes = _bytes;
    if (bytes != null) return bytes;
    final path = _path;
    if (path == null) {
      throw StateError('SubizaAttachmentUpload has neither bytes nor a path');
    }
    return File(path).readAsBytes();
  }
}

/// Injectable HTTP sink — production code uses real sockets, tests point the
/// transport at a real localhost `HttpServer` instead (no mocking needed).
class SubizaTransport {
  SubizaTransport({required String apiUrl, HttpClient? httpClient})
    : baseUrl = _normalizeBaseUrl(apiUrl),
      _client = httpClient ?? HttpClient();

  static String _normalizeBaseUrl(String apiUrl) {
    var url = apiUrl.trim();
    while (url.endsWith('/')) {
      url = url.substring(0, url.length - 1);
    }
    return url;
  }

  final String baseUrl;
  final HttpClient _client;

  /// JSON request/response round-trip with bearer auth and error mapping.
  Future<Map<String, dynamic>> requestJson({
    String method = 'GET',
    required String path,
    Object? body,
    String? token,
  }) async {
    final request = await _open(method, path, token);
    if (body != null) {
      request.headers.contentType = ContentType.json;
      request.write(jsonEncode(body));
    }
    return _execute(request);
  }

  /// Multipart form upload with a single `file` part. Content-Type is set
  /// with the boundary here (unlike fetch, dart:io doesn't infer it).
  Future<Map<String, dynamic>> requestForm({
    required String path,
    required SubizaAttachmentUpload file,
    String? token,
  }) async {
    final bytes = await file.readBytes();
    final boundary = 'subiza-${DateTime.now().microsecondsSinceEpoch.toRadixString(16)}';

    final builder = BytesBuilder();
    void writeLine(String line) {
      builder.add(utf8.encode(line));
    }

    writeLine('--$boundary\r\n');
    writeLine(
      'Content-Disposition: form-data; name="file"; filename="${_sanitizeHeaderValue(file.filename)}"\r\n',
    );
    writeLine('Content-Type: ${_sanitizeHeaderValue(file.mimeType)}\r\n');
    writeLine('\r\n');
    builder.add(bytes);
    writeLine('\r\n--$boundary--\r\n');

    final request = await _open('POST', path, token);
    request.headers.contentType = ContentType.parse('multipart/form-data; boundary=$boundary');
    request.add(builder.takeBytes());
    return _execute(request);
  }

  /// Header values must not contain quotes or CRLF line breaks.
  static String _sanitizeHeaderValue(String value) {
    return value.replaceAll(RegExp('["\r\n\\\\]'), '_');
  }

  Future<HttpClientRequest> _open(String method, String path, String? token) async {
    final Uri uri;
    try {
      uri = Uri.parse('$baseUrl$path');
    } on FormatException catch (cause) {
      throw SubizaNetworkError('Invalid Subiza URL: $cause', cause);
    }
    HttpClientRequest request;
    try {
      request = await _client.openUrl(method, uri);
    } on IOException catch (cause) {
      throw SubizaNetworkError('Network request to Subiza failed: $cause', cause);
    }
    if (token != null) {
      request.headers.set('authorization', 'Bearer $token');
    }
    return request;
  }

  Future<Map<String, dynamic>> _execute(HttpClientRequest request) async {
    final HttpClientResponse response;
    final String text;
    try {
      response = await request.close();
      text = await response.transform(utf8.decoder).join();
    } on IOException catch (cause) {
      throw SubizaNetworkError('Network request to Subiza failed: $cause', cause);
    }

    final status = response.statusCode;
    if (status < 200 || status >= 300) {
      // The API consistently answers errors as `{ error: string }`; fall back
      // to the raw body or status line when a proxy/edge produced something
      // else.
      var message = text;
      try {
        final parsed = jsonDecode(text);
        if (parsed is Map<String, dynamic> && parsed['error'] is String) {
          message = parsed['error'] as String;
        }
      } on FormatException {
        // keep raw text
      }
      throw SubizaApiError(
        status,
        message.isEmpty ? 'Subiza API request failed with status $status' : message,
        text.isEmpty ? null : text,
      );
    }

    try {
      final decoded = jsonDecode(text.isEmpty ? '{}' : text);
      if (decoded is Map<String, dynamic>) return decoded;
    } on FormatException {
      throw SubizaApiError(status, 'Unexpected non-JSON response', text.isEmpty ? null : text);
    }
    throw SubizaApiError(status, 'Unexpected non-object JSON response', text);
  }

  void close() {
    _client.close();
  }
}
