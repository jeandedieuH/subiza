import 'dart:ui' show Color;

import 'package:flutter_test/flutter_test.dart';
import 'package:subiza/src/ui/brand_contrast.dart';
import 'package:subiza/src/ui/chat_strings.dart';

void main() {
  group('SubizaChatStrings.typingLabel', () {
    const strings = SubizaChatStrings();

    test('no names falls back to the support label', () {
      expect(strings.typingLabel(const []), 'Support is typing…');
    });

    test('one name renders the singular form', () {
      expect(strings.typingLabel(const ['Aline']), 'Aline is typing…');
    });

    test('multiple names fall back to the support label', () {
      expect(strings.typingLabel(const ['Aline', 'Ravi']), 'Support is typing…');
    });

    test('overrides flow through copyWith', () {
      final custom = strings.copyWith(typingFallback: 'Equipe digitando…');
      expect(custom.typingLabel(const []), 'Equipe digitando…');
      // untouched fields survive the copy
      expect(custom.composerPlaceholder, strings.composerPlaceholder);
    });
  });

  group('brand contrast', () {
    test('dark brand colors resolve to a light foreground', () {
      // Deep navy — white text must win.
      expect(brandForeground(const Color(0xFF1D4ED8)), const Color(0xFFFFFFFF));
    });

    test('light brand colors resolve to the dark foreground', () {
      // The platform fallback gold is light — dark text must win.
      expect(brandForeground(defaultBrandColor), const Color(0xFF181207));
    });

    test('contrast ratios are symmetric and sane', () {
      const black = Color(0xFF000000);
      const white = Color(0xFFFFFFFF);
      expect(contrastRatio(black, white), closeTo(21, 0.01));
      expect(contrastRatio(white, black), closeTo(21, 0.01));
      expect(contrastRatio(white, white), closeTo(1, 0.001));
    });

    test('luminance ordering matches perception', () {
      expect(
        relativeLuminance(const Color(0xFFFFFFFF)),
        greaterThan(relativeLuminance(const Color(0xFFD6A829))),
      );
      expect(
        relativeLuminance(const Color(0xFFD6A829)),
        greaterThan(relativeLuminance(const Color(0xFF181207))),
      );
    });
  });
}
