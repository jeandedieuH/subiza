/// Pluggable persistence for session continuity (PROTOCOL.md §2.1).
///
/// In self-service mode the SDK persists the visitor's `anonymousToken` so a
/// returning user keeps their contact identity and conversation history across
/// app restarts. Externally-minted token mode does not use storage — the
/// host's token provider owns freshness.
///
/// Host apps should back this with their persistence of choice
/// (`shared_preferences`, `flutter_secure_storage`, a file — anything). The
/// interface is async because real persistence always is.
library;

/// Async key-value persistence adapter.
abstract class SubizaStorageAdapter {
  Future<String?> getItem(String key);
  Future<void> setItem(String key, String value);
  Future<void> removeItem(String key);
}

/// Volatile in-memory adapter — the default, and the right choice for tests.
class MemoryStorage implements SubizaStorageAdapter {
  final Map<String, String> _map = <String, String>{};

  @override
  Future<String?> getItem(String key) async => _map[key];

  @override
  Future<void> setItem(String key, String value) async {
    _map[key] = value;
  }

  @override
  Future<void> removeItem(String key) async {
    _map.remove(key);
  }
}
