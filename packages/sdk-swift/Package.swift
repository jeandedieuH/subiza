// swift-tools-version:5.9
import PackageDescription

// Subiza Swift SDK — zero third-party dependencies. The entire client lane
// (HTTP, multipart uploads, WebSocket realtime, token renewal) is implemented
// on Foundation; the test harness uses Network.framework, which ships with the
// OS on every Apple platform.
//
// Distribution note: SPM remote dependencies require Package.swift at a repo
// ROOT. This monorepo package is fully valid for local/path consumption during
// development; publishing means extracting it to a read-only mirror repo.
let package = Package(
    name: "Subiza",
    platforms: [
        // iOS 16: NavigationStack, mature async/await, ~98%+ device coverage.
        // macOS 13 is declared so the test suite can run on macOS CI runners —
        // the SDK code stays platform-neutral SwiftUI/Foundation throughout.
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(name: "Subiza", targets: ["Subiza"]),
    ],
    targets: [
        .target(
            name: "Subiza",
            path: "Sources/Subiza"
        ),
        .testTarget(
            name: "SubizaTests",
            dependencies: ["Subiza"],
            path: "Tests/SubizaTests"
        ),
    ]
)
