import SwiftUI
import XCTest
@testable import Subiza

final class UILogicTests: XCTestCase {
    func testTypingLabelFallsBackToSupportLabelWhenNoNames() {
        XCTAssertEqual(SubizaChatStrings().typingLabel(names: []), "Support is typing…")
    }

    func testTypingLabelRendersSingularFormForOneName() {
        XCTAssertEqual(SubizaChatStrings().typingLabel(names: ["Aline"]), "Aline is typing…")
    }

    func testTypingLabelFallsBackToSupportLabelForMultipleNames() {
        XCTAssertEqual(SubizaChatStrings().typingLabel(names: ["Aline", "Ravi"]), "Support is typing…")
    }

    func testOverridesFlowThroughMutation() {
        var custom = SubizaChatStrings()
        custom.typingFallback = "Equipe digitando…"
        XCTAssertEqual(custom.typingLabel(names: []), "Equipe digitando…")
        XCTAssertEqual(custom.composerPlaceholder, SubizaChatStrings().composerPlaceholder)
    }

    // SwiftUI.Color is not Equatable — assertions compare resolved luminance
    // against white (1.0) and the dark foreground instead.
    func testDarkBrandColorsResolveToLightForeground() {
        let foreground = brandForeground(Color(red: 29 / 255, green: 78 / 255, blue: 216 / 255))
        XCTAssertEqual(relativeLuminance(foreground), 1.0, accuracy: 0.01, "deep navy must resolve to white text")
    }

    func testLightBrandColorsResolveToDarkForeground() {
        let foreground = brandForeground(defaultBrandColor)
        XCTAssertTrue(relativeLuminance(foreground) < 0.1, "the gold fallback is light — dark text must win")
    }

    func testContrastRatiosAreSymmetricAndSane() {
        let black = Color(red: 0, green: 0, blue: 0)
        let white = Color(red: 1, green: 1, blue: 1)
        XCTAssertEqual(contrastRatio(black, white), 21, accuracy: 0.05)
        XCTAssertEqual(contrastRatio(white, black), 21, accuracy: 0.05)
        XCTAssertEqual(contrastRatio(white, white), 1, accuracy: 0.01)
    }

    func testLuminanceOrderingMatchesPerception() {
        let white = Color(red: 1, green: 1, blue: 1)
        let gold = Color(red: 214 / 255, green: 168 / 255, blue: 41 / 255)
        let navy = Color(red: 29 / 255, green: 78 / 255, blue: 216 / 255)
        let black = Color(red: 0, green: 0, blue: 0)
        XCTAssertTrue(relativeLuminance(white) > relativeLuminance(gold))
        XCTAssertTrue(relativeLuminance(gold) > relativeLuminance(navy))
        XCTAssertTrue(relativeLuminance(navy) > relativeLuminance(black))
    }
}
