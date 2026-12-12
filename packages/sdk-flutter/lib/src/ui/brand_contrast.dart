/// Accessible-foreground resolution for brand-colored chat bubbles.
///
/// This is a deliberate port of the logic in `@subiza/shared/src/brand-contrast.ts`
/// (mirrored into the React Native SDK as well). The shared TS package is
/// private to the monorepo and can never be a dependency of a published SDK,
/// so the subset the sheet needs is reimplemented per language. If the shared
/// implementation changes, mirror it here, in Kotlin, and in Swift.
library;

import 'dart:math' as math;
import 'dart:ui' show Color;

/// Matches the web widget / RN fallback brand color.
const defaultBrandColor = Color(0xFFD6A829);
const _darkForeground = Color(0xFF181207);
const _lightForeground = Color(0xFFFFFFFF);

double _linearizeChannel(double channel) {
  if (channel <= 0.04045) return channel / 12.92;
  return math.pow((channel + 0.055) / 1.055, 2.4).toDouble();
}

/// WCAG relative luminance of an opaque color. Color channels in dart:ui are
/// already 0..1 doubles in recent Flutter versions.
double relativeLuminance(Color color) {
  final r = _linearizeChannel(color.r);
  final g = _linearizeChannel(color.g);
  final b = _linearizeChannel(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/// WCAG contrast ratio between two opaque colors, in the range 1..21.
double contrastRatio(Color a, Color b) {
  final la = relativeLuminance(a);
  final lb = relativeLuminance(b);
  final lighter = la > lb ? la : lb;
  final darker = la > lb ? lb : la;
  return (lighter + 0.05) / (darker + 0.05);
}

/// Chooses the more readable opaque foreground for a brand color — exactly the
/// dark/light decision the web widget and RN SDK make.
Color brandForeground(Color brand) {
  final darkRatio = contrastRatio(_darkForeground, brand);
  final lightRatio = contrastRatio(_lightForeground, brand);
  return lightRatio > darkRatio ? _lightForeground : _darkForeground;
}
